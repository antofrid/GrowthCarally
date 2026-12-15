-- Copie MINIMALE et fictive des tables CarAlly utilisées par carally-side/growth_export.sql
-- (colonnes lues uniquement, d'après les migrations CarAlly). Sert seulement aux tests locaux.
-- (rôles anon/authenticated déjà créés par stub_supabase.sql, rôles globaux au serveur)
create type public.organization_verification_status as enum ('pending','verified','rejected');
create type public.organization_capability as enum ('request','repair');
create type public.booking_status as enum ('awaiting_payment','confirmed','lapsed');
create table public.organizations (id uuid primary key, siret text not null unique, legal_name text not null,
  department text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  verification_status public.organization_verification_status not null default 'pending', verified_at timestamptz,
  suspended_at timestamptz);
create table public.organization_capabilities (organization_id uuid references public.organizations, capability public.organization_capability,
  created_at timestamptz not null default now());
create table public.service_requests (id uuid primary key default gen_random_uuid(), organization_id uuid references public.organizations,
  description text, created_at timestamptz not null default now());
create table public.quotes (id uuid primary key default gen_random_uuid(), organization_id uuid references public.organizations,
  sent_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.bookings (id uuid primary key default gen_random_uuid(), repairer_organization_id uuid, requester_organization_id uuid,
  status public.booking_status not null, confirmed_at timestamptz);
grant select on public.organizations to authenticated;
insert into public.organizations(id, siret, legal_name, department, created_at, updated_at) values
 ('aaaaaaaa-0000-0000-0000-000000000001','00012345600011','GARAGE FICTIF','78','2026-12-01','2026-12-01'),
 ('aaaaaaaa-0000-0000-0000-000000000002','00098765400022','TRANSPORT FICTIF','78','2026-12-02','2026-12-02');
insert into public.organization_capabilities values
 ('aaaaaaaa-0000-0000-0000-000000000001','repair','2026-12-01'),('aaaaaaaa-0000-0000-0000-000000000002','request','2026-12-02');
insert into public.service_requests(organization_id, description, created_at) values ('aaaaaaaa-0000-0000-0000-000000000002','texte privé','2026-12-05');
insert into public.quotes(organization_id, sent_at, updated_at) values ('aaaaaaaa-0000-0000-0000-000000000001','2026-12-06','2026-12-06');
