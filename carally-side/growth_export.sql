-- =============================================================================
-- CarAlly → CarAlly Growth : export en LECTURE SEULE (S04 Growth)
-- À exécuter UNE fois par Antonio dans le SQL Editor du projet CarAlly de production
-- (hworkqhsgmmmtaqmidlc). Rejouable sans risque. Retour arrière : retour-arriere.sql.
--
-- Ce script ne modifie AUCUNE table ni donnée existante de CarAlly. Il ajoute :
--   * un schéma « growth », NON exposé par l'API (ni visiteur ni utilisateur connecté) ;
--   * une vue growth.growth_export : une ligne par entreprise, sans aucune donnée
--     personnelle (pas de nom, d'e-mail, de téléphone, d'adresse ni de contenu) ;
--   * un rôle « growth_reader » : SELECT sur cette vue uniquement, transactions en
--     lecture seule forcées, 2 connexions au plus, requêtes coupées après 10 s.
-- Le mot de passe est généré ici et affiché UNE fois dans le résultat : le copier
-- dans le secret GitHub CARALLY_DB_URL du dépôt GrowthCarally, nulle part ailleurs.
-- =============================================================================

create schema if not exists growth;
revoke all on schema growth from public, anon, authenticated;

create or replace view growth.growth_export with (security_barrier = true) as
with req as (
  select organization_id, count(*)::int as n, min(created_at) as first_at, max(created_at) as last_at
  from public.service_requests group by organization_id
), quo as (
  select organization_id, count(*)::int as n, min(sent_at) as first_at, max(greatest(sent_at, updated_at)) as last_at
  from public.quotes group by organization_id
), boo as (
  select org_id, count(*)::int as n, min(confirmed_at) as first_at, max(confirmed_at) as last_at
  from (
    select repairer_organization_id as org_id, confirmed_at from public.bookings where status = 'confirmed'
    union all
    select requester_organization_id, confirmed_at from public.bookings where status = 'confirmed'
  ) b group by org_id
), cap as (
  select organization_id,
         bool_or(capability = 'request') as can_request,
         bool_or(capability = 'repair')  as can_repair,
         max(created_at) as last_at
  from public.organization_capabilities group by organization_id
)
select o.id                              as carally_id,
       o.siret,
       o.department,
       o.created_at                      as signed_up_at,
       o.verification_status::text       as verification_status,
       o.verified_at,
       (o.suspended_at is not null)      as suspended,
       coalesce(cap.can_request, false)  as can_request,
       coalesce(cap.can_repair, false)   as can_repair,
       coalesce(req.n, 0)                as requests_count,
       req.first_at                      as first_request_at,
       coalesce(quo.n, 0)                as quotes_count,
       quo.first_at                      as first_quote_at,
       coalesce(boo.n, 0)                as bookings_count,
       boo.first_at                      as first_booking_at,
       greatest(req.last_at, quo.last_at, boo.last_at) as last_activity_at,
       greatest(o.updated_at, cap.last_at, req.last_at, quo.last_at, boo.last_at) as changed_at
from public.organizations o
left join cap on cap.organization_id = o.id
left join req on req.organization_id = o.id
left join quo on quo.organization_id = o.id
left join boo on boo.org_id = o.id;

comment on view growth.growth_export is
  'Export en lecture seule pour CarAlly Growth : SIRET, dates et compteurs, aucune donnée personnelle.';
revoke all on growth.growth_export from public, anon, authenticated;

-- Rôle dédié (créé sans connexion, puis activé avec un mot de passe aléatoire)
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'growth_reader') then
    create role growth_reader nologin noinherit;
  end if;
end $$;
grant usage on schema growth to growth_reader;
grant select on growth.growth_export to growth_reader;
alter role growth_reader set default_transaction_read_only = on;
alter role growth_reader set statement_timeout = '10s';
alter role growth_reader set idle_in_transaction_session_timeout = '30s';
alter role growth_reader connection limit 2;

create temporary table if not exists growth_pw (pw text);
truncate growth_pw;
do $$
declare v text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  execute format('alter role growth_reader with login password %L', v);
  insert into growth_pw values (v);
end $$;

-- Résultat à copier (dernière instruction, affichée par le SQL Editor). Remplacer HOTE par
-- le serveur indiqué dans Connect → « Session pooler » (ex. aws-0-eu-west-3.pooler.supabase.com).
-- La table temporaire disparaît à la fin de la session.
select 'postgresql://growth_reader.hworkqhsgmmmtaqmidlc:' || pw || '@HOTE:5432/postgres' as carally_db_url
from growth_pw;
