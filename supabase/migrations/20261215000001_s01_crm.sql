-- CarAlly Growth — S01 : fondations CRM
-- Projet Supabase dédié (organisation Free séparée). Aucun lien avec la base CarAlly.
-- RLS activée sur toutes les tables : seuls les membres actifs de app_users accèdent aux données.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Utilitaires
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Utilisateurs autorisés (2 personnes). Les comptes sont créés à la main dans
-- Supabase Auth (inscriptions publiques désactivées), puis ajoutés ici.
-- ---------------------------------------------------------------------------
create table public.app_users (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  email       text not null unique,
  display_name text not null,
  role        text not null default 'member' check (role in ('admin','member')),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create or replace function public.is_app_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.app_users where user_id = auth.uid() and active);
$$;

create or replace function public.is_app_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.app_users where user_id = auth.uid() and active and role = 'admin');
$$;

revoke all on function public.is_app_user() from public, anon;
revoke all on function public.is_app_admin() from public, anon;
grant execute on function public.is_app_user() to authenticated;
grant execute on function public.is_app_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- Référentiels administrables
-- ---------------------------------------------------------------------------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  segment     text not null check (segment in ('repairer','fleet')),
  label       text not null,
  parent_id   uuid references public.categories(id) on delete set null,
  active      boolean not null default true,
  merged_into_id uuid references public.categories(id) on delete set null,
  rules       jsonb not null default '{}'::jsonb,   -- NAF, codes métier, mots-clés (S02)
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid default auth.uid(),
  unique (segment, label)
);

create table public.commercial_statuses (
  id          uuid primary key default gen_random_uuid(),
  segment     text not null check (segment in ('repairer','fleet')),
  label       text not null,
  sort_order  int not null default 0,
  is_final    boolean not null default false,
  stops_campaigns boolean not null default false,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid default auth.uid(),
  unique (segment, label)
);

create table public.settings (
  key         text primary key,
  value       jsonb not null,
  description text,
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid()
);

-- ---------------------------------------------------------------------------
-- Cœur CRM
-- ---------------------------------------------------------------------------
create table public.companies (
  id                uuid primary key default gen_random_uuid(),
  segment           text not null check (segment in ('repairer','fleet')),
  siren             text unique check (siren ~ '^[0-9]{9}$'),
  legal_name        text not null,
  display_name      text,
  legal_form        text,
  naf               text,
  headcount_range   text,
  company_category  text,
  founded_on        date,
  admin_state       text check (admin_state in ('A','C')),
  establishments_count int,
  is_network        boolean,
  opposition_prospection boolean not null default false, -- badge uniquement (V-03)
  status_id         uuid references public.commercial_statuses(id) on delete set null,
  priority          smallint check (priority between 1 and 3),
  owner_id          uuid references public.app_users(user_id) on delete set null,
  score             int,
  score_detail      jsonb,
  is_demo           boolean not null default false,  -- données fictives de test
  archived_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid default auth.uid()
);
create index companies_segment_idx on public.companies(segment) where archived_at is null;
create index companies_status_idx on public.companies(status_id);

create table public.establishments (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  siret         text unique check (siret ~ '^[0-9]{14}$'),
  trade_name    text,
  sign_name     text,
  address       text,
  postal_code   text,
  city_insee    text,
  city          text,
  department    text,
  region        text,
  lat           double precision,
  lon           double precision,
  admin_state   text check (admin_state in ('A','F')),
  diffusible    boolean not null default true,
  is_head_office boolean not null default false,
  phone         text,
  email         text,
  website       text,
  opening_hours text,
  brands        jsonb,
  services      jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid default auth.uid()
);
create index establishments_company_idx on public.establishments(company_id);
create index establishments_city_idx on public.establishments(postal_code, city);

create table public.establishment_categories (
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  category_id   uuid not null references public.categories(id) on delete cascade,
  confidence    text not null check (confidence in ('verifie','declare','deduit')),
  source        text not null,
  created_at    timestamptz not null default now(),
  primary key (establishment_id, category_id)
);

create table public.contacts (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  establishment_id uuid references public.establishments(id) on delete set null,
  full_name     text,
  role_title    text,
  email         text,
  phone         text,
  legal_basis   text not null default 'interet_legitime_b2b',
  opposition    boolean not null default false,
  source        text not null default 'manuel',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid default auth.uid()
);
create index contacts_company_idx on public.contacts(company_id);

