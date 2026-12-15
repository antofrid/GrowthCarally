-- Tests S02 : aperçu, import, verrou manuel → proposition, droits. Exécuté après rls_test.sql.
\set ON_ERROR_STOP on
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';

-- Données 100 % fictives (SIREN commençant par 000).
insert into public.collection_jobs(id, kind, state) values ('22222222-0000-0000-0000-000000000001','collecte','terminee');
insert into public.collection_results(id, job_id, match_key, segment, display_name, city, sources, payload) values
 ('33333333-0000-0000-0000-000000000001','22222222-0000-0000-0000-000000000001','siret:00012345600011','repairer','CARROSSERIE FICTIVE','Versailles','{sirene,osm}',
  '{"company":{"fields":{"siren":{"v":"000123456","src":"sirene","lvl":"verifie"},"legal_name":{"v":"CARROSSERIE FICTIVE","src":"sirene","lvl":"verifie"},
    "naf":{"v":"45.20A","src":"sirene","lvl":"verifie"},"opposition_prospection":{"v":"true","src":"sirene","lvl":"verifie"},"founded_on":{"v":"2010-05-01","src":"sirene","lvl":"verifie"}}},
    "establishment":{"osm_ref":"node/1","fields":{"siret":{"v":"00012345600011","src":"sirene","lvl":"verifie"},"city":{"v":"Versailles","src":"sirene","lvl":"verifie"},
    "lat":{"v":"48.80","src":"sirene","lvl":"verifie"},"phone":{"v":"+33 1 00 00 00 00","src":"osm","lvl":"declare","url":"https://www.openstreetmap.org/node/1"},"email":{"v":null,"src":"osm","lvl":"inconnu"}}},
    "categories":[{"label":"Carrosserie","confidence":"deduit","source":"regle:nom"}]}'),
 ('33333333-0000-0000-0000-000000000002','22222222-0000-0000-0000-000000000001','osm:node/2','repairer','GARAGE OSM FICTIF','Poissy','{osm}',
  '{"company":{"fields":{"legal_name":{"v":"GARAGE OSM FICTIF","src":"osm","lvl":"declare"}}},
    "establishment":{"osm_ref":"node/2","fields":{"city":{"v":"Poissy","src":"osm","lvl":"declare"}}}}'),
 ('33333333-0000-0000-0000-000000000003','22222222-0000-0000-0000-000000000001','siret:00099999900011','repairer','CHAMP PIRATE','Poissy','{sirene}',
  '{"company":{"fields":{"siren":{"v":"000999999","src":"sirene","lvl":"verifie"},"legal_name":{"v":"X","src":"sirene","lvl":"verifie"},"is_demo":{"v":"true","src":"sirene","lvl":"verifie"}}}}');

-- 1. Import : 2 créées, 1 en erreur (champ non autorisé), provenance et catégorie posées.
do $$ declare r jsonb; begin
  r := public.import_collection_results(array['33333333-0000-0000-0000-000000000001','33333333-0000-0000-0000-000000000002','33333333-0000-0000-0000-000000000003']::uuid[]);
  if (r->>'importes')::int <> 2 or (r->>'erreurs')::int <> 1 then raise exception 'import inattendu: %', r; end if;
  if not (select opposition_prospection from public.companies where siren='000123456') then raise exception 'opposition non importée'; end if;
  if (select status_id from public.companies where siren='000123456') is null then raise exception 'statut initial absent'; end if;
  if (select phone from public.establishments where siret='00012345600011') <> '+33 1 00 00 00 00' then raise exception 'téléphone absent'; end if;
  if (select level from public.field_provenance p join public.establishments e on e.id=p.entity_id where e.siret='00012345600011' and p.field='phone') <> 'declare' then
    raise exception 'provenance téléphone incorrecte'; end if;
  if (select count(*) from public.establishment_categories ec join public.establishments e on e.id=ec.establishment_id where e.siret='00012345600011') <> 1 then
    raise exception 'catégorie absente'; end if;
  if exists (select 1 from public.companies where siren='000999999') then raise exception 'champ non autorisé accepté'; end if;
  if (select status from public.collection_results where id='33333333-0000-0000-0000-000000000003') <> 'erreur' then raise exception 'statut erreur attendu'; end if;
end $$;

-- 2. Correction manuelle du téléphone, puis nouvelle collecte : proposition, valeur conservée ; null n'efface rien.
update public.establishments set phone='+33 1 11 11 11 11' where siret='00012345600011';
update public.field_provenance set value='+33 1 11 11 11 11', source='manuel', level='verifie', manual_lock=true
  where field='phone' and entity_id=(select id from public.establishments where siret='00012345600011');
insert into public.collection_jobs(id, kind, state) values ('22222222-0000-0000-0000-000000000002','collecte','terminee');
insert into public.collection_results(id, job_id, match_key, segment, display_name, sources, action, payload) values
 ('33333333-0000-0000-0000-000000000004','22222222-0000-0000-0000-000000000002','siret:00012345600011','repairer','CARROSSERIE FICTIVE','{osm}','mise_a_jour',
  '{"company":{"fields":{"siren":{"v":"000123456","src":"sirene","lvl":"verifie"},"naf":{"v":null,"src":"sirene","lvl":"inconnu"}}},
    "establishment":{"fields":{"siret":{"v":"00012345600011","src":"sirene","lvl":"verifie"},"phone":{"v":"+33 1 22 22 22 22","src":"osm","lvl":"declare"}}}}');
