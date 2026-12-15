-- S04 : synchro CarAlly (miroir, rapprochement SIRET/SIREN, effets uniques, décisions humaines, droits).
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-0000000005b2','membre5@example.test'), ('00000000-0000-0000-0000-0000000005c3','intrus5@example.test');
insert into public.app_users(user_id,email,display_name,role) values ('00000000-0000-0000-0000-0000000005b2','membre5@example.test','Membre5','member');

-- Fiches fictives (SIREN 000…) : A (SIRET connu), B (même SIREN, autre établissement), C (sans lien), D (Ne plus contacter).
insert into public.companies(id, segment, siren, legal_name, status_id) values
 ('55555555-0000-0000-0000-00000000000a','repairer','000555001','GARAGE A',(select id from public.commercial_statuses where segment='repairer' and label='À contacter')),
 ('55555555-0000-0000-0000-00000000000b','fleet','000555002','TRANSPORT B',(select id from public.commercial_statuses where segment='fleet' and label='Contacté')),
 ('55555555-0000-0000-0000-00000000000c','repairer','000555003','CARROSSERIE C',null),
 ('55555555-0000-0000-0000-00000000000d','repairer','000555004','GARAGE D',(select id from public.commercial_statuses where segment='repairer' and label='Ne plus contacter'));
insert into public.establishments(company_id, siret) values
 ('55555555-0000-0000-0000-00000000000a','00055500100011'),
 ('55555555-0000-0000-0000-00000000000b','00055500200011'),
 ('55555555-0000-0000-0000-00000000000d','00055500400011');

create function pg_temp.st(c uuid) returns text language sql as $$
  select s.label from public.companies co left join public.commercial_statuses s on s.id = co.status_id where co.id = c $$;

-- 1. Premier lot (service_role) : A par SIRET → Inscrit ; B par SIREN (autre SIRET) → à vérifier ; inconnu → sans fiche ; D jamais modifié.
set role service_role;
do $$ declare r jsonb; begin
  r := public.apply_carally_sync('[
    {"carally_id":"cccccccc-0000-0000-0000-000000000001","siret":"00055500100011","can_repair":true,"signed_up_at":"2026-12-10T10:00:00Z","changed_at":"2026-12-10T10:00:00Z"},
    {"carally_id":"cccccccc-0000-0000-0000-000000000002","siret":"00055500299999","can_request":true,"signed_up_at":"2026-12-11T10:00:00Z","requests_count":2,"first_request_at":"2026-12-12T10:00:00Z","changed_at":"2026-12-12T10:00:00Z"},
    {"carally_id":"cccccccc-0000-0000-0000-000000000003","siret":"00099999900011","can_repair":true,"signed_up_at":"2026-12-11T10:00:00Z","changed_at":"2026-12-11T10:00:00Z"},
    {"carally_id":"cccccccc-0000-0000-0000-000000000004","siret":"00055500400011","can_repair":true,"quotes_count":3,"signed_up_at":"2026-12-11T10:00:00Z","changed_at":"2026-12-11T10:00:00Z"},
    {"carally_id":"cccccccc-0000-0000-0000-000000000005","siret":"pas-un-siret","signed_up_at":"2026-12-11T10:00:00Z","changed_at":"2026-12-11T10:00:00Z"}]');
  if (r->>'lignes')::int <> 4 or (r->>'rapproches_siret')::int <> 2 or (r->>'a_verifier')::int <> 1 or (r->>'inscriptions')::int <> 2 then
    raise exception 'lot 1 inattendu: %', r; end if;
end $$;
reset role;
do $$ begin
  if pg_temp.st('55555555-0000-0000-0000-00000000000a') <> 'Inscrit sur CarAlly' then raise exception 'A non inscrit'; end if;
  if pg_temp.st('55555555-0000-0000-0000-00000000000b') <> 'Contacté' then raise exception 'B modifié sans validation'; end if;
  if pg_temp.st('55555555-0000-0000-0000-00000000000d') <> 'Ne plus contacter' then raise exception 'D modifié'; end if;
  if (select match_status from public.carally_accounts where carally_id='cccccccc-0000-0000-0000-000000000002') <> 'a_verifier' then raise exception 'B pas à vérifier'; end if;
  if (select match_status from public.carally_accounts where carally_id='cccccccc-0000-0000-0000-000000000003') <> 'sans_fiche' then raise exception 'inconnu rapproché'; end if;
  if (select count(*) from public.interactions where company_id='55555555-0000-0000-0000-00000000000a' and kind='inscription_detectee') <> 1 then raise exception 'historique A'; end if;
  if (select count(*) from public.status_history h join public.commercial_statuses s on s.id=h.new_status_id where h.company_id='55555555-0000-0000-0000-00000000000a' and s.label='Inscrit sur CarAlly') <> 1 then raise exception 'status_history A'; end if;
end $$;

