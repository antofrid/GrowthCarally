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