do $$ declare r jsonb; begin
  r := public.import_collection_results(array['33333333-0000-0000-0000-000000000004']::uuid[]);
  if (r->>'propositions')::int <> 1 or (r->>'nouvelles')::int <> 0 then raise exception 'proposition attendue: %', r; end if;
  if (select phone from public.establishments where siret='00012345600011') <> '+33 1 11 11 11 11' then raise exception 'verrou manuel écrasé'; end if;
  if (select naf from public.companies where siren='000123456') <> '45.20A' then raise exception 'null a effacé une valeur'; end if;
  if (select count(*) from public.companies where siren='000123456') <> 1 then raise exception 'doublon créé'; end if;
end $$;

-- 3. Accepter la proposition : valeur remplacée, verrou levé, provenance = source collectée.
do $$ begin
  perform public.decide_field_proposal((select id from public.field_proposals where status='a_valider'), true);
  if (select phone from public.establishments where siret='00012345600011') <> '+33 1 22 22 22 22' then raise exception 'proposition non appliquée'; end if;
  if (select manual_lock or source <> 'osm' from public.field_provenance where field='phone'
      and entity_id=(select id from public.establishments where siret='00012345600011')) then raise exception 'provenance après acceptation'; end if;
end $$;

-- 4. Rapprochement : une fiche OSM seule reçoit ensuite son SIREN/SIRET (pas de doublon).
insert into public.collection_results(id, job_id, match_key, segment, display_name, sources, payload) values
 ('33333333-0000-0000-0000-000000000005','22222222-0000-0000-0000-000000000002','siret:00077777700011','repairer','GARAGE OSM FICTIF','{sirene,osm}',
  '{"company":{"fields":{"siren":{"v":"000777777","src":"sirene","lvl":"verifie"}}},
    "establishment":{"osm_ref":"node/2","fields":{"siret":{"v":"00077777700011","src":"sirene","lvl":"verifie"}}}}');
do $$ declare r jsonb; begin
  r := public.import_collection_results(array['33333333-0000-0000-0000-000000000005']::uuid[]);
  if (r->>'nouvelles')::int <> 0 then raise exception 'doublon OSM/SIRENE: %', r; end if;
  if (select siret from public.establishments where osm_ref='node/2') <> '00077777700011' then raise exception 'SIRET non rattaché'; end if;
  if (select siren from public.companies c join public.establishments e on e.company_id=c.id where e.osm_ref='node/2') <> '000777777' then raise exception 'SIREN non rattaché'; end if;
end $$;

-- 4b. Import CSV sans identifiant : même nom + code postal → même fiche, pas de doublon.
insert into public.collection_jobs(id, kind, state) values ('22222222-0000-0000-0000-000000000003','import_csv','terminee');
insert into public.collection_results(id, job_id, match_key, segment, display_name, sources, payload) values
 ('33333333-0000-0000-0000-000000000006','22222222-0000-0000-0000-000000000003','import:a','fleet','Livraisons Fictives','{import}',
  '{"company":{"fields":{"legal_name":{"v":"Livraisons Fictives","src":"import","lvl":"declare"}}},"establishment":{"fields":{"postal_code":{"v":"78000","src":"import","lvl":"declare"}}}}'),
 ('33333333-0000-0000-0000-000000000007','22222222-0000-0000-0000-000000000003','import:b','fleet','LIVRAISONS FICTIVES','{import}',
  '{"company":{"fields":{"legal_name":{"v":"LIVRAISONS FICTIVES","src":"import","lvl":"declare"}}},"establishment":{"fields":{"postal_code":{"v":"78000","src":"import","lvl":"declare"},"email":{"v":"contact@exemple.test","src":"import","lvl":"declare"}}}}');
do $$ declare r jsonb; begin
  r := public.import_collection_results(array['33333333-0000-0000-0000-000000000006']::uuid[]);
  r := public.import_collection_results(array['33333333-0000-0000-0000-000000000007']::uuid[]);
  if (r->>'nouvelles')::int <> 0 then raise exception 'doublon import CSV: %', r; end if;
  if (select count(*) from public.companies where lower(legal_name)='livraisons fictives') <> 1 then raise exception 'doublon CSV'; end if;
end $$;

-- 5. Intrus : ne voit ni aperçu ni propositions, l'import ne touche rien.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
do $$ declare r jsonb; begin
  if (select count(*) from public.collection_results) <> 0 then raise exception 'intrus voit l''aperçu'; end if;
  r := public.import_collection_results(array['33333333-0000-0000-0000-000000000003']::uuid[]);
  if (r->>'importes')::int <> 0 or (r->>'erreurs')::int <> 0 then raise exception 'intrus a importé'; end if;
end $$;

-- 6. Membre : ne peut pas écrire les quotas ni lancer la purge.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
do $$ begin
  begin insert into public.api_usage values ('sirene', current_date, 1); raise exception 'membre écrit api_usage';
  exception when insufficient_privilege then null; end;
  begin perform public.purge_collection(); raise exception 'membre lance la purge';
  exception when insufficient_privilege then null; end;
end $$;

-- 7. Anonyme : aucun accès.
reset role;
set role anon;
do $$ begin
  begin perform 1 from public.collection_results; raise exception 'anon lit l''aperçu';
  exception when insufficient_privilege then null; end;
  begin perform public.import_collection_results(array[]::uuid[]); raise exception 'anon importe';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'OK : 7 groupes de tests collecte/import réussis' as resultat;
