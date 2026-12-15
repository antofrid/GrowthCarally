-- CarAlly Growth — S05 : campagnes e-mail en SIMULATION.
-- Aucun envoi réel possible : une contrainte impose campaigns.simulation = true (levée seulement par
-- une migration ultérieure, après accord écrit d'Antonio). Niveau 1 : chaque message est validé à la main.
-- Arrêts automatiques : statut « stops_campaigns », liste d'exclusion, désinscription, réponse, pause.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.email_templates (
  id          uuid primary key default gen_random_uuid(),
  segment     text check (segment in ('repairer','fleet')),
  name        text not null check (char_length(name) between 1 and 120),
  subject     text not null check (char_length(subject) between 1 and 200),
  body        text not null check (char_length(body) between 1 and 10000),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid default auth.uid()
);

create table public.campaigns (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 120),
  segment     text not null check (segment in ('repairer','fleet')),
  steps       jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) <= 6),
  status      text not null default 'brouillon' check (status in ('brouillon','active','en_pause','terminee')),
  simulation  boolean not null default true,
  daily_cap   int check (daily_cap between 1 and 200),
  sender_name text not null default 'L''équipe CarAlly' check (char_length(sender_name) between 1 and 120),
  signup_url  text not null default 'https://carally.fr' check (signup_url ~ '^https://'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid default auth.uid(),
  constraint campaigns_simulation_only check (simulation) -- S05 : aucun envoi réel
);

create table public.campaign_recipients (
  id            uuid primary key default gen_random_uuid(),
  campaign_id   uuid not null references public.campaigns(id) on delete cascade,
  company_id    uuid not null references public.companies(id) on delete cascade,
  contact_id    uuid references public.contacts(id) on delete set null,
  email         text not null check (email = lower(email) and email ~ '^[^\s@]+@[^\s@]+\.[a-z]{2,}$'),
  next_step     int not null default 0,
  next_due_at   timestamptz default now(),
  state         text not null default 'actif' check (state in ('actif','termine','repondu','arrete')),
  stop_reason   text check (char_length(stop_reason) <= 300),
  opposition    boolean not null default false,
  unsubscribe_token uuid not null unique default gen_random_uuid(),
  added_at      timestamptz not null default now(),
  added_by      uuid default auth.uid(),
  last_sent_at  timestamptz,
  updated_at    timestamptz not null default now(),
  unique (campaign_id, company_id)
);
create index campaign_recipients_due_idx on public.campaign_recipients(campaign_id, state, next_due_at);
create index campaign_recipients_email_idx on public.campaign_recipients(email);
create index campaign_recipients_company_idx on public.campaign_recipients(company_id);

create table public.email_messages (
  id            uuid primary key default gen_random_uuid(),
  campaign_id   uuid not null references public.campaigns(id) on delete cascade,
  recipient_id  uuid not null references public.campaign_recipients(id) on delete cascade,
  company_id    uuid not null references public.companies(id) on delete cascade,
  step          int not null,
  to_email      text not null,
  subject       text not null check (char_length(subject) <= 200),
  body          text not null check (char_length(body) <= 20000),
  mode          text not null check (mode in ('simulation','reel')),
  status        text not null check (status in ('simule','a_envoyer','envoye','erreur')),
  external_message_id text,
  external_thread_id  text,
  sent_at       timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  unique (recipient_id, step)
);
create index email_messages_day_idx on public.email_messages(mode, sent_at);
create index email_messages_company_idx on public.email_messages(company_id, sent_at desc);

-- Liste d'exclusion : jamais purgée automatiquement (seul l'admin peut retirer une ligne, journalisé).
create table public.suppression_list (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('email','domaine','siren')),
  value       text not null check (value = lower(value) and char_length(value) between 3 and 254),
  reason      text not null check (reason in ('desinscription','opposition','invalide','demande_suppression','manuel')),
  note        text check (char_length(note) <= 500),
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid(),
  unique (kind, value)
);

