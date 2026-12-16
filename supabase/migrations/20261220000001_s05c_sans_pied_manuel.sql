-- S05c (16/12/2026, D-40) : en envoi manuel, le lien de désinscription n'est plus exigé dans le message
-- (choix d'Antonio jusqu'au 10/01 : envois à des connaissances). La simulation l'exige toujours.
-- Seule la ligne du contrôle change par rapport à S05b.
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
  if v_mode = 'simulation' and position(r.unsubscribe_token::text in p_body) = 0 then raise exception 'Lien de désinscription absent du message'; end if;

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

revoke all on function public.campaign_record_send(uuid, text, text, text) from public, anon;
grant execute on function public.campaign_record_send(uuid, text, text, text) to authenticated;