-- 2. Correction manuelle de A, puis lot 2 identique + devis : activation une seule fois, pas de 2e inscription.
update public.companies set status_id=(select id from public.commercial_statuses where segment='repairer' and label='Contacté') where id='55555555-0000-0000-0000-00000000000a';
set role service_role;
select public.apply_carally_sync('[{"carally_id":"cccccccc-0000-0000-0000-000000000001","siret":"00055500100011","can_repair":true,"signed_up_at":"2026-12-10T10:00:00Z","changed_at":"2026-12-10T10:00:00Z"}]');
reset role;
do $$ begin
  if pg_temp.st('55555555-0000-0000-0000-00000000000a') <> 'Contacté' then raise exception 'correction manuelle écrasée'; end if;
end $$;
set role service_role;
select public.apply_carally_sync('[{"carally_id":"cccccccc-0000-0000-0000-000000000001","siret":"00055500100011","can_repair":true,"quotes_count":1,"first_quote_at":"2026-12-13T10:00:00Z","signed_up_at":"2026-12-10T10:00:00Z","changed_at":"2026-12-13T10:00:00Z"}]');
select public.apply_carally_sync('[{"carally_id":"cccccccc-0000-0000-0000-000000000001","siret":"00055500100011","can_repair":true,"quotes_count":2,"first_quote_at":"2026-12-13T10:00:00Z","signed_up_at":"2026-12-10T10:00:00Z","changed_at":"2026-12-14T10:00:00Z"}]');
reset role;
do $$ begin
  if pg_temp.st('55555555-0000-0000-0000-00000000000a') <> 'Actif sur CarAlly' then raise exception 'A non actif'; end if;
  if (select count(*) from public.interactions where company_id='55555555-0000-0000-0000-00000000000a' and kind='inscription_detectee') <> 1 then raise exception '2e inscription'; end if;
  if (select count(*) from public.interactions where company_id='55555555-0000-0000-0000-00000000000a' and kind='activation_detectee') <> 1 then raise exception 'activation x2'; end if;
end $$;

-- 3. Droits : un membre lit mais ne peut pas écrire le miroir ni appeler la synchro ; un intrus ne voit rien.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000005c3';
do $$ begin
  if (select count(*) from public.carally_accounts) <> 0 then raise exception 'intrus voit le miroir'; end if;
  begin perform public.decide_carally_match('cccccccc-0000-0000-0000-000000000002', '55555555-0000-0000-0000-00000000000b', true);
        raise exception 'intrus a décidé'; exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000005b2';
do $$ begin
  if (select count(*) from public.carally_accounts) <> 4 then raise exception 'membre ne voit pas le miroir'; end if;
  begin perform public.apply_carally_sync('[]'); raise exception 'membre a lancé la synchro';
  exception when insufficient_privilege then null; end;
  begin update public.carally_accounts set siret='00000000000000'; raise exception 'membre a écrit';
  exception when insufficient_privilege then null; end;
end $$;

-- 4. Le membre valide B (SIREN) → fleet « Client actif » (2 demandes) ; lie l'inconnu à C (manuel) ; un nouveau lot ne défait rien.
do $$ begin
  perform public.decide_carally_match('cccccccc-0000-0000-0000-000000000002', '55555555-0000-0000-0000-00000000000b', true);
  perform public.decide_carally_match('cccccccc-0000-0000-0000-000000000003', '55555555-0000-0000-0000-00000000000c', true);
end $$;
reset role;
do $$ begin
  if pg_temp.st('55555555-0000-0000-0000-00000000000b') <> 'Client actif' then raise exception 'B non actif: %', pg_temp.st('55555555-0000-0000-0000-00000000000b'); end if;
  if pg_temp.st('55555555-0000-0000-0000-00000000000c') <> 'Inscrit sur CarAlly' then raise exception 'C non inscrit'; end if;
  if (select match_method from public.carally_accounts where carally_id='cccccccc-0000-0000-0000-000000000003') <> 'manuel' then raise exception 'méthode manuel'; end if;
end $$;
set role service_role;
select public.apply_carally_sync('[{"carally_id":"cccccccc-0000-0000-0000-000000000003","siret":"00099999900011","can_repair":true,"signed_up_at":"2026-12-11T10:00:00Z","changed_at":"2026-12-15T10:00:00Z"}]');
reset role;
do $$ begin
  if (select company_id from public.carally_accounts where carally_id='cccccccc-0000-0000-0000-000000000003') <> '55555555-0000-0000-0000-00000000000c' then
    raise exception 'lien manuel défait par la synchro'; end if;
end $$;

-- 5. Rejet : la synchro ne repropose plus ce rapprochement.
set role authenticated;
select public.decide_carally_match('cccccccc-0000-0000-0000-000000000004', null, false);
reset role;
set role service_role;
select public.apply_carally_sync('[{"carally_id":"cccccccc-0000-0000-0000-000000000004","siret":"00055500400011","can_repair":true,"quotes_count":3,"signed_up_at":"2026-12-11T10:00:00Z","changed_at":"2026-12-15T10:00:00Z"}]');
reset role;
do $$ begin
  if (select match_status from public.carally_accounts where carally_id='cccccccc-0000-0000-0000-000000000004') <> 'rejete' then raise exception 'rejet défait'; end if;
end $$;
select ' S04 synchro CarAlly : 5 groupes OK';
