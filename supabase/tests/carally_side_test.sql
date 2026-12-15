-- Tests du script côté CarAlly : contenu de la vue, droits du rôle growth_reader.
\set ON_ERROR_STOP on
do $$ begin
  if (select count(*) from growth.growth_export) <> 2 then raise exception 'vue : 2 lignes attendues'; end if;
  if (select quotes_count from growth.growth_export where siret='00012345600011') <> 1 then raise exception 'devis non comptés'; end if;
  if (select changed_at from growth.growth_export where siret='00098765400022') <> '2026-12-05'::timestamptz then raise exception 'curseur faux'; end if;
  if exists (select 1 from information_schema.columns where table_schema='growth' and column_name in ('legal_name','description','email','phone')) then
    raise exception 'colonne identifiante exposée'; end if;
  if not (select rolcanlogin from pg_roles where rolname='growth_reader') then raise exception 'connexion non activée'; end if;
end $$;
set role growth_reader;
select count(*) from growth.growth_export;
do $$ begin
  begin perform 1 from public.organizations; raise exception 'FUITE organizations';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.service_requests; raise exception 'FUITE demandes';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role authenticated;
do $$ begin
  begin perform 1 from growth.growth_export; raise exception 'FUITE vue vers authenticated';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'carally_side OK';