create trigger email_templates_updated_at before update on public.email_templates for each row execute function public.set_updated_at();
create trigger campaigns_updated_at before update on public.campaigns for each row execute function public.set_updated_at();
create trigger campaign_recipients_updated_at before update on public.campaign_recipients for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS : membres actifs seulement. Ajout de destinataires et « envoi » uniquement par fonctions.
-- ---------------------------------------------------------------------------
alter table public.email_templates enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_recipients enable row level security;
alter table public.email_messages enable row level security;
alter table public.suppression_list enable row level security;
revoke all on public.email_templates, public.campaigns, public.campaign_recipients, public.email_messages, public.suppression_list from anon, authenticated;

grant select, insert, update, delete on public.email_templates, public.campaigns to authenticated;
create policy members_all on public.email_templates for all to authenticated using (public.is_app_user()) with check (public.is_app_user());
create policy members_all on public.campaigns for all to authenticated using (public.is_app_user()) with check (public.is_app_user());

-- Destinataires : lecture, et seulement l'arrêt / « a répondu » / retrait (pas d'ajout direct).
grant select, delete on public.campaign_recipients to authenticated;
grant update (state, stop_reason) on public.campaign_recipients to authenticated;
create policy members_read on public.campaign_recipients for select to authenticated using (public.is_app_user());
create policy members_stop on public.campaign_recipients for update to authenticated
  using (public.is_app_user()) with check (public.is_app_user() and state in ('repondu','arrete'));
create policy members_delete on public.campaign_recipients for delete to authenticated
  using (public.is_app_user() and not exists (select 1 from public.email_messages m where m.recipient_id = campaign_recipients.id));

grant select on public.email_messages to authenticated;
create policy members_read on public.email_messages for select to authenticated using (public.is_app_user());

grant select, insert, delete on public.suppression_list to authenticated;
create policy members_read on public.suppression_list for select to authenticated using (public.is_app_user());
create policy members_insert on public.suppression_list for insert to authenticated with check (public.is_app_user());
create policy admin_delete on public.suppression_list for delete to authenticated using (public.is_app_admin());

