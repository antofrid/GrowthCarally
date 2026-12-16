-- CarAlly Growth — S05 bis : campagnes en ENVOI MANUEL ASSISTÉ (choix d'Antonio du 16/12/2026).
-- Rien ne part tout seul : l'utilisateur ouvre le message prérempli dans sa messagerie ou WhatsApp, l'envoie
-- lui-même, puis touche « J'ai envoyé » ; l'envoi est enregistré, inscrit dans l'historique de la fiche,
-- et les relances J7/J15 reviennent dans « À valider ». L'envoi automatique reste impossible (contrainte).

-- Portable français → chiffres au format international sans « + » (336… / 337…), sinon null.
create or replace function public.fr_mobile(p text) returns text
language sql immutable set search_path = public as $$
  select case
    when d ~ '^0[67][0-9]{8}$' then '33' || substr(d, 2)
    when d ~ '^33[67][0-9]{8}$' then d
    when d ~ '^0033[67][0-9]{8}$' then substr(d, 3)
  end
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') as d) x;
$$;

alter table public.campaigns add column manual boolean not null default false;
alter table public.campaigns drop constraint campaigns_simulation_only;
alter table public.campaigns add constraint campaigns_no_auto_send check (simulation or manual);   -- aucun envoi automatique
alter table public.campaigns add constraint campaigns_one_mode check (not (simulation and manual));

-- Le mode d'une campagne ne change jamais après sa création (sinon un lien de désinscription réel resterait sans effet).
create or replace function public.campaigns_freeze_mode() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.simulation is distinct from old.simulation or new.manual is distinct from old.manual then
    raise exception 'Le mode d''une campagne (simulation ou envoi manuel) ne peut pas être changé';
  end if;
  return new;
end $$;
create trigger campaigns_freeze_mode before update on public.campaigns for each row execute function public.campaigns_freeze_mode();

alter table public.campaign_recipients alter column email drop not null;
alter table public.campaign_recipients drop constraint campaign_recipients_email_check;
alter table public.campaign_recipients add constraint campaign_recipients_email_check
  check (email is null or (email = lower(email) and email ~ '^[^\s@]+@[^\s@]+\.[a-z]{2,}$'));
alter table public.campaign_recipients add column phone text check (phone ~ '^33[67][0-9]{8}$');
alter table public.campaign_recipients add constraint campaign_recipients_reachable check (email is not null or phone is not null);

alter table public.email_messages add column channel text not null default 'email' check (channel in ('email','whatsapp'));
alter table public.email_messages drop constraint email_messages_mode_check;
alter table public.email_messages add constraint email_messages_mode_check check (mode in ('simulation','manuel','reel'));

-- ---------------------------------------------------------------------------
-- Ajout : e-mail (contact sans opposition, sinon établissement) et/ou portable (WhatsApp). Il en faut au moins un.
-- ---------------------------------------------------------------------------
create or replace function public.campaign_add_recipients(p_campaign uuid, p_company_ids uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_camp public.campaigns; c public.companies; v_email text; v_phone text; v_contact uuid; v_block text;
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
    v_email := null; v_contact := null; v_phone := null;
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
    select public.fr_mobile(k.phone) into v_phone from public.contacts k
     where k.company_id = v_id and not k.opposition and public.fr_mobile(k.phone) is not null order by k.created_at limit 1;
    if v_phone is null then
      select public.fr_mobile(e.phone) into v_phone from public.establishments e
       where e.company_id = v_id and public.fr_mobile(e.phone) is not null order by e.is_head_office desc, e.created_at limit 1;
    end if;
    v_block := public.campaign_block_reason(v_id, coalesce(v_email, ''));
    if v_block = 'Fiche archivée' then
      sk := jsonb_set(sk, '{archive}', to_jsonb(coalesce((sk->>'archive')::int, 0) + 1)); continue;
    elsif v_block like 'Statut%' then
      sk := jsonb_set(sk, '{statut}', to_jsonb(coalesce((sk->>'statut')::int, 0) + 1)); continue;
    elsif v_block like 'Exclusion%' then
      sk := jsonb_set(sk, '{exclusion}', to_jsonb(coalesce((sk->>'exclusion')::int, 0) + 1)); continue;
    end if;
    if v_email is null and v_phone is null then
      sk := jsonb_set(sk, '{sans_email}', to_jsonb(coalesce((sk->>'sans_email')::int, 0) + 1)); continue;
    end if;
    insert into public.campaign_recipients(campaign_id, company_id, contact_id, email, phone, opposition)
    values (p_campaign, v_id, v_contact, v_email, v_phone, c.opposition_prospection);
    n_added := n_added + 1;
  end loop;
  return jsonb_build_object('added', n_added, 'skipped', sk);
end $$;

-- ---------------------------------------------------------------------------
-- Validation : simulation, ou envoi manuel (e-mail ou WhatsApp) fait par l'utilisateur lui-même.
-- ---------------------------------------------------------------------------
drop function public.campaign_record_send(uuid, text, text);
create or replace function public.campaign_record_send(p_recipient uuid, p_subject text, p_body text, p_channel text default 'email')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.campaign_recipients; v_camp public.campaigns; v_block text; v_cap int; v_sent int;
  v_mode text; v_steps jsonb; v_next jsonb; v_cur jsonb; v_msg uuid;
begin
  if not public.is_app_user() then raise exception 'Accès refusé'; end if;
  select * into r from public.campaign_recipients where id = p_recipient for update;
  if not found then raise exception 'Destinataire introuvable'; end if;
  select * into v_camp from public.campaigns where id = r.campaign_id;

  if v_camp.status <> 'active' then return jsonb_build_object('ok', false, 'reason', 'Campagne non active (' || v_camp.status || ')'); end if;
  if r.state <> 'actif' then return jsonb_build_object('ok', false, 'reason', 'Destinataire hors séquence'); end if;
  if r.next_due_at is null or r.next_due_at > now() then return jsonb_build_object('ok', false, 'reason', 'Étape pas encore due'); end if;

  if v_camp.simulation then v_mode := 'simulation';
  elsif v_camp.manual then v_mode := 'manuel';
  else raise exception 'Envoi automatique non disponible'; end if;
  if p_channel is null or p_channel not in ('email','whatsapp') then raise exception 'Canal invalide'; end if;
  if p_channel = 'email' and r.email is null then return jsonb_build_object('ok', false, 'reason', 'Pas d''adresse e-mail pour ce destinataire'); end if;
  if p_channel = 'whatsapp' and r.phone is null then return jsonb_build_object('ok', false, 'reason', 'Pas de portable pour ce destinataire'); end if;

  v_block := public.campaign_block_reason(r.company_id, coalesce(r.email, ''));
  if v_block is not null then
    update public.campaign_recipients set state = 'arrete', stop_reason = v_block, next_due_at = null where id = r.id;
    return jsonb_build_object('ok', false, 'reason', v_block);
  end if;

  select coalesce(v_camp.daily_cap, (select (value)::text::int from public.settings where key = 'email_daily_cap'), 20) into v_cap;
  select count(*) into v_sent from public.email_messages
   where mode = v_mode and sent_at >= (date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris');
  if v_sent >= v_cap then return jsonb_build_object('ok', false, 'reason', 'Plafond du jour atteint (' || v_cap || ')'); end if;

  v_steps := v_camp.steps;
  v_cur := v_steps -> r.next_step;
  if v_cur is null then return jsonb_build_object('ok', false, 'reason', 'Aucune étape à envoyer'); end if;
  if char_length(coalesce(trim(p_subject), '')) = 0 or char_length(p_subject) > 200 then raise exception 'Objet invalide'; end if;
  if char_length(coalesce(p_body, '')) = 0 or char_length(p_body) > 20000 then raise exception 'Message invalide'; end if;
  if position(r.unsubscribe_token::text in p_body) = 0 then raise exception 'Lien de désinscription absent du message'; end if;

  insert into public.email_messages(campaign_id, recipient_id, company_id, step, to_email, subject, body, mode, status, channel)
  values (r.campaign_id, r.id, r.company_id, r.next_step,
          case when p_channel = 'whatsapp' then '+' || r.phone else r.email end,
          trim(p_subject), p_body, v_mode, case when v_mode = 'simulation' then 'simule' else 'envoye' end, p_channel)
  returning id into v_msg;

  -- Envoi manuel réel : inscrit dans l'historique de la fiche.
  if v_mode = 'manuel' then
    insert into public.interactions(company_id, contact_id, kind, content)
    values (r.company_id, r.contact_id, case when p_channel = 'whatsapp' then 'sms_manuel' else 'email_envoye' end,
            left('Campagne « ' || v_camp.name || ' », étape ' || (r.next_step + 1) || '/' || jsonb_array_length(v_steps)
                 || case when p_channel = 'whatsapp' then ' (WhatsApp)' else ' (e-mail)' end || ' : ' || trim(p_subject), 4000));
  end if;

  v_next := v_steps -> (r.next_step + 1);
  update public.campaign_recipients set
    last_sent_at = now(), next_step = r.next_step + 1,
    next_due_at = case when v_next is null then null
                       else now() + make_interval(days => greatest(0, (v_next->>'day')::int - (v_cur->>'day')::int)) end,
    state = case when v_next is null then 'termine' else 'actif' end
   where id = r.id;
  return jsonb_build_object('ok', true, 'message_id', v_msg);
end $$;

-- ---------------------------------------------------------------------------
-- Désinscription : adresse exclue ; destinataire joint par WhatsApp seulement → entreprise exclue (SIREN),
-- ou à défaut ses séquences arrêtées.
-- ---------------------------------------------------------------------------
create or replace function public.unsubscribe(p_token uuid)
returns text language plpgsql security definer set search_path = public as $$
declare r public.campaign_recipients; v_sim boolean; v_siren text;
begin
  select * into r from public.campaign_recipients where unsubscribe_token = p_token;
  if not found then return 'invalide'; end if;
  select simulation into v_sim from public.campaigns where id = r.campaign_id;
  if v_sim then return 'simulation'; end if;
  if r.email is not null then
    if exists (select 1 from public.suppression_list where kind = 'email' and value = r.email) then return 'deja'; end if;
    insert into public.suppression_list(kind, value, reason, note, created_by)
    values ('email', r.email, 'desinscription', 'Lien de désinscription', null);
  else
    select siren into v_siren from public.companies where id = r.company_id;
    if v_siren is not null then
      if exists (select 1 from public.suppression_list where kind = 'siren' and value = v_siren) then return 'deja'; end if;
      insert into public.suppression_list(kind, value, reason, note, created_by)
      values ('siren', v_siren, 'desinscription', 'Lien de désinscription (WhatsApp)', null);
    else
      if not exists (select 1 from public.campaign_recipients where company_id = r.company_id and state = 'actif') then return 'deja'; end if;
      update public.campaign_recipients set state = 'arrete', stop_reason = 'Désinscription', next_due_at = null
       where company_id = r.company_id and state = 'actif';
    end if;
  end if;
  insert into public.interactions(company_id, kind, author_id, created_by, content)
  values (r.company_id, 'objection', null, null, 'Désinscription (lien du message) : ' || coalesce(r.email, 'WhatsApp'));
  return 'ok';
end $$;

revoke all on function public.campaign_record_send(uuid, text, text, text) from public, anon;
grant execute on function public.campaign_record_send(uuid, text, text, text) to authenticated;
revoke all on function public.unsubscribe(uuid) from public;
grant execute on function public.unsubscribe(uuid) to anon, authenticated;
revoke all on function public.campaigns_freeze_mode() from public, anon, authenticated;
