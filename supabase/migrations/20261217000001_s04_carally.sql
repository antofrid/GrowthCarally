-- CarAlly Growth — S04 : synchronisation CarAlly en LECTURE SEULE.
-- La base CarAlly n'est jamais modifiée : GitHub Actions lit la vue growth.growth_export
-- (rôle Postgres dédié, SELECT uniquement, transaction en lecture seule) et transmet les lignes
-- à apply_carally_sync (clé service_role, côté GitHub uniquement).
-- Aucune donnée personnelle : SIRET, dates, compteurs d'activité, département.

create table public.carally_accounts (
  carally_id          uuid primary key,              -- organizations.id côté CarAlly
  siret               text not null check (siret ~ '^[0-9]{14}$'),
  siren               text generated always as (left(siret, 9)) stored,
  segment             text not null check (segment in ('repairer','fleet')),  -- repair → réparateur, sinon professionnel
  can_request         boolean not null default false,
  can_repair          boolean not null default false,
  department          text,
  signed_up_at        timestamptz not null,
  verification_status text,
  verified_at         timestamptz,
  suspended           boolean not null default false,
  requests_count      int not null default 0,
  first_request_at    timestamptz,
  quotes_count        int not null default 0,
  first_quote_at      timestamptz,
  bookings_count      int not null default 0,       -- réservations confirmées (réparateur ou demandeur)
  first_booking_at    timestamptz,
  last_activity_at    timestamptz,
  changed_at          timestamptz not null,          -- curseur de la synchro incrémentale
  -- Rapprochement avec une fiche Growth
  company_id          uuid references public.companies(id) on delete set null,
  match_method        text check (match_method in ('siret','siren','manuel')),
  match_status        text not null default 'sans_fiche'
                      check (match_status in ('sans_fiche','auto','a_verifier','valide','rejete')),
  matched_at          timestamptz,
  matched_by          uuid references public.app_users(user_id) on delete set null,
  -- Effets déjà appliqués (une seule fois : une correction manuelle ultérieure n'est jamais écrasée)
  signup_applied_at   timestamptz,
  activation_applied_at timestamptz,
  first_seen_at       timestamptz not null default now(),
  synced_at           timestamptz not null default now()
);
create index carally_accounts_company_idx on public.carally_accounts(company_id);
create index carally_accounts_siret_idx on public.carally_accounts(siret);
create index carally_accounts_siren_idx on public.carally_accounts(siren);

comment on table public.carally_accounts is
  'Miroir minimal des comptes entreprise CarAlly (lecture seule). Aucune donnée personnelle.';

create table public.sync_runs (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null default 'carally' check (kind in ('carally')),
  mode          text not null check (mode in ('write','dry')),
  status        text not null default 'en_cours' check (status in ('en_cours','ok','erreur','ignore')),
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  cursor_before timestamptz,
  cursor_after  timestamptz,
  rows_read     int not null default 0,
  stats         jsonb not null default '{}'::jsonb,
  error         text check (char_length(error) <= 1000)
);
create index sync_runs_started_idx on public.sync_runs(kind, started_at desc);

alter table public.carally_accounts enable row level security;
alter table public.sync_runs enable row level security;
revoke all on public.carally_accounts, public.sync_runs from anon, authenticated;
grant select on public.carally_accounts, public.sync_runs to authenticated;
create policy members_read on public.carally_accounts for select to authenticated using (public.is_app_user());
create policy members_read on public.sync_runs for select to authenticated using (public.is_app_user());

insert into public.settings(key, value, description) values
  ('carally_sync', '{"enabled": true, "apply_status": true}'::jsonb,
   'Synchro CarAlly (lecture seule) : activée, et passage automatique des statuts « Inscrit / Actif »')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Effets sur la fiche Growth d'un compte rapproché (auto par SIRET, ou validé à la main).
-- Chaque effet n'est appliqué qu'une fois ; le statut n'est jamais rétrogradé, et
-- « Ne plus contacter » n'est jamais modifié.
-- ---------------------------------------------------------------------------
create or replace function public.carally_apply_effects(p_carally_id uuid)
returns text[] language plpgsql security definer set search_path = public as $$
declare
  a public.carally_accounts; c public.companies; cur public.commercial_statuses;
  target public.commercial_statuses; apply_status boolean; done text[] := '{}';
  is_active boolean;
begin
  select * into a from public.carally_accounts where carally_id = p_carally_id;
  if a.company_id is null or a.match_status not in ('auto','valide') then return done; end if;
  select * into c from public.companies where id = a.company_id;
  if not found then return done; end if;
  select coalesce((value->>'apply_status')::boolean, true) into apply_status from public.settings where key = 'carally_sync';
  apply_status := coalesce(apply_status, true);
  is_active := case when c.segment = 'repairer' then a.quotes_count > 0 or a.bookings_count > 0
                    else a.requests_count > 0 or a.bookings_count > 0 end;
  select * into cur from public.commercial_statuses where id = c.status_id;

  if a.signup_applied_at is null then
    insert into public.interactions(company_id, kind, occurred_at, author_id, created_by, content)
    values (c.id, 'inscription_detectee', a.signed_up_at, null, null,
            'Inscription détectée sur CarAlly (synchro, ' || coalesce(a.match_method, '?') || ').');
    if apply_status and (cur.id is null or (cur.sort_order < 5 or cur.label = 'Pas intéressé')) then
      select * into target from public.commercial_statuses where segment = c.segment and label = 'Inscrit sur CarAlly' and active;
      if found then update public.companies set status_id = target.id where id = c.id; cur := target; end if;
    end if;
    update public.carally_accounts set signup_applied_at = now() where carally_id = a.carally_id;
    done := array_append(done, 'inscription');
  end if;

  if is_active and a.activation_applied_at is null then
    insert into public.interactions(company_id, kind, occurred_at, author_id, created_by, content)
    values (c.id, 'activation_detectee', coalesce(least(a.first_request_at, a.first_quote_at, a.first_booking_at), now()), null, null,
            'Activité détectée sur CarAlly : ' || a.requests_count || ' demande(s), ' || a.quotes_count || ' devis, '
            || a.bookings_count || ' réservation(s) confirmée(s).');
    if apply_status and (cur.id is null or cur.sort_order < 6 or cur.label = 'Pas intéressé') then
      select * into target from public.commercial_statuses
       where segment = c.segment and label in ('Actif sur CarAlly','Client actif') and active order by sort_order limit 1;
      if found then update public.companies set status_id = target.id where id = c.id; end if;
    end if;
    update public.carally_accounts set activation_applied_at = now() where carally_id = a.carally_id;
    done := array_append(done, 'activation');
  end if;
  return done;
end $$;

-- ---------------------------------------------------------------------------
-- Réception d'un lot lu dans CarAlly (GitHub Actions, service_role uniquement).
-- Rapprochement : SIRET exact → auto ; sinon même SIREN (autre établissement) → à vérifier.
-- Une décision humaine (valide / rejete / manuel) n'est jamais remplacée.
-- ---------------------------------------------------------------------------
create or replace function public.apply_carally_sync(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_id uuid; v_siret text; v_company uuid; v_method text; v_status text;
  prev public.carally_accounts; fx text[]; v_exists boolean;
  n int := 0; n_new int := 0; n_auto int := 0; n_check int := 0; n_signup int := 0; n_active int := 0;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then
    raise exception 'Lot invalide (tableau de 1000 lignes au plus attendu)';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_id := (r->>'carally_id')::uuid;
    v_siret := r->>'siret';
    if v_siret is null or v_siret !~ '^[0-9]{14}$' then continue; end if;
    select * into prev from public.carally_accounts where carally_id = v_id;
    v_exists := found;
    if not v_exists then n_new := n_new + 1; end if;

    insert into public.carally_accounts as t (carally_id, siret, segment, can_request, can_repair, department,
      signed_up_at, verification_status, verified_at, suspended, requests_count, first_request_at,
      quotes_count, first_quote_at, bookings_count, first_booking_at, last_activity_at, changed_at, synced_at)
    values (v_id, v_siret,
      case when coalesce((r->>'can_repair')::boolean, false) then 'repairer' else 'fleet' end,
      coalesce((r->>'can_request')::boolean, false), coalesce((r->>'can_repair')::boolean, false),
      left(r->>'department', 3), (r->>'signed_up_at')::timestamptz, left(r->>'verification_status', 20),
      (r->>'verified_at')::timestamptz, coalesce((r->>'suspended')::boolean, false),
      coalesce((r->>'requests_count')::int, 0), (r->>'first_request_at')::timestamptz,
      coalesce((r->>'quotes_count')::int, 0), (r->>'first_quote_at')::timestamptz,
      coalesce((r->>'bookings_count')::int, 0), (r->>'first_booking_at')::timestamptz,
      (r->>'last_activity_at')::timestamptz, (r->>'changed_at')::timestamptz, now())
    on conflict (carally_id) do update set
      siret = excluded.siret, segment = excluded.segment, can_request = excluded.can_request,
      can_repair = excluded.can_repair, department = excluded.department, signed_up_at = excluded.signed_up_at,
      verification_status = excluded.verification_status, verified_at = excluded.verified_at,
      suspended = excluded.suspended, requests_count = excluded.requests_count,
      first_request_at = excluded.first_request_at, quotes_count = excluded.quotes_count,
      first_quote_at = excluded.first_quote_at, bookings_count = excluded.bookings_count,
      first_booking_at = excluded.first_booking_at, last_activity_at = excluded.last_activity_at,
      changed_at = excluded.changed_at, synced_at = now();

    -- Rapprochement automatique tant qu'aucune décision humaine n'a été prise.
    if not v_exists or prev.match_status in ('sans_fiche','auto','a_verifier') then
      v_company := null; v_method := null; v_status := 'sans_fiche';
      select e.company_id into v_company from public.establishments e
        join public.companies c on c.id = e.company_id
       where e.siret = v_siret and not c.is_demo limit 1;
      if v_company is not null then v_method := 'siret'; v_status := 'auto';
      else
        select c.id into v_company from public.companies c where c.siren = left(v_siret, 9) and not c.is_demo limit 1;
        if v_company is not null then v_method := 'siren'; v_status := 'a_verifier'; end if;
      end if;
      begin
        update public.carally_accounts set company_id = v_company, match_method = v_method, match_status = v_status,
          matched_at = case when v_company is distinct from prev.company_id then now() else matched_at end
         where carally_id = v_id;
      end;
      if v_status = 'auto' then n_auto := n_auto + 1; elsif v_status = 'a_verifier' then n_check := n_check + 1; end if;
    end if;

    fx := public.carally_apply_effects(v_id);
    if 'inscription' = any(fx) then n_signup := n_signup + 1; end if;
    if 'activation' = any(fx) then n_active := n_active + 1; end if;
    n := n + 1;
  end loop;
  return jsonb_build_object('lignes', n, 'nouveaux', n_new, 'rapproches_siret', n_auto,
    'a_verifier', n_check, 'inscriptions', n_signup, 'activations', n_active);
end $$;

-- ---------------------------------------------------------------------------
-- Décision humaine : valider la suggestion, lier à une autre fiche, ou rejeter.
-- ---------------------------------------------------------------------------
create or replace function public.decide_carally_match(p_carally_id uuid, p_company_id uuid, p_accept boolean)
returns text[] language plpgsql security definer set search_path = public as $$
declare a public.carally_accounts;
begin
  if not public.is_app_user() then raise exception 'Accès refusé' using errcode = '42501'; end if;
  select * into a from public.carally_accounts where carally_id = p_carally_id for update;
  if not found then raise exception 'Compte CarAlly introuvable'; end if;
  if not p_accept then
    update public.carally_accounts set match_status = 'rejete', company_id = null, matched_at = now(), matched_by = auth.uid()
     where carally_id = p_carally_id;
    insert into public.audit_log(action, entity_type, entity_id, details)
    values ('carally.match_reject', 'company', a.company_id, jsonb_build_object('carally_id', p_carally_id));
    return '{}';
  end if;
  if p_company_id is null or not exists (select 1 from public.companies where id = p_company_id) then
    raise exception 'Fiche introuvable';
  end if;
  update public.carally_accounts set company_id = p_company_id, match_status = 'valide',
    match_method = case when p_company_id = a.company_id then a.match_method else 'manuel' end,
    matched_at = now(), matched_by = auth.uid(),
    -- Nouvelle fiche : ses effets (historique, statut) restent à appliquer.
    signup_applied_at = case when p_company_id = a.company_id then a.signup_applied_at end,
    activation_applied_at = case when p_company_id = a.company_id then a.activation_applied_at end
   where carally_id = p_carally_id;
  insert into public.audit_log(action, entity_type, entity_id, details)
  values ('carally.match_validate', 'company', p_company_id, jsonb_build_object('carally_id', p_carally_id));
  return public.carally_apply_effects(p_carally_id);
end $$;

revoke execute on function public.carally_apply_effects(uuid) from public, anon, authenticated;
revoke execute on function public.apply_carally_sync(jsonb) from public, anon, authenticated;
revoke execute on function public.decide_carally_match(uuid, uuid, boolean) from public, anon;
grant execute on function public.decide_carally_match(uuid, uuid, boolean) to authenticated;
grant execute on function public.apply_carally_sync(jsonb) to service_role;
grant all on public.carally_accounts, public.sync_runs to service_role;
