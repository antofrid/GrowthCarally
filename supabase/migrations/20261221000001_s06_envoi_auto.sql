-- CarAlly Growth — S06 : ENVOI AUTOMATIQUE par Brevo, PRÉPARÉ MAIS ÉTEINT.
-- Rien ne part tant que les trois verrous ne sont pas ouverts par Antonio :
--   1. paramètre `auto_send.enabled` = true (Paramètres, admin seulement) ;
--   2. secret GitHub `BREVO_API_KEY` présent (sans lui, le script d'envoi ne fait rien) ;
--   3. campagne « Envoi automatique » active, avec des messages validés un par un (niveau 1).
-- Flux : « Valider » met le message en file (a_envoyer) → le script GitHub Actions (service_role) le réserve
-- (en_cours), l'envoie par l'API Brevo, puis le marque envoye / erreur. Les rebonds, désinscriptions et
-- signalements Brevo alimentent la liste d'exclusion (ce qui arrête les séquences).

-- ---------------------------------------------------------------------------
-- Campagne automatique : ni simulation ni manuel. Création réservée à un admin.
-- ---------------------------------------------------------------------------
alter table public.campaigns drop constraint campaigns_no_auto_send;

create or replace function public.campaigns_auto_admin_only() returns trigger
language plpgsql set search_path = public as $$
begin
  if not new.simulation and not new.manual and not public.is_app_admin() and current_user <> 'postgres' then
    raise exception 'Seul un administrateur peut créer une campagne d''envoi automatique' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger campaigns_auto_admin_only before insert on public.campaigns for each row execute function public.campaigns_auto_admin_only();
revoke all on function public.campaigns_auto_admin_only() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Messages : file d'envoi.
-- ---------------------------------------------------------------------------
alter table public.email_messages drop constraint email_messages_status_check;
alter table public.email_messages add constraint email_messages_status_check
  check (status in ('simule','a_envoyer','en_cours','envoye','erreur','annule'));
alter table public.email_messages
  add column queued_at   timestamptz,
  add column claimed_at  timestamptz,
  add column attempts    int not null default 0,
  add column last_error  text check (char_length(last_error) <= 500),
  add column delivery_event text check (char_length(delivery_event) <= 40),
  add column delivery_at timestamptz;
create index email_messages_queue_idx on public.email_messages(status, queued_at) where status in ('a_envoyer','en_cours');
create index email_messages_external_idx on public.email_messages(external_message_id) where external_message_id is not null;

-- Interrupteur et réglages de l'envoi automatique (admin seulement, politique admin_write existante).
insert into public.settings(key, value, description) values
  ('auto_send', jsonb_build_object(
     'enabled', false,          -- verrou principal : rien ne part tant qu'il est faux
     'daily_limit', 100,        -- e-mails réels envoyés par jour (Brevo gratuit : 300/jour par compte)
     'hourly_limit', 30,        -- étalement
     'allowed_to', '[]'::jsonb, -- liste non vide = seules ces adresses reçoivent (premier essai vers soi)
     'from_hour', 9, 'to_hour', 18, 'weekdays', jsonb_build_array(1,2,3,4,5)  -- heure de Paris, lundi = 1
   ), 'Envoi automatique par Brevo (S06) : éteint par défaut')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Validation : en campagne automatique, le message validé part dans la file.
-- (Reprend S05c ; seules les branches « reel » sont nouvelles.)
-- ---------------------------------------------------------------------------
create or replace function public.campaign_record_send(p_recipient uuid, p_subject text, p_body text, p_channel text default 'email')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.campaign_recipients; v_camp public.campaigns; v_block text; v_cap int; v_sent int;
  v_mode text; v_steps jsonb; v_next jsonb; v_cur jsonb; v_msg uuid; v_day timestamptz;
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
  else v_mode := 'reel'; end if;
  if p_channel is null or p_channel not in ('email','whatsapp') then raise exception 'Canal invalide'; end if;
  if v_mode = 'reel' and p_channel <> 'email' then return jsonb_build_object('ok', false, 'reason', 'L''envoi automatique se fait par e-mail seulement'); end if;
  if p_channel = 'email' and r.email is null then return jsonb_build_object('ok', false, 'reason', 'Pas d''adresse e-mail pour ce destinataire'); end if;
  if p_channel = 'whatsapp' and r.phone is null then return jsonb_build_object('ok', false, 'reason', 'Pas de portable pour ce destinataire'); end if;

  v_block := public.campaign_block_reason(r.company_id, coalesce(r.email, ''));
  if v_block is not null then
    update public.campaign_recipients set state = 'arrete', stop_reason = v_block, next_due_at = null where id = r.id;
    return jsonb_build_object('ok', false, 'reason', v_block);
  end if;

  v_day := date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris';
  select coalesce(v_camp.daily_cap, (select (value)::text::int from public.settings where key = 'email_daily_cap'), 20) into v_cap;
  if v_mode = 'reel' then
    select count(*) into v_sent from public.email_messages where mode = 'reel' and queued_at >= v_day;
  else
    select count(*) into v_sent from public.email_messages where mode = v_mode and sent_at >= v_day;
  end if;
  if v_sent >= v_cap then return jsonb_build_object('ok', false, 'reason', 'Plafond du jour atteint (' || v_cap || ')'); end if;

  v_steps := v_camp.steps;
  v_cur := v_steps -> r.next_step;
  if v_cur is null then return jsonb_build_object('ok', false, 'reason', 'Aucune étape à envoyer'); end if;
  if char_length(coalesce(trim(p_subject), '')) = 0 or char_length(p_subject) > 200 then raise exception 'Objet invalide'; end if;
  if char_length(coalesce(p_body, '')) = 0 or char_length(p_body) > 20000 then raise exception 'Message invalide'; end if;
  if v_mode in ('simulation','reel') and position(r.unsubscribe_token::text in p_body) = 0 then raise exception 'Lien de désinscription absent du message'; end if;

  insert into public.email_messages(campaign_id, recipient_id, company_id, step, to_email, subject, body, mode, status, channel, queued_at)
  values (r.campaign_id, r.id, r.company_id, r.next_step,
          case when p_channel = 'whatsapp' then '+' || r.phone else r.email end,
          trim(p_subject), p_body, v_mode,
          case v_mode when 'simulation' then 'simule' when 'reel' then 'a_envoyer' else 'envoye' end, p_channel,
          case when v_mode = 'reel' then now() end)
  returning id into v_msg;

  -- Envoi manuel : inscrit dans l'historique de la fiche (l'envoi automatique l'inscrit une fois parti).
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
  return jsonb_build_object('ok', true, 'message_id', v_msg, 'queued', v_mode = 'reel');
end $$;
revoke all on function public.campaign_record_send(uuid, text, text, text) from public, anon;
grant execute on function public.campaign_record_send(uuid, text, text, text) to authenticated;

-- Un membre peut retirer de la file un message pas encore parti.
create or replace function public.auto_send_cancel(p_message uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not public.is_app_user() then raise exception 'Accès refusé'; end if;
  update public.email_messages set status = 'annule', last_error = 'Annulé avant envoi'
   where id = p_message and status = 'a_envoyer';
  return found;
end $$;
revoke all on function public.auto_send_cancel(uuid) from public, anon;
grant execute on function public.auto_send_cancel(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Script d'envoi (service_role seulement).
-- ---------------------------------------------------------------------------
-- Réserve les messages à envoyer maintenant, en appliquant tous les verrous. Ne renvoie rien si éteint.
create or replace function public.auto_send_claim(p_max int default 10)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  cfg jsonb; v_local timestamp; v_day timestamptz; v_sent_day int; v_sent_hour int; v_room int;
  m record; v_block text; v_allowed jsonb; v_out jsonb := '[]'::jsonb; v_state text;
begin
  select value into cfg from public.settings where key = 'auto_send';
  if cfg is null or coalesce((cfg->>'enabled')::boolean, false) is not true then
    return jsonb_build_object('enabled', false, 'reason', 'Envoi automatique éteint (Paramètres)', 'messages', v_out);
  end if;

  -- Un message resté « en_cours » plus de 15 min (script interrompu) n'est jamais renvoyé d'office : à vérifier.
  update public.email_messages set status = 'erreur', last_error = 'Envoi interrompu : vérifier dans Brevo avant de renvoyer'
   where status = 'en_cours' and claimed_at < now() - interval '15 minutes';

  v_local := now() at time zone 'Europe/Paris';
  if not (coalesce(cfg->'weekdays', '[1,2,3,4,5]'::jsonb) @> to_jsonb(extract(isodow from v_local)::int))
     or extract(hour from v_local) < coalesce((cfg->>'from_hour')::int, 9)
     or extract(hour from v_local) >= coalesce((cfg->>'to_hour')::int, 18) then
    return jsonb_build_object('enabled', true, 'reason', 'Hors plage horaire', 'messages', v_out);
  end if;

  v_day := date_trunc('day', v_local) at time zone 'Europe/Paris';
  select count(*) filter (where sent_at >= v_day), count(*) filter (where sent_at >= now() - interval '1 hour')
    into v_sent_day, v_sent_hour
    from public.email_messages where mode = 'reel' and status in ('envoye','en_cours');
  v_room := least(greatest(p_max, 0), 50,
                  coalesce((cfg->>'daily_limit')::int, 100) - v_sent_day,
                  coalesce((cfg->>'hourly_limit')::int, 30) - v_sent_hour);
  if v_room <= 0 then return jsonb_build_object('enabled', true, 'reason', 'Plafond atteint', 'messages', v_out); end if;
  v_allowed := coalesce(cfg->'allowed_to', '[]'::jsonb);

  for m in
    select e.*, c.sender_name, c.status as camp_status, r.unsubscribe_token, r.state as rec_state
      from public.email_messages e
      join public.campaigns c on c.id = e.campaign_id
      join public.campaign_recipients r on r.id = e.recipient_id
     where e.status = 'a_envoyer' and e.mode = 'reel' and e.channel = 'email'
       and c.status = 'active'
       and (jsonb_array_length(v_allowed) = 0 or v_allowed ? e.to_email)
     order by e.queued_at
     limit v_room
     for update of e skip locked
  loop
    -- Destinataire arrêté (statut, exclusion, réponse) depuis la validation : on n'envoie pas.
    v_block := public.campaign_block_reason(m.company_id, m.to_email);
    if v_block is null and m.rec_state in ('arrete','repondu') then v_block := 'Destinataire ' || m.rec_state; end if;
    if v_block is not null then
      update public.email_messages set status = 'annule', last_error = left(v_block, 500) where id = m.id;
      continue;
    end if;
    update public.email_messages set status = 'en_cours', claimed_at = now(), attempts = attempts + 1 where id = m.id;
    v_out := v_out || jsonb_build_object('id', m.id, 'to', m.to_email, 'subject', m.subject, 'body', m.body,
                                          'sender_name', m.sender_name, 'unsubscribe_token', m.unsubscribe_token);
  end loop;
  return jsonb_build_object('enabled', true, 'messages', v_out);
end $$;

-- Résultat d'un envoi. Erreur définitive (adresse refusée) → exclusion ; erreur passagère → 3 essais.
create or replace function public.auto_send_done(p_message uuid, p_ok boolean, p_external_id text default null,
                                                 p_error text default null, p_permanent boolean default false,
                                                 p_release boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare m public.email_messages; v_camp public.campaigns; v_n int;
begin
  select * into m from public.email_messages where id = p_message and status = 'en_cours' for update;
  if not found then return; end if;
  if p_release then   -- réservé mais pas tenté (passage interrompu) : retour en file sans compter d'essai
    update public.email_messages set status = 'a_envoyer', attempts = greatest(attempts - 1, 0), claimed_at = null where id = m.id;
  elsif p_ok then
    update public.email_messages set status = 'envoye', sent_at = now(), external_message_id = left(p_external_id, 200), last_error = null
     where id = m.id;
    select * into v_camp from public.campaigns where id = m.campaign_id;
    select jsonb_array_length(v_camp.steps) into v_n;
    insert into public.interactions(company_id, contact_id, kind, content)
    select m.company_id, r.contact_id, 'email_envoye',
           left('Campagne « ' || v_camp.name || ' », étape ' || (m.step + 1) || '/' || v_n || ' (envoi automatique) : ' || m.subject, 4000)
      from public.campaign_recipients r where r.id = m.recipient_id;
  elsif p_permanent or m.attempts >= 3 then
    update public.email_messages set status = 'erreur', last_error = left(coalesce(p_error, 'Erreur'), 500) where id = m.id;
    update public.campaign_recipients set state = 'arrete', next_due_at = null, stop_reason = left('Échec d''envoi : ' || coalesce(p_error, ''), 300)
     where id = m.recipient_id and state in ('actif','termine');
  else
    update public.email_messages set status = 'a_envoyer', last_error = left(coalesce(p_error, 'Erreur'), 500) where id = m.id;
  end if;
end $$;

-- Événements Brevo (rebond, adresse invalide, bloquée, désinscription, signalement spam).
create or replace function public.auto_send_event(p_external_id text, p_event text, p_reason text default null, p_at timestamptz default now())
returns text language plpgsql security definer set search_path = public as $$
declare m public.email_messages; v_reason text; v_note text;
begin
  select * into m from public.email_messages where external_message_id = p_external_id limit 1;
  if not found then return 'inconnu'; end if;
  if m.delivery_event is not distinct from p_event then return 'deja'; end if;
  update public.email_messages set delivery_event = left(p_event, 40), delivery_at = p_at where id = m.id;
  v_reason := case p_event when 'hardBounces' then 'invalide' when 'invalid' then 'invalide' when 'blocked' then 'invalide'
                           when 'spam' then 'desinscription' when 'unsubscribed' then 'desinscription' end;
  if v_reason is null then return 'note'; end if;
  v_note := left('Brevo : ' || p_event || coalesce(' (' || p_reason || ')', ''), 500);
  insert into public.suppression_list(kind, value, reason, note, created_by)
  values ('email', m.to_email, v_reason, v_note, null) on conflict (kind, value) do nothing;   -- le déclencheur arrête les séquences
  update public.campaign_recipients set state = 'arrete', next_due_at = null, stop_reason = left(v_note, 300)
   where id = m.recipient_id and state in ('actif','termine');
  insert into public.interactions(company_id, kind, author_id, created_by, content)
  values (m.company_id, case when v_reason = 'desinscription' then 'objection' else 'note' end, null, null, v_note || ' : ' || m.to_email);
  return 'exclu';
end $$;

revoke all on function public.auto_send_claim(int) from public, anon, authenticated;
revoke all on function public.auto_send_done(uuid, boolean, text, text, boolean, boolean) from public, anon, authenticated;
revoke all on function public.auto_send_event(text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.auto_send_claim(int) to service_role;
grant execute on function public.auto_send_done(uuid, boolean, text, text, boolean, boolean) to service_role;
grant execute on function public.auto_send_event(text, text, text, timestamptz) to service_role;

-- Collecte étendue au 92 (accord d'Antonio du 16/12/2026, règle 10) : libellé du paramètre.
update public.settings set value = '"78, 92"'::jsonb where key = 'pilot_department';