-- ---------------------------------------------------------------------------
-- Règles communes
-- ---------------------------------------------------------------------------
create or replace function public.campaign_block_reason(p_company uuid, p_email text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when c.archived_at is not null then 'Fiche archivée'
    when s.stops_campaigns then 'Statut : ' || s.label
    when x.id is not null then 'Exclusion (' || case x.kind when 'email' then 'adresse' else x.kind end || ') : ' || x.reason
  end
  from public.companies c
  left join public.commercial_statuses s on s.id = c.status_id
  left join lateral (
    select * from public.suppression_list l
     where (l.kind = 'email' and l.value = p_email)
        or (l.kind = 'domaine' and l.value = split_part(p_email, '@', 2))
        or (l.kind = 'siren' and c.siren is not null and l.value = c.siren)
     limit 1) x on true
  where c.id = p_company;
$$;
revoke all on function public.campaign_block_reason(uuid, text) from public, anon;

-- Statut qui arrête les campagnes (manuel, action groupée ou synchro CarAlly) → arrêt des séquences en cours.
create or replace function public.campaign_stop_on_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_label text;
begin
  select label into v_label from public.commercial_statuses where id = new.status_id and stops_campaigns;
  if v_label is not null then
    update public.campaign_recipients set state = 'arrete', stop_reason = 'Statut : ' || v_label, next_due_at = null
     where company_id = new.id and state = 'actif';
  end if;
  if new.archived_at is not null and old.archived_at is null then
    update public.campaign_recipients set state = 'arrete', stop_reason = 'Fiche archivée', next_due_at = null
     where company_id = new.id and state = 'actif';
  end if;
  return new;
end $$;
create trigger companies_stop_campaigns after update of status_id, archived_at on public.companies
  for each row execute function public.campaign_stop_on_status();

-- Nouvelle exclusion → arrêt des séquences concernées.
create or replace function public.campaign_stop_on_suppression() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.campaign_recipients r set state = 'arrete', next_due_at = null,
         stop_reason = 'Exclusion (' || case new.kind when 'email' then 'adresse' else new.kind end || ') : ' || new.reason
   where r.state = 'actif' and (
         (new.kind = 'email' and r.email = new.value)
      or (new.kind = 'domaine' and split_part(r.email, '@', 2) = new.value)
      or (new.kind = 'siren' and exists (select 1 from public.companies c where c.id = r.company_id and c.siren = new.value)));
  return new;
end $$;
create trigger suppression_stop_campaigns after insert on public.suppression_list
  for each row execute function public.campaign_stop_on_suppression();

-- ---------------------------------------------------------------------------
-- Ajout de destinataires : adresse = contact sans opposition (le plus ancien), sinon siège, sinon autre établissement.
-- Écartés : déjà présents, autre segment, archivés, statut qui arrête, exclusion, sans e-mail.
-- L'opposition SIRENE n'écarte pas (V-03) : elle est recopiée pour le badge.
-- ---------------------------------------------------------------------------
create or replace function public.campaign_add_recipients(p_campaign uuid, p_company_ids uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_camp public.campaigns; c public.companies; v_email text; v_contact uuid; v_block text;
  n_added int := 0; sk jsonb := '{}'::jsonb; v_id uuid;
begin
  if not public.is_app_user() then raise exception 'Accès refusé'; end if;
  if coalesce(array_length(p_company_ids, 1), 0) > 500 then raise exception '500 fiches au plus par ajout'; end if;
  select * into v_camp from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campagne introuvable'; end if;
  if v_camp.status = 'terminee' then raise exception 'Campagne terminée'; end if;

  foreach v_id in array p_company_ids loop
    select * into c from public.companies where id = v_id;
    if not found then continue; end if;
    if exists (select 1 from public.campaign_recipients where campaign_id = p_campaign and company_id = v_id) then
      sk := jsonb_set(sk, '{deja}', to_jsonb(coalesce((sk->>'deja')::int, 0) + 1)); continue;
    end if;
    if c.segment <> v_camp.segment then
      sk := jsonb_set(sk, '{autre_segment}', to_jsonb(coalesce((sk->>'autre_segment')::int, 0) + 1)); continue;
    end if;
    v_email := null; v_contact := null;
    select lower(trim(k.email)), k.id into v_email, v_contact from public.contacts k
     where k.company_id = v_id and not k.opposition and k.email is not null
       and lower(trim(k.email)) ~ '^[^\s@]+@[^\s@]+\.[a-z]{2,}$'
     order by k.created_at limit 1;
    if v_email is null then
      v_contact := null;
      select lower(trim(e.email)) into v_email from public.establishments e
       where e.company_id = v_id and e.email is not null and lower(trim(e.email)) ~ '^[^\s@]+@[^\s@]+\.[a-z]{2,}$'
       order by e.is_head_office desc, e.created_at limit 1;
    end if;
    v_block := public.campaign_block_reason(v_id, coalesce(v_email, ''));
    if v_block = 'Fiche archivée' then
      sk := jsonb_set(sk, '{archive}', to_jsonb(coalesce((sk->>'archive')::int, 0) + 1)); continue;
    elsif v_block like 'Statut%' then
      sk := jsonb_set(sk, '{statut}', to_jsonb(coalesce((sk->>'statut')::int, 0) + 1)); continue;
    elsif v_block like 'Exclusion%' then
      sk := jsonb_set(sk, '{exclusion}', to_jsonb(coalesce((sk->>'exclusion')::int, 0) + 1)); continue;
    end if;
    if v_email is null then
      sk := jsonb_set(sk, '{sans_email}', to_jsonb(coalesce((sk->>'sans_email')::int, 0) + 1)); continue;
    end if;
    insert into public.campaign_recipients(campaign_id, company_id, contact_id, email, opposition)
    values (p_campaign, v_id, v_contact, v_email, c.opposition_prospection);
    n_added := n_added + 1;
  end loop;
  return jsonb_build_object('added', n_added, 'skipped', sk);
end $$;

-- ---------------------------------------------------------------------------
-- Validation d'un message (niveau 1) : contrôle de toutes les règles, puis enregistrement.
-- S05 : uniquement en simulation (aucun envoi, aucune interaction ajoutée à la fiche).
-- ---------------------------------------------------------------------------
create or replace function public.campaign_record_send(p_recipient uuid, p_subject text, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.campaign_recipients; v_camp public.campaigns; v_block text; v_cap int; v_sent int;
  v_mode text; v_steps jsonb; v_next jsonb; v_cur jsonb; v_msg uuid;
begin
  if not public.is_app_user() then raise exception 'Accès refusé'; end if;
  select * into r from public.campaign_recipients where id = p_recipient for update;
  if not found then raise exception 'Destinataire introuvable'; end if;
  select * into v_camp from public.campaigns where id = r.campaign_id;

  if v_camp.status <> 'active' then return jsonb_build_object('ok', false, 'reason', 'Campagne non active (' || v_camp.status || ')'); end if;
  if r.state <> 'actif' then return jsonb_build_object('ok', false, 'reason', 'Destinataire hors séquence'); end if;
  if r.next_due_at is null or r.next_due_at > now() then return jsonb_build_object('ok', false, 'reason', 'Étape pas encore due'); end if;

  if not v_camp.simulation then raise exception 'Envoi réel non disponible (S05 : simulation uniquement)'; end if;
  v_mode := 'simulation';

  v_block := public.campaign_block_reason(r.company_id, r.email);
  if v_block is not null then
    update public.campaign_recipients set state = 'arrete', stop_reason = v_block, next_due_at = null where id = r.id;
    return jsonb_build_object('ok', false, 'reason', v_block);
  end if;

  select coalesce(v_camp.daily_cap, (select (value)::text::int from public.settings where key = 'email_daily_cap'), 20) into v_cap;
  select count(*) into v_sent from public.email_messages
   where mode = v_mode and sent_at >= (date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris');
  if v_sent >= v_cap then return jsonb_build_object('ok', false, 'reason', 'Plafond du jour atteint (' || v_cap || ')'); end if;

  v_steps := v_camp.steps;
  v_cur := v_steps -> r.next_step;
  if v_cur is null then return jsonb_build_object('ok', false, 'reason', 'Aucune étape à envoyer'); end if;
  if char_length(coalesce(trim(p_subject), '')) = 0 or char_length(p_subject) > 200 then raise exception 'Objet invalide'; end if;
  if char_length(coalesce(p_body, '')) = 0 or char_length(p_body) > 20000 then raise exception 'Message invalide'; end if;
  if position(r.unsubscribe_token::text in p_body) = 0 then raise exception 'Lien de désinscription absent du message'; end if;

  insert into public.email_messages(campaign_id, recipient_id, company_id, step, to_email, subject, body, mode, status)
  values (r.campaign_id, r.id, r.company_id, r.next_step, r.email, trim(p_subject), p_body, v_mode, 'simule')
  returning id into v_msg;

  v_next := v_steps -> (r.next_step + 1);
  update public.campaign_recipients set
    last_sent_at = now(), next_step = r.next_step + 1,
    next_due_at = case when v_next is null then null
                       else now() + make_interval(days => greatest(0, (v_next->>'day')::int - (v_cur->>'day')::int)) end,
    state = case when v_next is null then 'termine' else 'actif' end
   where id = r.id;
  return jsonb_build_object('ok', true, 'message_id', v_msg);
end $$;

-- Simulation : avancer le temps (rend dues les relances J7/J15 sans attendre).
create or replace function public.campaign_simulate_time(p_campaign uuid, p_days int)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_app_user() then raise exception 'Accès refusé'; end if;
  if p_days not between 1 and 30 then raise exception 'Entre 1 et 30 jours'; end if;
  if not exists (select 1 from public.campaigns where id = p_campaign and simulation) then raise exception 'Campagne réelle : impossible'; end if;
  update public.campaign_recipients set next_due_at = next_due_at - make_interval(days => p_days)
   where campaign_id = p_campaign and state = 'actif' and next_due_at is not null;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Désinscription publique (page /desinscription?t=…, sans compte). Ne renvoie aucune donnée.
-- Lien d'une campagne en simulation : rien n'est enregistré.
-- ---------------------------------------------------------------------------
create or replace function public.unsubscribe(p_token uuid)
returns text language plpgsql security definer set search_path = public as $$
declare r public.campaign_recipients; v_sim boolean;
begin
  select * into r from public.campaign_recipients where unsubscribe_token = p_token;
  if not found then return 'invalide'; end if;
  select simulation into v_sim from public.campaigns where id = r.campaign_id;
  if v_sim then return 'simulation'; end if;
  if exists (select 1 from public.suppression_list where kind = 'email' and value = r.email) then return 'deja'; end if;
  insert into public.suppression_list(kind, value, reason, note, created_by)
  values ('email', r.email, 'desinscription', 'Lien de désinscription', null);
  insert into public.interactions(company_id, kind, author_id, created_by, content)
  values (r.company_id, 'objection', null, null, 'Désinscription des e-mails (lien du message) : ' || r.email);
  return 'ok';
end $$;

revoke all on function public.campaign_add_recipients(uuid, uuid[]) from public, anon;
revoke all on function public.campaign_record_send(uuid, text, text) from public, anon;
revoke all on function public.campaign_simulate_time(uuid, int) from public, anon;
revoke all on function public.campaign_stop_on_status() from public, anon, authenticated;
revoke all on function public.campaign_stop_on_suppression() from public, anon, authenticated;
grant execute on function public.campaign_add_recipients(uuid, uuid[]) to authenticated;
grant execute on function public.campaign_record_send(uuid, text, text) to authenticated;
grant execute on function public.campaign_simulate_time(uuid, int) to authenticated;
revoke all on function public.unsubscribe(uuid) from public;
grant execute on function public.unsubscribe(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Modèles de départ (à relire et adapter ; aucune promesse chiffrée sur CarAlly).
-- ---------------------------------------------------------------------------
insert into public.email_templates(segment, name, subject, body, created_by) values
('repairer', 'Réparateurs · J0 · Présentation', 'CarAlly : des demandes de réparation de professionnels près de {{ville}}',
'{{salutation}}

Je me permets de vous écrire au sujet de {{entreprise}}. CarAlly met en relation les garages et carrosseries avec des professionnels qui ont des véhicules à faire entretenir ou réparer (artisans, transporteurs, sociétés de services).

Vous recevez les demandes de votre secteur, vous envoyez votre devis, et vous restez libre d''accepter ou non.

L''inscription se fait ici : {{lien_inscription}}

Je peux aussi vous appeler pour vous présenter le fonctionnement en quelques minutes, si vous préférez.

Bien cordialement,
{{expediteur}}', null),
('repairer', 'Réparateurs · J7 · Relance', 'Re : CarAlly pour {{entreprise}}',
'{{salutation}}

Je reviens vers vous au sujet de CarAlly, la plateforme qui transmet aux réparateurs les demandes de professionnels ayant des véhicules.

Si le sujet vous intéresse, l''inscription prend quelques minutes : {{lien_inscription}}
Et si ce n''est pas le bon moment, une simple réponse « non merci » suffit.

Bien cordialement,
{{expediteur}}', null),
('repairer', 'Réparateurs · J15 · Dernier message', 'Dernier message au sujet de CarAlly',
'{{salutation}}

Je ne veux pas encombrer votre boîte : c''est mon dernier message. Si vous souhaitez recevoir des demandes de réparation de professionnels autour de {{ville}}, vous pouvez vous inscrire à tout moment : {{lien_inscription}}

Bonne continuation,
{{expediteur}}', null),
('fleet', 'Professionnels · J0 · Présentation', 'Entretien et réparation de vos véhicules près de {{ville}}',
'{{salutation}}

Je me permets de vous écrire au sujet des véhicules de {{entreprise}}. CarAlly permet aux professionnels de déposer une demande d''entretien ou de réparation et de recevoir les devis de garages de leur secteur.

Vous comparez, vous choisissez, et vous gardez l''historique de vos véhicules au même endroit.

Pour essayer : {{lien_inscription}}

Bien cordialement,
{{expediteur}}', null),
('fleet', 'Professionnels · J7 · Relance', 'Re : vos véhicules et CarAlly',
'{{salutation}}

Je reviens vers vous au sujet de CarAlly : une demande en ligne, et les garages de votre secteur vous envoient leur devis.

Si cela peut vous être utile : {{lien_inscription}}
Sinon, une simple réponse « non merci » suffit.

Bien cordialement,
{{expediteur}}', null),
('fleet', 'Professionnels · J15 · Dernier message', 'Dernier message au sujet de CarAlly',
'{{salutation}}

C''est mon dernier message à ce sujet. Si vous avez un jour besoin de devis pour l''entretien ou la réparation d''un véhicule de {{entreprise}}, CarAlly reste disponible : {{lien_inscription}}

Bonne continuation,
{{expediteur}}', null);
