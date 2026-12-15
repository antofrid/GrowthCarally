-- S02 — Collecte : tâches, aperçu avant import, propositions (verrou manuel), quotas, journaux.
-- La collecte (GitHub Actions, clé service_role) écrit uniquement dans les tables d'aperçu.
-- L'import dans le CRM est déclenché par un utilisateur (fonction import_collection_results, RLS appliquée).

alter table public.establishments add column osm_ref text unique;   -- ex. « node/123 » (OpenStreetMap)

create table public.collection_jobs (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('collecte','import_csv')),
  label       text,
  params      jsonb not null default '{}'::jsonb,       -- sources, segments, pages max
  state       text not null default 'en_attente'
              check (state in ('en_attente','en_cours','annulee','terminee','erreur')),
  counters    jsonb not null default '{}'::jsonb,       -- compteurs agrégés (jamais de donnée nominative)
  error       text,
  started_at  timestamptz,
  finished_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid default auth.uid()
);
create index collection_jobs_state_idx on public.collection_jobs(state, created_at);

-- Aperçu avant import (purgé à 30 jours).
create table public.collection_results (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid not null references public.collection_jobs(id) on delete cascade,
  match_key   text not null,                 -- siret:… | osm:… | import:…
  segment     text not null check (segment in ('repairer','fleet')),
  display_name text not null,
  city        text,
  sources     text[] not null default '{}',
  payload     jsonb not null,                -- fiche normalisée, provenance par champ
  action      text not null default 'nouveau' check (action in ('nouveau','mise_a_jour')),
  excluded_reason text,                      -- hors cible probable (lavage, holding…) : non sélectionné par défaut
  status      text not null default 'a_valider' check (status in ('a_valider','importe','ignore','erreur')),
  company_id  uuid references public.companies(id) on delete set null,
  message     text,
  imported_at timestamptz,
  imported_by uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (job_id, match_key)
);
create index collection_results_job_idx on public.collection_results(job_id, status);

-- Valeur collectée pour un champ verrouillé par une correction manuelle (règle 7).
create table public.field_proposals (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid references public.companies(id) on delete cascade,
  entity_type text not null check (entity_type in ('company','establishment')),
  entity_id   uuid not null,
  field       text not null,
  value       text,
  current_value text,
  source      text not null check (source in ('sirene','osm','site','import','carally')),
  source_url  text,
  level       text not null check (level in ('verifie','declare','estime','deduit','inconnu')),
  status      text not null default 'a_valider' check (status in ('a_valider','accepte','refuse')),
  collected_at timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  uuid,
  created_at  timestamptz not null default now()
);
create unique index field_proposals_pending_uq on public.field_proposals(entity_type, entity_id, field, source)
  where status = 'a_valider';

create table public.api_usage (
  source text not null,
  day    date not null,
  calls  int not null default 0,
  primary key (source, day)
);

