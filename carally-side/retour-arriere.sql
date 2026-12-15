-- Retour arrière de growth_export.sql (SQL Editor du projet CarAlly de production).
-- Supprime uniquement ce que growth_export.sql a ajouté ; aucune autre donnée n'est touchée.
drop view if exists growth.growth_export;
drop schema if exists growth;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'growth_reader') then
    execute 'drop owned by growth_reader';
    execute 'drop role growth_reader';
  end if;
end $$;
