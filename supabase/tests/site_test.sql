-- Tests S03 : import d'un enrichissement « sites web » (aucune migration : réutilise l'aperçu et l'import S02).
-- Exécuté après collecte_test.sql. Données 100 % fictives.
\set ON_ERROR_STOP on
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';

insert into public.collection_jobs(id, kind, state, params) values ('22222222-0000-0000-0000-000000000009','collecte','terminee','{"sources":["site"]}');
insert into public.collection_results(id, job_id, match_key, segment, display_name, sources, action, payload) values
 -- établissement connu par SIRET : provenance du SIRET recopiée, e-mail et site nouveaux
 ('33333333-0000-0000-0000-000000000091','22222222-0000-0000-0000-000000000009','siret:00012345600011','repairer','CARROSSERIE FICTIVE','{site}','mise_a_jour',
  '{"company":{"fields":{}},"establishment":{"fields":{"siret":{"v":"00012345600011","src":"sirene","lvl":"verifie","at":"2026-12-15T00:00:00Z"},
    "email":{"v":"contact@fictive.example","src":"site","lvl":"declare","url":"https://fictive.example/contact"},
    "website":{"v":"https://fictive.example/","src":"site","lvl":"declare","url":"https://fictive.example/mentions-legales"}}},
    "categories":[],"site":{"url":"https://fictive.example/","methode":"siren","pages":[]}}'),
 -- fiche OSM seule (sans SIRET) : retrouvée par osm_ref
 ('33333333-0000-0000-0000-000000000092','22222222-0000-0000-0000-000000000009','osm:node/2','repairer','GARAGE OSM FICTIF','{site}','mise_a_jour',
  '{"company":{"fields":{}},"establishment":{"osm_ref":"node/2","fields":{"phone":{"v":"+33 1 33 33 33 33","src":"site","lvl":"deduit","url":"https://osm-fictif.example/"}}},
    "categories":[],"site":{"url":"https://osm-fictif.example/","methode":"nom+cp","pages":[]}}');

do $$ declare r jsonb; n_before int; begin
  select count(*) into n_before from public.companies;
  r := public.import_collection_results(array['33333333-0000-0000-0000-000000000091','33333333-0000-0000-0000-000000000092']::uuid[]);
  if (r->>'importes')::int <> 2 or (r->>'nouvelles')::int <> 0 or (r->>'erreurs')::int <> 0 then raise exception 'import site inattendu: %', r; end if;
  if (select count(*) from public.companies) <> n_before then raise exception 'fiche créée par un enrichissement'; end if;
  if (select email from public.establishments where siret='00012345600011') <> 'contact@fictive.example' then raise exception 'e-mail du site absent'; end if;
  if (select source||'/'||level from public.field_provenance p join public.establishments e on e.id=p.entity_id
      where e.siret='00012345600011' and p.field='email') <> 'site/declare' then raise exception 'provenance e-mail incorrecte'; end if;
  if (select source from public.field_provenance p join public.establishments e on e.id=p.entity_id
      where e.siret='00012345600011' and p.field='siret') <> 'sirene' then raise exception 'provenance SIRET modifiée'; end if;
  if (select phone from public.establishments where siret='00012345600011') <> '+33 1 22 22 22 22' then raise exception 'téléphone existant touché'; end if;
  if (select phone from public.establishments where osm_ref='node/2') <> '+33 1 33 33 33 33' then raise exception 'téléphone OSM seul absent'; end if;
  if (select level from public.field_provenance p join public.establishments e on e.id=p.entity_id
      where e.osm_ref='node/2' and p.field='phone') <> 'deduit' then raise exception 'niveau déduit attendu'; end if;
end $$;
reset role;
select 'OK : enrichissement sites web importé (SIRET, OSM seul, provenance)' as resultat;
