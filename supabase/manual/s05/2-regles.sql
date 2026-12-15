-- ---------------------------------------------------------------------------
-- Règles communes
-- ---------------------------------------------------------------------------
create or replace function public.campaign_block_reason(p_company uuid, p_email text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when c.archived_at is not null then 'Fiche archivée'
    when s.stops_campaigns then 'Statut : ' || s.label
    when x.id is not null then 'Exclusion (' || case x.kind when 'email' then 'adresse' else x.kind end || ') : ' || x.reason
  end
  from public.companies c
  left join public.commercial_statuses s on s.id = c.status_id
  left join lateral (
    select * from public.suppression_list l
     where (l.kind = 'email' and l.value = p_email)
        or (l.kind = 'domaine' and l.value = split_part(p_email, '@', 2))
        or (l.kind = 'siren' and c.siren is not null and l.value = c.siren)
     limit 1) x on true
  where c.id = p_company;
$$;
revoke all on function public.campaign_block_reason(uuid, text) from public, anon;

-- Statut qui arrête les campagnes (manuel, action groupée ou synchro CarAlly) → arrêt des séquences en cours.
create or replace function public.campaign_stop_on_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_label text;
begin
  select label into v_label from public.commercial_statuses where id = new.status_id and stops_campaigns;
  if v_label is not null then
    update public.campaign_recipients set state = 'arrete', stop_reason = 'Statut : ' || v_label, next_due_at = null
     where company_id = new.id and state = 'actif';
  end if;
  if new.archived_at is not null and old.archived_at is null then
    update public.campaign_recipients set state = 'arrete', stop_reason = 'Fiche archivée', next_due_at = null
     where company_id = new.id and state = 'actif';
  end if;
  return new;
end $$;
create trigger companies_stop_campaigns after update of status_id, archived_at on public.companies
  for each row execute function public.campaign_stop_on_status();

-- Nouvelle exclusion → arrêt des séquences concernées.
create or replace function public.campaign_stop_on_suppression() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.campaign_recipients r set state = 'arrete', next_due_at = null,
         stop_reason = 'Exclusion (' || case new.kind when 'email' then 'adresse' else new.kind end || ') : ' || new.reason
   where r.state = 'actif' and (
         (new.kind = 'email' and r.email = new.value)
      or (new.kind = 'domaine' and split_part(r.email, '@', 2) = new.value)
      or (new.kind = 'siren' and exists (select 1 from public.companies c where c.id = r.company_id and c.siren = new.value)));
  return new;
end $$;
create trigger suppression_stop_campaigns after insert on public.suppression_list
  for each row execute function public.campaign_stop_on_suppression();

