-- S03 bis : règles de score (settings), vues enregistrées, actions groupées. Sans migration : schéma S01.
\set ON_ERROR_STOP on
insert into auth.users values
  ('00000000-0000-0000-0000-0000000004a1','admin4@example.test'),
  ('00000000-0000-0000-0000-0000000004b2','membre4@example.test');
insert into public.app_users(user_id,email,display_name,role) values
  ('00000000-0000-0000-0000-0000000004a1','admin4@example.test','Admin4','admin'),
  ('00000000-0000-0000-0000-0000000004b2','membre4@example.test','Membre4','member');
set role authenticated;

-- 1. L'administrateur crée la clé scoring_rules par upsert (clé absente du S01).
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000004a1';
insert into public.settings(key, value) values ('scoring_rules', '{"repairer":[]}')
  on conflict (key) do update set value = excluded.value;
insert into public.settings(key, value) values ('scoring_rules', '{"repairer":[{"id":"phone","points":25}]}')
  on conflict (key) do update set value = excluded.value;
do $$ begin
  if (select value->'repairer'->0->>'points' from public.settings where key='scoring_rules') <> '25' then
    raise exception 'upsert scoring_rules admin'; end if;
end $$;

-- 2. Un membre ne peut ni créer ni modifier les règles.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000004b2';
do $$ begin
  begin
    insert into public.settings(key, value) values ('scoring_rules', '{}') on conflict (key) do update set value = excluded.value;
    raise exception 'membre a modifié scoring_rules';
  exception when insufficient_privilege then null; end;
end $$;

-- 3. Vues enregistrées : le membre crée une vue visible de l'admin, et la supprime.
insert into public.saved_views(name, segment, filters) values ('Garages à appeler', 'repairer', '{"contact":"phone","minScore":40}');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000004a1';
do $$ begin
  if (select count(*) from public.saved_views where name='Garages à appeler') <> 1 then raise exception 'vue non partagée'; end if;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000004b2';
delete from public.saved_views where name='Garages à appeler';

-- 4. Action groupée : un UPDATE … WHERE id IN (…) écrit une ligne d'historique par fiche.
insert into public.companies(id, segment, legal_name, is_demo) values
  ('44444444-0000-0000-0000-000000000001','repairer','G1',true),
  ('44444444-0000-0000-0000-000000000002','repairer','G2',true);
update public.companies set status_id = (select id from public.commercial_statuses where segment='repairer' and label='À contacter'),
  owner_id = '00000000-0000-0000-0000-0000000004b2'
  where id in ('44444444-0000-0000-0000-000000000001','44444444-0000-0000-0000-000000000002');
do $$ begin
  if (select count(*) from public.status_history where company_id::text like '44444444%') <> 2 then raise exception 'historique groupé'; end if;
end $$;
insert into public.audit_log(action, details) values ('companies.bulk_update', '{"count":2}');
reset role;
select 'S03 bis : 4 groupes OK';