create table public.fleet_info (
  company_id    uuid primary key references public.companies(id) on delete cascade,
  vehicles_count int,
  vehicle_types text,
  repair_frequency text,
  needs         text,
  maintenance_org text,
  current_providers text,
  fleet_manager text,
  interest      text,
  fleet_probability text check (fleet_probability in ('faible','moyenne','forte')), -- toujours « estimé »
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid default auth.uid()
);

-- Provenance par champ : source, date, niveau, verrou manuel (règles 6 et 7).
create table public.field_provenance (
  id            uuid primary key default gen_random_uuid(),
  entity_type   text not null check (entity_type in ('company','establishment','contact','fleet_info')),
  entity_id     uuid not null,
  field         text not null,
  value         text,
  source        text not null check (source in ('sirene','osm','site','import','manuel','carally','demo')),
  source_url    text,
  level         text not null check (level in ('verifie','declare','estime','deduit','inconnu')),
  collected_at  timestamptz not null default now(),
  verified_at   timestamptz,
  manual_lock   boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  unique (entity_type, entity_id, field)
);

-- Une collecte automatique (source ≠ manuel) ne peut pas écraser un champ verrouillé.
create or replace function public.protect_manual_lock() returns trigger
language plpgsql as $$
begin
  if old.manual_lock and new.source <> 'manuel' then
    raise exception 'Champ % verrouillé par une correction manuelle', old.field
      using errcode = 'P0001';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Historique commercial
-- ---------------------------------------------------------------------------
create table public.interactions (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  contact_id    uuid references public.contacts(id) on delete set null,
  kind          text not null check (kind in ('email_envoye','email_recu','appel','rencontre','rdv',
                  'sms_manuel','document','invitation','note','objection','relance_prevue',
                  'inscription_detectee','activation_detectee')),
  occurred_at   timestamptz not null default now(),
  author_id     uuid default auth.uid(),
  content       text check (char_length(content) <= 4000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid default auth.uid()
);
create index interactions_company_idx on public.interactions(company_id, occurred_at desc);

create table public.status_history (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  old_status_id uuid references public.commercial_statuses(id) on delete set null,
  new_status_id uuid references public.commercial_statuses(id) on delete set null,
  author_id     uuid default auth.uid(),
  changed_at    timestamptz not null default now()
);
create index status_history_company_idx on public.status_history(company_id, changed_at desc);

create or replace function public.log_status_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.status_id is not null then
      insert into public.status_history(company_id, old_status_id, new_status_id)
      values (new.id, null, new.status_id);
    end if;
  elsif new.status_id is distinct from old.status_id then
    insert into public.status_history(company_id, old_status_id, new_status_id)
    values (new.id, old.status_id, new.status_id);
  end if;
  return new;
end $$;

create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  kind          text not null default 'relance',
  title         text not null,
  due_on        date,
  assigned_to   uuid references public.app_users(user_id) on delete set null,
  done_at       timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid default auth.uid()
);
create index tasks_open_idx on public.tasks(due_on) where done_at is null;

create table public.tags (
  id            uuid primary key default gen_random_uuid(),
  label         text not null unique,
  color         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid default auth.uid()
);

create table public.company_tags (
  company_id    uuid not null references public.companies(id) on delete cascade,
  tag_id        uuid not null references public.tags(id) on delete cascade,
  primary key (company_id, tag_id)
);

create table public.saved_views (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  segment       text check (segment in ('repairer','fleet')),
  filters       jsonb not null default '{}'::jsonb,
  owner_id      uuid default auth.uid(),
  shared        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Sécurité et conformité
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id            bigint generated always as identity primary key,
  actor_id      uuid default auth.uid(),
  action        text not null,
  entity_type   text,
  entity_id     uuid,
  details       jsonb,
  created_at    timestamptz not null default now()
);

