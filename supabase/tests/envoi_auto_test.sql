-- S06 : envoi automatique préparé mais éteint (file, verrous, script service_role, événements Brevo).
\set ON_ERROR_STOP on
insert into auth.users values
 ('00000000-0000-0000-0000-0000000008a1','admin8@example.test'),
 ('00000000-0000-0000-0000-0000000008b2','membre8@example.test');
insert into public.app_users(user_id,email,display_name,role) values
 ('00000000-0000-0000-0000-0000000008a1','admin8@example.test','Admin8','admin'),
 ('00000000-0000-0000-0000-0000000008b2','membre8@example.test','Membre8','member');
insert into public.companies(id, segment, siren, legal_name) values
 ('88888888-0000-0000-0000-00000000000a','repairer','000888001','GARAGE P'),
 ('88888888-0000-0000-0000-00000000000b','repairer','000888002','GARAGE Q'),
 ('88888888-0000-0000-0000-00000000000c','repairer','000888003','GARAGE R');
insert into public.establishments(company_id, siret, email, is_head_office) values
 ('88888888-0000-0000-0000-00000000000a','00088800100011','p@garage-p.example',true),
 ('88888888-0000-0000-0000-00000000000b','00088800200011','q@garage-q.example',true),
 ('88888888-0000-0000-0000-00000000000c','00088800300011','r@garage-r.example',true);
create table pg_temp.ids(k text primary key, v uuid);
grant all on pg_temp.ids to authenticated, anon, service_role;
-- Comme sur Supabase : service_role a tous les droits sur les tables (assertions du test).
grant all on all tables in schema public to service_role;

-- 1. Seul un admin crée une campagne automatique ; validation = mise en file, lien obligatoire.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000008b2';
do $$ begin
  begin insert into public.campaigns(name, segment, simulation, manual) values ('Auto membre', 'repairer', false, false); raise exception 'membre crée auto';
  exception when check_violation then null; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000008a1';
do $$ declare t0 uuid; t7 uuid; c uuid; r jsonb; v_r uuid; v_t text; begin
  select id into t0 from public.email_templates where name like 'Réparateurs · J0%';
  select id into t7 from public.email_templates where name like 'Réparateurs · J7%';
  insert into public.campaigns(name, segment, simulation, manual, status, daily_cap, steps)
  values ('Grande campagne', 'repairer', false, false, 'active', 50,
          jsonb_build_array(jsonb_build_object('day',0,'template_id',t0), jsonb_build_object('day',7,'template_id',t7)))
  returning id into c;
  insert into pg_temp.ids values ('camp', c);
  r := public.campaign_add_recipients(c, array['88888888-0000-0000-0000-00000000000a','88888888-0000-0000-0000-00000000000b','88888888-0000-0000-0000-00000000000c']::uuid[]);
  if (r->>'added')::int <> 3 then raise exception 'ajout: %', r; end if;
  for v_r, v_t in select id, unsubscribe_token::text from public.campaign_recipients where campaign_id = c order by email loop
    begin perform public.campaign_record_send(v_r, 'Objet', 'Sans lien', 'email'); raise exception 'sans lien accepté';
    exception when others then if sqlerrm = 'sans lien accepté' then raise; end if; end;
    r := public.campaign_record_send(v_r, 'Bonjour', 'Corps https://growth.carally.fr/desinscription?t=' || v_t, 'email');
    if not (r->>'ok')::boolean or not (r->>'queued')::boolean then raise exception 'file: %', r; end if;
  end loop;
  r := public.campaign_record_send(v_r, 'x', 'y', 'whatsapp');
  if (r->>'ok')::boolean then raise exception 'whatsapp en auto'; end if;
  if (select count(*) from public.email_messages where campaign_id = c and mode = 'reel' and status = 'a_envoyer' and queued_at is not null) <> 3 then raise exception 'messages en file'; end if;
  if exists (select 1 from public.interactions where company_id = '88888888-0000-0000-0000-00000000000a' and kind = 'email_envoye') then raise exception 'historique avant envoi'; end if;
  -- Un membre ne peut ni appeler le script, ni allumer l'envoi.
  begin perform public.auto_send_claim(10); raise exception 'claim authenticated';
  exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000008b2';
do $$ begin
  update public.settings set value = jsonb_set(value, '{enabled}', 'true') where key = 'auto_send';
  if (select (value->>'enabled')::boolean from public.settings where key = 'auto_send') then raise exception 'membre allume'; end if;
  -- Retrait d'un message en file par un membre : R.
  if not public.auto_send_cancel((select id from public.email_messages where to_email = 'r@garage-r.example')) then raise exception 'annulation'; end if;
end $$;
reset role;

-- 2. Éteint : le script ne reçoit rien. Allumé, liste de test : seules ces adresses partent.
set role service_role;
do $$ declare r jsonb; begin
  r := public.auto_send_claim(10);
  if (r->>'enabled')::boolean or jsonb_array_length(r->'messages') <> 0 then raise exception 'éteint: %', r; end if;
  if (select count(*) from public.email_messages where status = 'a_envoyer' and mode = 'reel') <> 2 then raise exception 'file touchée'; end if;
