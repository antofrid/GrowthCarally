-- ---------------------------------------------------------------------------
-- Ajout de destinataires : adresse = contact sans opposition (le plus ancien), sinon siège, sinon autre établissement.
-- Écartés : déjà présents, autre segment, archivés, statut qui arrête, exclusion, sans e-mail.
-- L'opposition SIRENE n'écarte pas (V-03) : elle est recopiée pour le badge.
-- ---------------------------------------------------------------------------
create or replace function public.campaign_add_recipients(p_campaign uuid, p_company_ids uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_camp public.campaigns; c public.companies; v_email text; v_contact uuid; v_block text;
  n_added int := 0; sk jsonb := '{}'::jsonb; v_id uuid;
begin
  if not public.is_app_user() then raise exception 'Accès refusé'; end if;
  if coalesce(array_length(p_company_ids, 1), 0) > 500 then raise exception '500 fiches au plus par ajout'; end if;
  select * into v_camp from public.campaigns where id = p_campaign;
  if not found then raise exception 'Campagne introuvable'; end if;
  if v_camp.status = 'terminee' then raise exception 'Campagne terminée'; end if;

  foreach v_id in array p_company_ids loop
    select * into c from public.companies where id = v_id;
    if not found then continue; end if;
    if exists (select 1 from public.campaign_recipients where campaign_id = p_campaign and company_id = v_id) then
      sk := jsonb_set(sk, '{deja}', to_jsonb(coalesce((sk->>'deja')::int, 0) + 1)); continue;
    end if;
    if c.segment <> v_camp.segment then
      sk := jsonb_set(sk, '{autre_segment}', to_jsonb(coalesce((sk->>'autre_segment')::int, 0) + 1)); continue;
    end if;
    v_email := null; v_contact := null;
    select lower(trim(k.email)), k.id into v_email, v_contact from public.contacts k
     where k.company_id = v_id and not k.opposition and k.email is not null
       and lower(trim(k.email)) ~ '^[^\s@]+@[^\s@]+\.[a-z]{2,}$'
     order by k.created_at limit 1;
    if v_email is null then
      v_contact := null;
      select lower(trim(e.email)) into v_email from public.establishments e
       where e.company_id = v_id and e.email is not null and lower(trim(e.email)) ~ '^[^\s@]+@[^\s@]+\.[a-z]{2,}$'
       order by e.is_head_office desc, e.created_at limit 1;
    end if;
    v_block := public.campaign_block_reason(v_id, coalesce(v_email, ''));
    if v_block = 'Fiche archivée' then
      sk := jsonb_set(sk, '{archive}', to_jsonb(coalesce((sk->>'archive')::int, 0) + 1)); continue;
    elsif v_block like 'Statut%' then
      sk := jsonb_set(sk, '{statut}', to_jsonb(coalesce((sk->>'statut')::int, 0) + 1)); continue;
    elsif v_block like 'Exclusion%' then
      sk := jsonb_set(sk, '{exclusion}', to_jsonb(coalesce((sk->>'exclusion')::int, 0) + 1)); continue;
    end if;
    if v_email is null then
      sk := jsonb_set(sk, '{sans_email}', to_jsonb(coalesce((sk->>'sans_email')::int, 0) + 1)); continue;
    end if;
    insert into public.campaign_recipients(campaign_id, company_id, contact_id, email, opposition)
    values (p_campaign, v_id, v_contact, v_email, c.opposition_prospection);
    n_added := n_added + 1;
  end loop;
  return jsonb_build_object('added', n_added, 'skipped', sk);
end $$;

