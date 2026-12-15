-- Tests RLS et déclencheurs (exécutés par scripts/test-sql.sh). Toute erreur fait échouer le script.
\set ON_ERROR_STOP on
insert into auth.users values
  ('00000000-0000-0000-0000-0000000000a1','admin@example.test'),
  ('00000000-0000-0000-0000-0000000000b2','membre@example.test'),
  ('00000000-0000-0000-0000-0000000000c3','intrus@example.test');
insert into public.app_users(user_id,email,display_name,role) values
  ('00000000-0000-0000-0000-0000000000a1','admin@example.test','Admin','admin'),
  ('00000000-0000-0000-0000-0000000000b2','membre@example.test','Membre','member');

-- 1. Un membre crée un prospect, change le statut → historique.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
insert into public.companies(id, segment, legal_name, status_id, is_demo)
  select '11111111-1111-1111-1111-111111111111','repairer','GARAGE FICTIF', id, true
  from public.commercial_statuses where segment='repairer' and sort_order=1;
update public.companies set status_id = (select id from public.commercial_statuses where segment='repairer' and sort_order=2)
  where id='11111111-1111-1111-1111-111111111111';
do $$ begin
  if (select count(*) from public.status_history) <> 2 then raise exception 'historique attendu: 2'; end if;
  if (select count(*) from public.status_history where author_id='00000000-0000-0000-0000-0000000000b2') <> 2 then
    raise exception 'auteur historique incorrect'; end if;
end $$;

-- 2. Le membre ne peut pas modifier les paramètres (admin uniquement).
do $$ begin
  update public.settings set value='5' where key='budget_monthly_eur';
  if (select value from public.settings where key='budget_monthly_eur') <> '0'::jsonb then
    raise exception 'un membre a modifié un paramètre'; end if;
end $$;

-- 3. Le membre ne peut pas écrire l'historique des statuts à la main.
do $$ begin
  begin
    insert into public.status_history(company_id) values ('11111111-1111-1111-1111-111111111111');
    raise exception 'insertion manuelle historique acceptée';
  exception when insufficient_privilege then null; end;
end $$;

-- 4. Verrou manuel : une collecte ne peut pas écraser une correction.
insert into public.field_provenance(entity_type,entity_id,field,value,source,level,manual_lock)
  values ('company','11111111-1111-1111-1111-111111111111','legal_name','GARAGE CORRIGE','manuel','verifie',true);
do $$ begin
  begin
    update public.field_provenance set value='AUTRE', source='sirene' where field='legal_name';
    raise exception 'verrou ignoré';
  exception when raise_exception then
    if sqlerrm like 'verrou ignoré' then raise; end if;
  end;
end $$;
update public.field_provenance set value='GARAGE RECORRIGE' where field='legal_name' and source='manuel';

-- 5. L'admin peut modifier les paramètres.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
update public.settings set value='25' where key='email_daily_cap';
do $$ begin
  if (select value from public.settings where key='email_daily_cap') <> '25'::jsonb then
    raise exception 'admin ne peut pas modifier un paramètre'; end if;
end $$;

-- 6. Un compte authentifié non autorisé ne voit rien et n'écrit rien.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
do $$ begin
  if (select count(*) from public.companies) <> 0 then raise exception 'intrus voit des prospects'; end if;
  if (select count(*) from public.settings) <> 0 then raise exception 'intrus voit les paramètres'; end if;
  if (select count(*) from public.app_users) <> 0 then raise exception 'intrus voit les utilisateurs'; end if;
  begin
    insert into public.companies(segment, legal_name) values ('fleet','INTRUS');
    raise exception 'intrus a pu écrire';
  exception when insufficient_privilege then null; end;
end $$;

-- 7. Anonyme : aucun accès.
reset role;
set role anon;
do $$ begin
  begin
    perform 1 from public.companies;
    raise exception 'anon a lu companies';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'OK : 7 groupes de tests RLS/déclencheurs réussis' as resultat;
