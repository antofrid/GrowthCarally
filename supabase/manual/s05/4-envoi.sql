-- ---------------------------------------------------------------------------
-- Validation d'un message (niveau 1) : contrôle de toutes les règles, puis enregistrement.
-- S05 : uniquement en simulation (aucun envoi, aucune interaction ajoutée à la fiche).
-- ---------------------------------------------------------------------------
create or replace function public.campaign_record_send(p_recipient uuid, p_subject text, p_body text)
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

  if not v_camp.simulation then raise exception 'Envoi réel non disponible (S05 : simulation uniquement)'; end if;
  v_mode := 'simulation';

  v_block := public.campaign_block_reason(r.company_id, r.email);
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

  insert into public.email_messages(campaign_id, recipient_id, company_id, step, to_email, subject, body, mode, status)
  values (r.campaign_id, r.id, r.company_id, r.next_step, r.email, trim(p_subject), p_body, v_mode, 'simule')
  returning id into v_msg;

  v_next := v_steps -> (r.next_step + 1);
  update public.campaign_recipients set
    last_sent_at = now(), next_step = r.next_step + 1,
    next_due_at = case when v_next is null then null
                       else now() + make_interval(days => greatest(0, (v_next->>'day')::int - (v_cur->>'day')::int)) end,
    state = case when v_next is null then 'termine' else 'actif' end
   where id = r.id;
  return jsonb_build_object('ok', true, 'message_id', v_msg);
end $$;

-- Simulation : avancer le temps (rend dues les relances J7/J15 sans attendre).
create or replace function public.campaign_simulate_time(p_campaign uuid, p_days int)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_app_user() then raise exception 'Accès refusé'; end if;
  if p_days not between 1 and 30 then raise exception 'Entre 1 et 30 jours'; end if;
  if not exists (select 1 from public.campaigns where id = p_campaign and simulation) then raise exception 'Campagne réelle : impossible'; end if;
  update public.campaign_recipients set next_due_at = next_due_at - make_interval(days => p_days)
   where campaign_id = p_campaign and state = 'actif' and next_due_at is not null;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Désinscription publique (page /desinscription?t=…, sans compte). Ne renvoie aucune donnée.
-- Lien d'une campagne en simulation : rien n'est enregistré.
-- ---------------------------------------------------------------------------
create or replace function public.unsubscribe(p_token uuid)
returns text language plpgsql security definer set search_path = public as $$
declare r public.campaign_recipients; v_sim boolean;
begin
  select * into r from public.campaign_recipients where unsubscribe_token = p_token;
  if not found then return 'invalide'; end if;
  select simulation into v_sim from public.campaigns where id = r.campaign_id;
  if v_sim then return 'simulation'; end if;
  if exists (select 1 from public.suppression_list where kind = 'email' and value = r.email) then return 'deja'; end if;
  insert into public.suppression_list(kind, value, reason, note, created_by)
  values ('email', r.email, 'desinscription', 'Lien de désinscription', null);
  insert into public.interactions(company_id, kind, author_id, created_by, content)
  values (r.company_id, 'objection', null, null, 'Désinscription des e-mails (lien du message) : ' || r.email);
  return 'ok';
end $$;

revoke all on function public.campaign_add_recipients(uuid, uuid[]) from public, anon;
revoke all on function public.campaign_record_send(uuid, text, text) from public, anon;
revoke all on function public.campaign_simulate_time(uuid, int) from public, anon;
revoke all on function public.campaign_stop_on_status() from public, anon, authenticated;
revoke all on function public.campaign_stop_on_suppression() from public, anon, authenticated;
grant execute on function public.campaign_add_recipients(uuid, uuid[]) to authenticated;
grant execute on function public.campaign_record_send(uuid, text, text) to authenticated;
grant execute on function public.campaign_simulate_time(uuid, int) to authenticated;
revoke all on function public.unsubscribe(uuid) from public;
grant execute on function public.unsubscribe(uuid) to anon, authenticated;

