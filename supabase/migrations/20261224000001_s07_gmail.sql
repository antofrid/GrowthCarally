-- CarAlly Growth — S07 (17/12/2026, D-47) : lecture de la boîte Gmail d'Antonio (IMAP, lecture seule)
-- pour noter sur les fiches les e-mails envoyés aux prospects et leurs réponses.
-- GitHub Actions lit « Tous les messages » avec un mot de passe d'application, ne garde que les
-- messages échangés avec une adresse connue d'un prospect, et les transmet ici (clé service_role).
-- Rien d'autre de la boîte n'est transmis ni conservé. Aucun e-mail n'est envoyé.

-- Journal des messages déjà traités (un par message Gmail et par fiche) : rend la lecture rejouable.
create table public.mail_log (
  id            uuid primary key default gen_random_uuid(),
  gm_id         text not null check (char_length(gm_id) between 1 and 200),
  company_id    uuid not null references public.companies(id) on delete cascade,
  address       text not null check (address = lower(address) and char_length(address) <= 254),
  direction     text not null check (direction in ('envoye','recu','auto')),
  occurred_at   timestamptz not null,
  subject       text check (char_length(subject) <= 200),
  outcome       text not null check (outcome in ('historique','campagne','deja_note','reponse','auto')),
  interaction_id uuid references public.interactions(id) on delete set null,
  email_message_id uuid references public.email_messages(id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (gm_id, company_id)
);
create index mail_log_company_idx on public.mail_log(company_id, occurred_at desc);
alter table public.mail_log enable row level security;
revoke all on public.mail_log from anon, authenticated;
grant select on public.mail_log to authenticated;
create policy members_read on public.mail_log for select to authenticated using (public.is_app_user());
grant all on public.mail_log to service_role;

-- Historique des lectures : même table que la synchro CarAlly.
alter table public.sync_runs drop constraint sync_runs_kind_check;
alter table public.sync_runs add constraint sync_runs_kind_check check (kind in ('carally','gmail'));

insert into public.settings(key, value, description) values
  ('gmail_sync', '{}'::jsonb, 'Lecture Gmail (S07) : position de lecture, mise à jour par GitHub Actions')
on conflict (key) do nothing;

-- Adresses e-mail connues des prospects (fiches non archivées). Le script ne garde que les messages
-- échangés avec l'une d'elles : le reste de la boîte n'est jamais envoyé à la base.
create or replace function public.gmail_known_addresses() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct a), '{}') from (
    select lower(trim(ct.email)) a from public.contacts ct join public.companies c on c.id = ct.company_id
     where c.archived_at is null and ct.email like '%@%'
    union all
    select lower(trim(e.email)) from public.establishments e join public.companies c on c.id = e.company_id
     where c.archived_at is null and e.email like '%@%'
    union all
    select r.email from public.campaign_recipients r join public.companies c on c.id = r.company_id
     where c.archived_at is null and r.email is not null
  ) s;
$$;