end $$;
reset role;
update public.settings set value = value || '{"enabled": true, "from_hour": 0, "to_hour": 24, "weekdays": [1,2,3,4,5,6,7], "allowed_to": ["p@garage-p.example"]}'::jsonb where key = 'auto_send';
set role service_role;
do $$ declare r jsonb; m uuid; begin
  r := public.auto_send_claim(10);
  if jsonb_array_length(r->'messages') <> 1 or r->'messages'->0->>'to' <> 'p@garage-p.example' then raise exception 'liste de test: %', r; end if;
  if r->'messages'->0->>'unsubscribe_token' is null or r->'messages'->0->>'sender_name' <> 'L''équipe CarAlly' then raise exception 'champs: %', r; end if;
  m := (r->'messages'->0->>'id')::uuid;
  if (select status from public.email_messages where id = m) <> 'en_cours' then raise exception 'réservé'; end if;
  if jsonb_array_length(public.auto_send_claim(10)->'messages') <> 0 then raise exception 'double réservation'; end if;
  perform public.auto_send_done(m, true, '<abc@smtp-relay.mailin.fr>');
  if (select status || ':' || external_message_id from public.email_messages where id = m) <> 'envoye:<abc@smtp-relay.mailin.fr>' then raise exception 'envoyé'; end if;
  if (select count(*) from public.interactions where company_id = '88888888-0000-0000-0000-00000000000a' and kind = 'email_envoye' and content like '%(envoi automatique)%') <> 1 then raise exception 'historique'; end if;
  perform public.auto_send_done(m, false, null, 'rejoué');   -- sans effet : déjà envoyé
  if (select status from public.email_messages where id = m) <> 'envoye' then raise exception 'rejeu'; end if;
  -- 3. Rebond définitif signalé par Brevo → exclusion de l'adresse, séquence arrêtée.
  if public.auto_send_event('<abc@smtp-relay.mailin.fr>', 'hardBounces', 'user unknown') <> 'exclu' then raise exception 'rebond'; end if;
  if public.auto_send_event('<abc@smtp-relay.mailin.fr>', 'hardBounces') <> 'deja' then raise exception 'rebond x2'; end if;
  if public.auto_send_event('<inconnu>', 'spam') <> 'inconnu' then raise exception 'inconnu'; end if;
  if not exists (select 1 from public.suppression_list where kind = 'email' and value = 'p@garage-p.example' and reason = 'invalide') then raise exception 'exclusion'; end if;
  if (select state from public.campaign_recipients where email = 'p@garage-p.example') <> 'arrete' then raise exception 'séquence P'; end if;
end $$;
reset role;

-- 4. Q : erreurs passagères (3 essais) puis erreur ; destinataire exclu entre-temps → annulé ; pause = rien ne part.
update public.settings set value = value || '{"allowed_to": []}'::jsonb where key = 'auto_send';
set role service_role;
do $$ declare r jsonb; m uuid; i int; begin
  -- Réservé puis rendu sans essai (passage interrompu) : aucun essai compté.
  r := public.auto_send_claim(10); m := (r->'messages'->0->>'id')::uuid;
  perform public.auto_send_done(m, false, p_release => true);
  if (select status || ':' || attempts from public.email_messages where id = m) <> 'a_envoyer:0' then raise exception 'rendu'; end if;
  for i in 1..3 loop
    r := public.auto_send_claim(10);
    if jsonb_array_length(r->'messages') <> 1 then raise exception 'essai %: %', i, r; end if;
    m := (r->'messages'->0->>'id')::uuid;
    perform public.auto_send_done(m, false, null, 'HTTP 503');
  end loop;
  if (select status || ':' || attempts from public.email_messages where id = m) <> 'erreur:3' then raise exception '3 essais'; end if;
  if (select state from public.campaign_recipients where email = 'q@garage-q.example') <> 'arrete' then raise exception 'arrêt Q'; end if;
end $$;
reset role;
-- R remis en file, puis exclu à la main : annulé au moment de l'envoi. Message « en_cours » abandonné : erreur, jamais renvoyé.
update public.email_messages set status = 'a_envoyer' where to_email = 'r@garage-r.example';
update public.campaigns set status = 'en_pause' where id = (select v from pg_temp.ids where k = 'camp');
set role service_role;
do $$ begin if jsonb_array_length(public.auto_send_claim(10)->'messages') <> 0 then raise exception 'pause'; end if; end $$;
reset role;
update public.campaigns set status = 'active' where id = (select v from pg_temp.ids where k = 'camp');
insert into public.suppression_list(kind, value, reason) values ('domaine', 'garage-r.example', 'manuel');
set role service_role;
do $$ begin
  if jsonb_array_length(public.auto_send_claim(10)->'messages') <> 0 then raise exception 'exclu envoyé'; end if;
  if (select status from public.email_messages where to_email = 'r@garage-r.example') <> 'annule' then raise exception 'annulé'; end if;
end $$;
reset role;
update public.email_messages set status = 'en_cours', claimed_at = now() - interval '1 hour' where to_email = 'r@garage-r.example';
set role service_role;
do $$ begin
  perform public.auto_send_claim(10);
  if (select status from public.email_messages where to_email = 'r@garage-r.example') <> 'erreur' then raise exception 'abandonné'; end if;
end $$;
reset role;
-- Plafond horaire et plage horaire.
update public.settings set value = value || '{"hourly_limit": 1}'::jsonb where key = 'auto_send';
set role service_role;
do $$ declare r jsonb; begin
  r := public.auto_send_claim(10);
  if r->>'reason' <> 'Plafond atteint' then raise exception 'plafond horaire: %', r; end if;
end $$;
reset role;
update public.settings set value = value || '{"hourly_limit": 30, "from_hour": 0, "to_hour": 0}'::jsonb where key = 'auto_send';
set role service_role;
do $$ begin if public.auto_send_claim(10)->>'reason' <> 'Hors plage horaire' then raise exception 'plage'; end if; end $$;
reset role;
update public.settings set value = value || '{"enabled": false}'::jsonb where key = 'auto_send';
select 'S06 envoi automatique : 4 groupes OK';
