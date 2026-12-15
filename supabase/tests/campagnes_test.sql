-- S05 : campagnes e-mail en simulation (ajout, règles d'exclusion, envoi simulé, séquence, plafond, arrêts, désinscription, droits).
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-0000000006b2','membre6@example.test'), ('00000000-0000-0000-0000-0000000006c3','intrus6@example.test'),
  ('00000000-0000-0000-0000-0000000006a1','admin6@example.test');
insert into public.app_users(user_id,email,display_name,role) values
  ('00000000-0000-0000-0000-0000000006b2','membre6@example.test','Membre6','member'),
  ('00000000-0000-0000-0000-0000000006a1','admin6@example.test','Admin6','admin');

-- Fiches fictives : A (contact + établissement), B (établissement seul, opposition SIRENE), C (sans e-mail),
-- D (Ne plus contacter), E (archivée), F (domaine exclu), G (professionnel : autre segment), H (contact en opposition → e-mail établissement).
insert into public.companies(id, segment, siren, legal_name, opposition_prospection, status_id, archived_at) values
 ('66666666-0000-0000-0000-00000000000a','repairer','000666001','GARAGE A',false,(select id from public.commercial_statuses where segment='repairer' and label='À contacter'),null),
 ('66666666-0000-0000-0000-00000000000b','repairer','000666002','GARAGE B',true,null,null),
 ('66666666-0000-0000-0000-00000000000c','repairer','000666003','GARAGE C',false,null,null),
 ('66666666-0000-0000-0000-00000000000d','repairer','000666004','GARAGE D',false,(select id from public.commercial_statuses where segment='repairer' and label='Ne plus contacter'),null),
 ('66666666-0000-0000-0000-00000000000e','repairer','000666005','GARAGE E',false,null,now()),
 ('66666666-0000-0000-0000-00000000000f','repairer','000666006','GARAGE F',false,null,null),
 ('66666666-0000-0000-0000-000000000010','fleet','000666007','TRANSPORT G',false,null,null),
 ('66666666-0000-0000-0000-000000000011','repairer','000666008','GARAGE H',false,null,null);
insert into public.establishments(company_id, siret, email, is_head_office, city) values
 ('66666666-0000-0000-0000-00000000000a','00066600100011','accueil@garage-a.example',true,'Versailles'),
 ('66666666-0000-0000-0000-00000000000b','00066600200011',' Contact@Garage-B.example ',true,'Poissy'),
 ('66666666-0000-0000-0000-00000000000c','00066600300011',null,true,'Mantes'),
 ('66666666-0000-0000-0000-00000000000d','00066600400011','d@garage-d.example',true,null),
 ('66666666-0000-0000-0000-00000000000e','00066600500011','e@garage-e.example',true,null),
 ('66666666-0000-0000-0000-00000000000f','00066600600011','f@exclu.example',true,null),
 ('66666666-0000-0000-0000-000000000010','00066600700011','g@transport-g.example',true,null),
 ('66666666-0000-0000-0000-000000000011','00066600800011','h@garage-h.example',true,null);
insert into public.contacts(company_id, full_name, email, opposition) values
 ('66666666-0000-0000-0000-00000000000a','Jean Test','jean@garage-a.example',false),
 ('66666666-0000-0000-0000-000000000011','Refus Test','refus@garage-h.example',true);
insert into public.suppression_list(kind, value, reason) values ('domaine','exclu.example','manuel');

create table pg_temp.ids(k text primary key, v uuid);
grant all on pg_temp.ids to authenticated, anon;

-- 1. Intrus : aucune lecture, aucune fonction.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000006c3';
do $$ begin
  if (select count(*) from public.email_templates) <> 0 then raise exception 'intrus lit les modèles'; end if;
  if (select count(*) from public.suppression_list) <> 0 then raise exception 'intrus lit les exclusions'; end if;
  begin perform public.campaign_add_recipients(gen_random_uuid(), '{}'); raise exception 'intrus ajoute';
  exception when others then if sqlerrm = 'intrus ajoute' then raise; end if; end;
end $$;

-- 2. Membre : modèles de départ, campagne, ajout avec motifs d'exclusion.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000006b2';
do $$ declare t0 uuid; t7 uuid; c uuid; r jsonb; begin
  if (select count(*) from public.email_templates where segment = 'repairer') <> 3 then raise exception 'modèles de départ'; end if;
  select id into t0 from public.email_templates where name like 'Réparateurs · J0%';
  select id into t7 from public.email_templates where name like 'Réparateurs · J7%';
  insert into public.campaigns(name, segment, steps, status, daily_cap)
  values ('Test S05', 'repairer', jsonb_build_array(jsonb_build_object('day',0,'template_id',t0), jsonb_build_object('day',7,'template_id',t7)), 'brouillon', 3)
  returning id into c;
  insert into pg_temp.ids values ('camp', c);
  r := public.campaign_add_recipients(c, array['66666666-0000-0000-0000-00000000000a','66666666-0000-0000-0000-00000000000b',
    '66666666-0000-0000-0000-00000000000c','66666666-0000-0000-0000-00000000000d','66666666-0000-0000-0000-00000000000e',
    '66666666-0000-0000-0000-00000000000f','66666666-0000-0000-0000-000000000010','66666666-0000-0000-0000-000000000011']::uuid[]);
  if (r->>'added')::int <> 3 then raise exception 'ajout: %', r; end if;
  if r->'skipped' <> '{"sans_email":1,"statut":1,"archive":1,"exclusion":1,"autre_segment":1}'::jsonb then raise exception 'motifs: %', r; end if;
  r := public.campaign_add_recipients(c, array['66666666-0000-0000-0000-00000000000a']::uuid[]);
  if (r->'skipped'->>'deja')::int <> 1 then raise exception 'doublon: %', r; end if;
  if (select email from public.campaign_recipients where campaign_id = c and company_id = '66666666-0000-0000-0000-00000000000a') <> 'jean@garage-a.example' then raise exception 'adresse contact'; end if;
  if (select email || opposition::text from public.campaign_recipients where campaign_id = c and company_id = '66666666-0000-0000-0000-00000000000b') <> 'contact@garage-b.exampletrue' then raise exception 'adresse B / badge opposition'; end if;
  if (select email from public.campaign_recipients where campaign_id = c and company_id = '66666666-0000-0000-0000-000000000011') <> 'h@garage-h.example' then raise exception 'contact en opposition utilisé'; end if;
  -- Ajout direct interdit (seulement par la fonction).
  begin
    insert into public.campaign_recipients(campaign_id, company_id, email) values (c, '66666666-0000-0000-0000-00000000000c', 'x@y.example');
    raise exception 'ajout direct permis';
  exception when insufficient_privilege then null; end;
  -- Campagne réelle impossible.
  begin update public.campaigns set simulation = false where id = c; raise exception 'réel permis';
  exception when check_violation then null; end;
end $$;

-- 3. Envoi simulé : refusé en brouillon, puis séquence J0 → J7, plafond, pause.
do $$ declare c uuid; ra uuid; rb uuid; rh uuid; tok text; r jsonb; begin
  select v into c from pg_temp.ids where k = 'camp';
  select id, unsubscribe_token::text into ra, tok from public.campaign_recipients where campaign_id = c and company_id = '66666666-0000-0000-0000-00000000000a';
  select id into rb from public.campaign_recipients where campaign_id = c and company_id = '66666666-0000-0000-0000-00000000000b';
  select id into rh from public.campaign_recipients where campaign_id = c and company_id = '66666666-0000-0000-0000-000000000011';
  r := public.campaign_record_send(ra, 'Objet', 'Corps ' || tok);
  if (r->>'ok')::boolean then raise exception 'envoi en brouillon'; end if;
  update public.campaigns set status = 'active' where id = c;
  begin perform public.campaign_record_send(ra, 'Objet', 'Corps sans lien'); raise exception 'sans lien permis';
  exception when others then if sqlerrm = 'sans lien permis' then raise; end if; end;
  r := public.campaign_record_send(ra, 'Objet', 'Corps ' || tok);
  if not (r->>'ok')::boolean then raise exception 'envoi A: %', r; end if;
  if (select next_step || state from public.campaign_recipients where id = ra) <> '1actif' then raise exception 'étape suivante'; end if;
  if (select next_due_at::date - now()::date from public.campaign_recipients where id = ra) <> 7 then raise exception 'J7 mal planifié'; end if;
  if (select mode || status from public.email_messages where recipient_id = ra) <> 'simulationsimule' then raise exception 'mode'; end if;
  if exists (select 1 from public.interactions where company_id = '66666666-0000-0000-0000-00000000000a' and kind = 'email_envoye') then raise exception 'interaction en simulation'; end if;
  r := public.campaign_record_send(ra, 'Objet', 'Corps ' || tok);
  if (r->>'ok')::boolean then raise exception 'J7 envoyé trop tôt'; end if;
  -- Avancer le temps (simulation) → J7 dû puis séquence terminée.
  if public.campaign_simulate_time(c, 7) <> 3 then raise exception 'avance du temps'; end if;
  r := public.campaign_record_send(ra, 'Relance', 'Corps ' || tok);
  if not (r->>'ok')::boolean then raise exception 'J7: %', r; end if;
  if (select state from public.campaign_recipients where id = ra) <> 'termine' then raise exception 'séquence non terminée'; end if;
  -- Plafond de 3 / jour : B passe (3e), H refusé.
  r := public.campaign_record_send(rb, 'Objet', 'Corps ' || (select unsubscribe_token from public.campaign_recipients where id = rb));
  if not (r->>'ok')::boolean then raise exception 'B: %', r; end if;
  r := public.campaign_record_send(rh, 'Objet', 'Corps ' || (select unsubscribe_token from public.campaign_recipients where id = rh));
  if (r->>'ok')::boolean or r->>'reason' not like 'Plafond%' then raise exception 'plafond: %', r; end if;
  update public.campaigns set daily_cap = 10, status = 'en_pause' where id = c;
  r := public.campaign_record_send(rh, 'Objet', 'Corps ' || (select unsubscribe_token from public.campaign_recipients where id = rh));
  if (r->>'ok')::boolean then raise exception 'envoi en pause'; end if;
  update public.campaigns set status = 'active' where id = c;
  -- Messages : lecture seule pour les membres.
  begin update public.email_messages set subject = 'x'; raise exception 'message modifiable';
  exception when insufficient_privilege then null; end;
end $$;

-- 4. Arrêts automatiques : statut « Inscrit sur CarAlly » (B), exclusion d'adresse (H) ; retrait impossible après un envoi.
do $$ declare c uuid; begin
  select v into c from pg_temp.ids where k = 'camp';
  update public.companies set status_id = (select id from public.commercial_statuses where segment='repairer' and label='Inscrit sur CarAlly')
   where id = '66666666-0000-0000-0000-00000000000b';
  if (select state || ' ' || stop_reason from public.campaign_recipients where campaign_id = c and company_id = '66666666-0000-0000-0000-00000000000b')
     <> 'arrete Statut : Inscrit sur CarAlly' then raise exception 'arrêt statut'; end if;
  insert into public.suppression_list(kind, value, reason) values ('email','h@garage-h.example','demande_suppression');
  if (select state from public.campaign_recipients where campaign_id = c and company_id = '66666666-0000-0000-0000-000000000011') <> 'arrete' then raise exception 'arrêt exclusion'; end if;
  delete from public.campaign_recipients where campaign_id = c and company_id = '66666666-0000-0000-0000-00000000000a';
  if not exists (select 1 from public.campaign_recipients where campaign_id = c and company_id = '66666666-0000-0000-0000-00000000000a') then raise exception 'retrait après envoi'; end if;
  -- Membre : ne peut pas relancer un destinataire arrêté, ni supprimer une exclusion.
  begin update public.campaign_recipients set state = 'actif' where campaign_id = c and company_id = '66666666-0000-0000-0000-00000000000b'; raise exception 'relance permise';
  exception when others then if sqlerrm = 'relance permise' then raise; end if; end;
  delete from public.suppression_list where value = 'h@garage-h.example';
  if not exists (select 1 from public.suppression_list where value = 'h@garage-h.example') then raise exception 'membre supprime exclusion'; end if;
end $$;

-- 5. Désinscription publique (anon) : lien d'une campagne en simulation = rien d'enregistré ; jeton inconnu = invalide.
reset role;
insert into pg_temp.ids select 'tokA', unsubscribe_token from public.campaign_recipients where company_id = '66666666-0000-0000-0000-00000000000a';
set role anon;
reset request.jwt.claim.sub;
do $$ begin
  if public.unsubscribe(gen_random_uuid()) <> 'invalide' then raise exception 'jeton inconnu'; end if;
  if public.unsubscribe((select v from pg_temp.ids where k = 'tokA')) <> 'simulation' then raise exception 'lien simulation'; end if;
exception when insufficient_privilege then raise exception 'anon ne peut pas appeler unsubscribe';
end $$;
reset role;
-- Réel (simulé par le propriétaire de la base, hors contrainte) : la désinscription exclut l'adresse et arrête tout.
alter table public.campaigns drop constraint campaigns_simulation_only;
update public.campaigns set simulation = false;
set role anon;
do $$ declare tok uuid; begin
  select v into tok from pg_temp.ids where k = 'tokA';
  if public.unsubscribe(tok) <> 'ok' then raise exception 'désinscription'; end if;
  if public.unsubscribe(tok) <> 'deja' then raise exception 'désinscription x2'; end if;
end $$;
do $$ begin
  perform 1 from public.suppression_list; raise exception 'anon lit les exclusions';
exception when insufficient_privilege then null; end $$;
reset role;
do $$ begin
  if not exists (select 1 from public.suppression_list where kind='email' and value='jean@garage-a.example' and reason='desinscription') then raise exception 'exclusion absente'; end if;
  if not exists (select 1 from public.interactions where company_id='66666666-0000-0000-0000-00000000000a' and kind='objection') then raise exception 'historique désinscription'; end if;
end $$;
update public.campaigns set simulation = true;
alter table public.campaigns add constraint campaigns_simulation_only check (simulation);

-- 6. Admin : peut retirer une exclusion.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000006a1';
delete from public.suppression_list where value = 'h@garage-h.example';
reset role;
do $$ begin
  if exists (select 1 from public.suppression_list where value = 'h@garage-h.example') then raise exception 'admin ne retire pas'; end if;
end $$;
select 'S05 campagnes : 6 groupes OK';