create or replace function public.gmail_sync_start(p_mode text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_run uuid;
begin
  if p_mode not in ('write','dry') then raise exception 'Mode invalide'; end if;
  -- Une lecture abandonnée (job tué) ne reste pas « en cours ».
  update public.sync_runs set status = 'erreur', finished_at = now(), error = 'Interrompue'
   where kind = 'gmail' and status = 'en_cours' and started_at < now() - interval '30 minutes';
  insert into public.sync_runs(kind, mode) values ('gmail', p_mode) returning id into v_run;
  return jsonb_build_object('run_id', v_run,
    'cursor', coalesce((select value from public.settings where key = 'gmail_sync'), '{}'::jsonb));
end $$;

-- p_items : [{gm_id, direction: envoye|recu|auto, address, subject, at, snippet}], une ligne par adresse de prospect.
create or replace function public.gmail_record(p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  it record; v_addr text; v_company uuid; v_subject text; v_snip text;
  rec public.campaign_recipients; v_camp public.campaigns; v_cur jsonb; v_next jsonb;
  v_msg uuid; v_int uuid; v_outcome text; v_n int; v_seg text; v_status uuid;
  s_hist int := 0; s_camp int := 0; s_deja int := 0; s_rep int := 0; s_auto int := 0; s_skip int := 0; s_stop int := 0; s_contacte int := 0;
begin
  if jsonb_typeof(p_items) <> 'array' then raise exception 'Liste attendue'; end if;
  for it in select * from jsonb_to_recordset(p_items) as x(gm_id text, direction text, address text, subject text, at timestamptz, snippet text) loop
    v_addr := lower(trim(it.address));
    if it.gm_id is null or it.at is null or v_addr !~ '^[^\s@]+@[^\s@]+$' or it.direction not in ('envoye','recu','auto') then
      raise exception 'Élément invalide'; end if;
    v_subject := left(coalesce(nullif(trim(it.subject), ''), '(sans objet)'), 200);
    v_snip := left(nullif(trim(it.snippet), ''), 600);

    for v_company in
      select distinct s.company_id from (
        select company_id from public.contacts where lower(trim(email)) = v_addr
        union select company_id from public.establishments where lower(trim(email)) = v_addr
        union select company_id from public.campaign_recipients where email = v_addr
      ) s join public.companies c on c.id = s.company_id where c.archived_at is null
    loop
      if exists (select 1 from public.mail_log where gm_id = it.gm_id and company_id = v_company) then s_skip := s_skip + 1; continue; end if;
      v_msg := null; v_int := null;

      if it.direction = 'envoye' then
        -- 1) Étape due d'une campagne « Envoi manuel » active : l'envoi compte comme « J'ai envoyé ».
        select r.* into rec from public.campaign_recipients r join public.campaigns c on c.id = r.campaign_id
         where r.company_id = v_company and r.email = v_addr and c.manual and c.status = 'active'
           and r.state = 'actif' and r.next_due_at is not null and r.next_due_at <= it.at
         order by r.next_due_at limit 1 for update of r;
        if found then
          select * into v_camp from public.campaigns where id = rec.campaign_id;
          v_cur := v_camp.steps -> rec.next_step;
        else v_cur := null; end if;

        if v_cur is not null then
          insert into public.email_messages(campaign_id, recipient_id, company_id, step, to_email, subject, body, mode, status, channel, sent_at)
          values (rec.campaign_id, rec.id, v_company, rec.next_step, v_addr, v_subject,
                  coalesce(v_snip, '(envoi lu dans Gmail ; texte non conservé)'), 'manuel', 'envoye', 'email', it.at)
          returning id into v_msg;
          insert into public.interactions(company_id, contact_id, kind, occurred_at, content)
          values (v_company, rec.contact_id, 'email_envoye', it.at,
                  left('Campagne « ' || v_camp.name || ' », étape ' || (rec.next_step + 1) || '/' || jsonb_array_length(v_camp.steps)
                       || ' (e-mail, lu dans Gmail) : ' || v_subject, 4000))
          returning id into v_int;
          v_next := v_camp.steps -> (rec.next_step + 1);
          update public.campaign_recipients set
            last_sent_at = it.at, next_step = rec.next_step + 1,
            next_due_at = case when v_next is null then null
                               else it.at + make_interval(days => greatest(0, (v_next->>'day')::int - (v_cur->>'day')::int)) end,
            state = case when v_next is null then 'termine' else 'actif' end
           where id = rec.id;
          v_outcome := 'campagne'; s_camp := s_camp + 1;
        -- 2) Déjà noté à la main (« J'ai envoyé ») ou envoyé par Brevo dans les 24 h : rien de plus.
        elsif exists (select 1 from public.email_messages m where m.company_id = v_company and m.channel = 'email'
                        and m.mode in ('manuel','reel') and m.status = 'envoye' and lower(m.to_email) = v_addr
                        and m.sent_at between it.at - interval '1 day' and it.at + interval '1 day') then
          v_outcome := 'deja_note'; s_deja := s_deja + 1;
        -- 3) Sinon : ligne dans l'historique de la fiche.
        else
          insert into public.interactions(company_id, kind, occurred_at, content)
          values (v_company, 'email_envoye', it.at, left('E-mail envoyé à ' || v_addr || ' (lu dans Gmail) : ' || v_subject, 4000))
          returning id into v_int;
          v_outcome := 'historique'; s_hist := s_hist + 1;
        end if;

        -- Statut : « À qualifier », « À contacter » ou vide → « Contacté ». Jamais en arrière.
        select c.segment, c.status_id into v_seg, v_status from public.companies c where c.id = v_company;
        if v_status is null or exists (select 1 from public.commercial_statuses where id = v_status and label in ('À qualifier','À contacter')) then
          update public.companies set status_id = (select id from public.commercial_statuses where segment = v_seg and label = 'Contacté' limit 1)
           where id = v_company and exists (select 1 from public.commercial_statuses where segment = v_seg and label = 'Contacté');
          get diagnostics v_n = row_count; s_contacte := s_contacte + v_n;
        end if;

      elsif it.direction = 'recu' then
        insert into public.interactions(company_id, kind, occurred_at, content)
        values (v_company, 'email_recu', it.at,
                left('Réponse de ' || v_addr || ' (lue dans Gmail) : ' || v_subject || coalesce(E'\n' || v_snip, ''), 4000))
        returning id into v_int;
        -- Une vraie réponse arrête les séquences en cours (comme « A répondu »).
        update public.campaign_recipients set state = 'repondu', next_due_at = null,
               stop_reason = 'Réponse reçue le ' || to_char(it.at at time zone 'Europe/Paris', 'DD/MM/YYYY') || ' (Gmail)'
         where company_id = v_company and state = 'actif';
        get diagnostics v_n = row_count; s_stop := s_stop + v_n;
        v_outcome := 'reponse'; s_rep := s_rep + 1;

      else  -- réponse automatique (absence, accusé de réception) : notée, ne stoppe rien.
        insert into public.interactions(company_id, kind, occurred_at, content)
        values (v_company, 'email_recu', it.at, left('Réponse automatique de ' || v_addr || ' (lue dans Gmail) : ' || v_subject, 4000))
        returning id into v_int;
        v_outcome := 'auto'; s_auto := s_auto + 1;
      end if;

      insert into public.mail_log(gm_id, company_id, address, direction, occurred_at, subject, outcome, interaction_id, email_message_id)
      values (it.gm_id, v_company, v_addr, it.direction, it.at, v_subject, v_outcome, v_int, v_msg);
    end loop;
  end loop;
  return jsonb_build_object('historique', s_hist, 'campagne', s_camp, 'deja_note', s_deja, 'reponses', s_rep,
    'auto', s_auto, 'deja_lus', s_skip, 'sequences_arretees', s_stop, 'passes_contacte', s_contacte);