create table public.expenses (
  id            uuid primary key default gen_random_uuid(),
  spent_on      date not null,
  service       text not null,
  amount_eur    numeric(10,2) not null,
  approved_by   uuid references public.app_users(user_id),
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Déclencheurs
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['app_users','categories','commercial_statuses','companies','establishments',
    'contacts','fleet_info','field_provenance','interactions','tasks','tags','saved_views','settings']
  loop
    execute format('create trigger %I_updated_at before update on public.%I
                    for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

create trigger companies_status_history after insert or update of status_id on public.companies
  for each row execute function public.log_status_change();

create trigger field_provenance_lock before update on public.field_provenance
  for each row execute function public.protect_manual_lock();

-- ---------------------------------------------------------------------------
-- RLS : tout est fermé par défaut, ouvert aux seuls membres actifs.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['categories','commercial_statuses','companies','establishments',
    'establishment_categories','contacts','fleet_info','field_provenance','interactions',
    'status_history','tasks','tags','company_tags','saved_views','settings','audit_log','expenses','app_users']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;

  -- Tables de travail : lecture et écriture pour les membres.
  foreach t in array array['categories','commercial_statuses','companies','establishments',
    'establishment_categories','contacts','fleet_info','field_provenance','interactions',
    'tasks','tags','company_tags','saved_views']
  loop
    execute format('create policy members_all on public.%I for all to authenticated
                    using (public.is_app_user()) with check (public.is_app_user())', t);
  end loop;
end $$;

-- Historique des statuts : lecture seule (alimenté par déclencheur).
create policy members_read on public.status_history for select to authenticated using (public.is_app_user());

-- Journal d'audit : lecture et ajout, jamais de modification ni de suppression.
create policy members_read on public.audit_log for select to authenticated using (public.is_app_user());
create policy members_insert on public.audit_log for insert to authenticated
  with check (public.is_app_user() and actor_id = auth.uid());

-- Paramètres et dépenses : lecture membres, écriture administrateur.
create policy members_read on public.settings for select to authenticated using (public.is_app_user());
create policy admin_write on public.settings for all to authenticated
  using (public.is_app_admin()) with check (public.is_app_admin());
create policy members_read on public.expenses for select to authenticated using (public.is_app_user());
create policy admin_write on public.expenses for all to authenticated
  using (public.is_app_admin()) with check (public.is_app_admin());

-- Utilisateurs : chacun voit la liste ; seul l'admin la modifie.
create policy members_read on public.app_users for select to authenticated using (public.is_app_user());
create policy admin_write on public.app_users for all to authenticated
  using (public.is_app_admin()) with check (public.is_app_admin());

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke update, delete on public.audit_log, public.status_history from authenticated;
revoke insert on public.status_history from authenticated;

-- ---------------------------------------------------------------------------
-- Valeurs initiales des référentiels (modifiables dans Paramètres)
-- ---------------------------------------------------------------------------
insert into public.settings(key, value, description) values
  ('budget_monthly_eur', '0', 'Budget mensuel autorisé (0 € par défaut)'),
  ('email_daily_cap', '20', 'Plafond d''e-mails par jour'),
  ('automation_level', '1', 'Niveau d''automatisation (1 = validation individuelle)'),
  ('email_simulation_mode', 'true', 'Mode simulation : aucun e-mail réel'),
  ('carally_sync_frequency', '"hourly_daytime"', 'Fréquence de synchronisation CarAlly (S04)'),
  ('pilot_department', '"78"', 'Département pilote (collecte limitée)');

insert into public.categories(segment, label, sort_order) values
  ('repairer','Garage mécanique généraliste',1),
  ('repairer','Carrosserie',2),
  ('repairer','Pneumatiques',3),
  ('repairer','Vitrage',4),
  ('repairer','Centre auto / réseau',5),
  ('repairer','Dépannage / remorquage',6),
  ('repairer','Poids lourds / utilitaires',7),
  ('fleet','Transport et logistique',1),
  ('fleet','BTP',2),
  ('fleet','Services à domicile',3),
  ('fleet','Taxis / VTC',4),
  ('fleet','Location de véhicules',5),
  ('fleet','Collectivités et associations',6),
  ('fleet','Autres entreprises avec véhicules',7);

insert into public.commercial_statuses(segment, label, sort_order, is_final, stops_campaigns) values
  ('repairer','À qualifier',1,false,false),
  ('repairer','À contacter',2,false,false),
  ('repairer','Contacté',3,false,false),
  ('repairer','Intéressé',4,false,false),
  ('repairer','Inscrit sur CarAlly',5,false,true),
  ('repairer','Actif sur CarAlly',6,true,true),
  ('repairer','Pas intéressé',7,true,true),
  ('repairer','Ne plus contacter',8,true,true),
  ('fleet','À qualifier',1,false,false),
  ('fleet','À contacter',2,false,false),
  ('fleet','Contacté',3,false,false),
  ('fleet','Intéressé',4,false,false),
  ('fleet','Inscrit sur CarAlly',5,false,true),
  ('fleet','Client actif',6,true,true),
  ('fleet','Pas intéressé',7,true,true),
  ('fleet','Ne plus contacter',8,true,true);