create table public.job_logs (
  id         uuid primary key default gen_random_uuid(),
  job_id     uuid references public.collection_jobs(id) on delete cascade,
  level      text not null check (level in ('info','avertissement','erreur')),
  message    text not null,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['collection_jobs','collection_results'] loop
    execute format('create trigger %I_updated_at before update on public.%I
                    for each row execute function public.set_updated_at()', t, t);
  end loop;
  foreach t in array array['collection_jobs','collection_results','field_proposals','api_usage','job_logs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
  foreach t in array array['collection_jobs','collection_results','field_proposals'] loop
    execute format('create policy members_all on public.%I for all to authenticated
                    using (public.is_app_user()) with check (public.is_app_user())', t);
  end loop;
  foreach t in array array['api_usage','job_logs'] loop
    execute format('create policy members_read on public.%I for select to authenticated using (public.is_app_user())', t);
  end loop;
end $$;

grant select, insert, update, delete on public.collection_jobs, public.collection_results, public.field_proposals to authenticated;
grant select on public.api_usage, public.job_logs to authenticated;
revoke insert, update, delete on public.api_usage, public.job_logs from authenticated;

-- ---------------------------------------------------------------------------
-- Application des champs collectés, avec provenance et respect du verrou manuel.
-- Une valeur nulle n'efface jamais une valeur existante. Retourne le nombre de propositions créées.
-- ---------------------------------------------------------------------------
create or replace function public.collection_apply_fields(
  p_entity_type text, p_entity_id uuid, p_company_id uuid, p_fields jsonb)
returns int language plpgsql security invoker set search_path = public as $$
declare
  k text; f jsonb; v text; v_tbl text; v_type text; v_allowed text[]; v_cur text; n int := 0;
  v_prov public.field_provenance;
begin
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then return 0; end if;
  if p_entity_type = 'company' then
    v_tbl := 'companies';
    v_allowed := array['siren','legal_name','display_name','legal_form','naf','headcount_range','company_category',
      'founded_on','admin_state','establishments_count','is_network','opposition_prospection'];
  elsif p_entity_type = 'establishment' then
    v_tbl := 'establishments';
    v_allowed := array['siret','trade_name','sign_name','address','postal_code','city_insee','city','department','region',
      'lat','lon','admin_state','diffusible','is_head_office','phone','email','website','opening_hours'];
  else
    raise exception 'Type d''entité inconnu : %', p_entity_type;
  end if;

  for k, f in select * from jsonb_each(p_fields) loop
    if not (k = any(v_allowed)) then raise exception 'Champ non autorisé : %', k; end if;
    v := f->>'v';
    if v is null then continue; end if;
    if coalesce(f->>'src','') not in ('sirene','osm','site','import','carally') then
      raise exception 'Source invalide pour %', k;
    end if;

    select * into v_prov from public.field_provenance
      where entity_type = p_entity_type and entity_id = p_entity_id and field = k;

    if found and v_prov.manual_lock then
      -- Règle 7 : proposition à valider, sauf valeur identique ou déjà refusée.
      if v_prov.value is distinct from v and not exists (
        select 1 from public.field_proposals where entity_type = p_entity_type and entity_id = p_entity_id
          and field = k and status = 'refuse' and value = v) then
        insert into public.field_proposals(company_id, entity_type, entity_id, field, value, current_value, source, source_url, level)
          values (p_company_id, p_entity_type, p_entity_id, k, v, v_prov.value, f->>'src', f->>'url', coalesce(f->>'lvl','declare'))
          on conflict (entity_type, entity_id, field, source) where status = 'a_valider'
          do update set value = excluded.value, current_value = excluded.current_value, collected_at = now();
        n := n + 1;
      end if;
      continue;
    end if;

    select format_type(a.atttypid, a.atttypmod) into v_type
      from pg_attribute a where a.attrelid = format('public.%I', v_tbl)::regclass and a.attname = k and not a.attisdropped;
    execute format('select (%I)::text from public.%I where id = $1', k, v_tbl) into v_cur using p_entity_id;
    if v_cur is distinct from v then
      execute format('update public.%I set %I = $1::%s where id = $2', v_tbl, k, v_type) using v, p_entity_id;
    end if;
    insert into public.field_provenance(entity_type, entity_id, field, value, source, source_url, level, collected_at)
      values (p_entity_type, p_entity_id, k, v, f->>'src', f->>'url', coalesce(f->>'lvl','declare'),
              coalesce((f->>'at')::timestamptz, now()))
      on conflict (entity_type, entity_id, field) do update
        set value = excluded.value, source = excluded.source, source_url = excluded.source_url,
            level = excluded.level, collected_at = excluded.collected_at;
  end loop;
  return n;
end $$;

-- Importe une ligne d'aperçu dans le CRM (entreprise + établissement + catégories).
create or replace function public.collection_import_one(p_id uuid)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  r public.collection_results; c jsonb; e jsonb; x jsonb;
  v_siren text; v_siret text; v_osm text; v_company uuid; v_est uuid; v_status uuid;
  v_new boolean := false; v_props int := 0; v_cur_siren text;
begin
  select * into r from public.collection_results where id = p_id;
  if not found then raise exception 'Résultat introuvable'; end if;
  c := coalesce(r.payload->'company', '{}'::jsonb);
  e := coalesce(r.payload->'establishment', '{}'::jsonb);
  v_siren := nullif(c->'fields'->'siren'->>'v', '');
  v_siret := nullif(e->'fields'->'siret'->>'v', '');
  v_osm   := nullif(e->>'osm_ref', '');

  if v_siret is not null then
    select id, company_id into v_est, v_company from public.establishments where siret = v_siret;
  end if;
  if v_est is null and v_osm is not null then
    select id, company_id into v_est, v_company from public.establishments where osm_ref = v_osm;
  end if;
  if v_company is null and v_siren is not null then
    select id into v_company from public.companies where siren = v_siren;
  end if;

  -- Import sans identifiant (CSV) : même nom et même code postal = même fiche.
  if v_company is null and v_siren is null and v_siret is null and v_osm is null then
    select co.id, es.id into v_company, v_est from public.companies co
      left join public.establishments es on es.company_id = co.id
      where lower(co.legal_name) = lower(c->'fields'->'legal_name'->>'v')
        and es.postal_code is not distinct from (e->'fields'->'postal_code'->>'v')
      limit 1;
  end if;

  -- Entreprise connue, ligne sans SIRET ni OSM : on complète son établissement principal.
  if v_est is null and v_company is not null and v_siret is null and v_osm is null then
    select id into v_est from public.establishments where company_id = v_company
      order by is_head_office desc, created_at limit 1;
  end if;

  -- Fiche créée depuis OSM seul, désormais rapprochée d'une entreprise SIRENE.
  if v_est is not null and v_siren is not null then
    select siren into v_cur_siren from public.companies where id = v_company;
    if v_cur_siren is null and exists (select 1 from public.companies where siren = v_siren and id <> v_company) then
      raise exception 'Doublon : la fiche OpenStreetMap existe à part de l''entreprise SIREN % (fusion manuelle)', v_siren;
    end if;
  end if;

  if v_company is null then
    select id into v_status from public.commercial_statuses
      where segment = r.segment and active order by sort_order limit 1;
    insert into public.companies(segment, siren, legal_name, status_id)
      values (r.segment, v_siren, coalesce(c->'fields'->'legal_name'->>'v', r.display_name), v_status)
      returning id into v_company;
    v_new := true;
  end if;

  if v_est is null and (v_siret is not null or v_osm is not null) then
    insert into public.establishments(company_id, siret, osm_ref) values (v_company, v_siret, v_osm)
      returning id into v_est;
  elsif v_est is not null and v_osm is not null then
    update public.establishments set osm_ref = v_osm where id = v_est and osm_ref is null
      and not exists (select 1 from public.establishments where osm_ref = v_osm);
  end if;
  if v_est is null and e ? 'fields' then
    insert into public.establishments(company_id) values (v_company) returning id into v_est;
  end if;

  v_props := v_props + public.collection_apply_fields('company', v_company, v_company, c->'fields');
  if v_est is not null then
    v_props := v_props + public.collection_apply_fields('establishment', v_est, v_company, e->'fields');
    for x in select * from jsonb_array_elements(coalesce(r.payload->'categories', '[]'::jsonb)) loop
      insert into public.establishment_categories(establishment_id, category_id, confidence, source)
        select v_est, id, coalesce(x->>'confidence','deduit'), coalesce(x->>'source','regle')
        from public.categories where segment = r.segment and label = x->>'label' and active
        on conflict do nothing;
    end loop;
  end if;

  return jsonb_build_object('company_id', v_company, 'nouvelle', v_new, 'propositions', v_props);
end $$;

-- Import groupé : chaque ligne est indépendante (une erreur n'annule pas les autres).
create or replace function public.import_collection_results(p_ids uuid[])
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid; v_res jsonb; n_ok int := 0; n_new int := 0; n_err int := 0; n_prop int := 0;
begin
  for v_id in select id from public.collection_results where id = any(p_ids) and status in ('a_valider','erreur') loop
    begin
      v_res := public.collection_import_one(v_id);
      update public.collection_results set status = 'importe', company_id = (v_res->>'company_id')::uuid,
        imported_at = now(), imported_by = auth.uid(),
        message = case when (v_res->>'propositions')::int > 0
          then (v_res->>'propositions') || ' proposition(s) sur des champs verrouillés' end
        where id = v_id;
      n_ok := n_ok + 1;
      if (v_res->>'nouvelle')::boolean then n_new := n_new + 1; end if;
      n_prop := n_prop + (v_res->>'propositions')::int;
    exception when others then
      update public.collection_results set status = 'erreur', message = left(sqlerrm, 300) where id = v_id;
      n_err := n_err + 1;
    end;
  end loop;
  return jsonb_build_object('importes', n_ok, 'nouvelles', n_new, 'erreurs', n_err, 'propositions', n_prop);
end $$;

-- Accepter une proposition : la valeur collectée remplace la correction manuelle (verrou levé).
create or replace function public.decide_field_proposal(p_id uuid, p_accept boolean)
returns void language plpgsql security invoker set search_path = public as $$
declare p public.field_proposals; v_tbl text; v_type text;
begin
  select * into p from public.field_proposals where id = p_id and status = 'a_valider' for update;
  if not found then raise exception 'Proposition introuvable ou déjà traitée'; end if;
  if p_accept then
    v_tbl := case p.entity_type when 'company' then 'companies' else 'establishments' end;
    select format_type(a.atttypid, a.atttypmod) into v_type from pg_attribute a
      where a.attrelid = format('public.%I', v_tbl)::regclass and a.attname = p.field and not a.attisdropped;
    if v_type is null then raise exception 'Champ inconnu : %', p.field; end if;
    execute format('update public.%I set %I = $1::%s where id = $2', v_tbl, p.field, v_type) using p.value, p.entity_id;
    update public.field_provenance set manual_lock = false
      where entity_type = p.entity_type and entity_id = p.entity_id and field = p.field;
    update public.field_provenance set value = p.value, source = p.source, source_url = p.source_url,
      level = p.level, collected_at = p.collected_at, verified_at = now()
      where entity_type = p.entity_type and entity_id = p.entity_id and field = p.field;
  end if;
  update public.field_proposals set status = case when p_accept then 'accepte' else 'refuse' end,
    decided_at = now(), decided_by = auth.uid() where id = p_id;
end $$;

-- Purge (appelée par la collecte) : aperçu > 30 jours, journaux > 90 jours.
create or replace function public.purge_collection() returns void
language sql security invoker set search_path = public as $$
  delete from public.collection_results where created_at < now() - interval '30 days';
  delete from public.job_logs where created_at < now() - interval '90 days';
$$;

revoke execute on function public.collection_apply_fields(text, uuid, uuid, jsonb) from public, anon;
revoke execute on function public.collection_import_one(uuid) from public, anon;
revoke execute on function public.import_collection_results(uuid[]) from public, anon;
revoke execute on function public.decide_field_proposal(uuid, boolean) from public, anon;
revoke execute on function public.purge_collection() from public, anon, authenticated;
grant execute on function public.collection_apply_fields(text, uuid, uuid, jsonb) to authenticated;
grant execute on function public.collection_import_one(uuid) to authenticated;
grant execute on function public.import_collection_results(uuid[]) to authenticated;
grant execute on function public.decide_field_proposal(uuid, boolean) to authenticated;