end $$;

create or replace function public.gmail_sync_finish(p_run uuid, p_ok boolean, p_cursor jsonb, p_rows int, p_stats jsonb, p_error text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.sync_runs set status = case when p_ok then 'ok' else 'erreur' end, finished_at = now(),
         rows_read = coalesce(p_rows, 0), stats = coalesce(p_stats, '{}'::jsonb), error = left(p_error, 1000),
         cursor_after = case when p_ok then now() end
   where id = p_run and kind = 'gmail';
  -- La position n'avance qu'après une lecture réussie en écriture.
  if p_ok and p_cursor is not null and (select mode from public.sync_runs where id = p_run) = 'write' then
    update public.settings set value = p_cursor, updated_at = now() where key = 'gmail_sync';
  end if;
end $$;

revoke all on function public.gmail_known_addresses() from public, anon, authenticated;
revoke all on function public.gmail_sync_start(text) from public, anon, authenticated;
revoke all on function public.gmail_record(jsonb) from public, anon, authenticated;
revoke all on function public.gmail_sync_finish(uuid, boolean, jsonb, int, jsonb, text) from public, anon, authenticated;
grant execute on function public.gmail_known_addresses() to service_role;
grant execute on function public.gmail_sync_start(text) to service_role;
grant execute on function public.gmail_record(jsonb) to service_role;
grant execute on function public.gmail_sync_finish(uuid, boolean, jsonb, int, jsonb, text) to service_role;
