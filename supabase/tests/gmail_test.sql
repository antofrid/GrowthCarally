-- S07 : lecture Gmail → historique des fiches, étape de campagne manuelle, réponses.
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-0000000009b1','membre9@example.test');
insert into public.app_users(user_id,email,display_name,role) values ('00000000-0000-0000-0000-0000000009b1','membre9@example.test','Membre9','member');
-- G1 : dans une campagne manuelle ; G2 : hors campagne, contact en majuscules ; G3 : archivée.
insert into public.companies(id, segment, siren, legal_name, status_id) values
 ('99999999-0000-0000-0000-00000000000a','repairer','000999001','GARAGE G1', (select id from public.commercial_statuses where segment='repairer' and label='À contacter')),
 ('99999999-0000-0000-0000-00000000000b','repairer','000999002','GARAGE G2', (select id from public.commercial_statuses where segment='repairer' and label='Intéressé')),
 ('99999999-0000-0000-0000-00000000000c','repairer','000999003','GARAGE G3', null);
update public.companies set archived_at = now() where id = '99999999-0000-0000-0000-00000000000c';
insert into public.establishments(company_id, siret, email, is_head_office) values
 ('99999999-0000-0000-0000-00000000000a','00099900100011','g1@garage-g1.example',true),
 ('99999999-0000-0000-0000-00000000000c','00099900300011','g3@garage-g3.example',true);
insert into public.contacts(company_id, email) values ('99999999-0000-0000-0000-00000000000b','Patron@Garage-G2.example');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009b1';
do $$ declare t0 uuid; t7 uuid; c uuid; begin
  select id into t0 from public.email_templates where name like 'Réparateurs · J0%';
  select id into t7 from public.email_templates where name like 'Réparateurs · J7%';
  insert into public.campaigns(name, segment, simulation, manual, status, steps)
  values ('Gmail', 'repairer', false, true, 'active', jsonb_build_array(jsonb_build_object('day',0,'template_id',t0), jsonb_build_object('day',7,'template_id',t7)))
  returning id into c;
  perform public.campaign_add_recipients(c, array['99999999-0000-0000-0000-00000000000a']::uuid[]);
  -- Les membres n'ont pas accès aux fonctions de lecture Gmail.
  begin perform public.gmail_known_addresses(); raise exception 'membre: adresses';
  exception when insufficient_privilege then null; end;
  begin perform public.gmail_record('[]'); raise exception 'membre: record';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

set role anon;
reset request.jwt.claim.sub;
do $$ begin
  begin perform public.gmail_sync_start('write'); raise exception 'anon: start';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

set role service_role;
do $$ declare a text[]; r jsonb; run jsonb; c1 uuid := '99999999-0000-0000-0000-00000000000a'; c2 uuid := '99999999-0000-0000-0000-00000000000b'; begin
  a := public.gmail_known_addresses();
  if not ('g1@garage-g1.example' = any(a) and 'patron@garage-g2.example' = any(a)) then raise exception 'adresses: %', a; end if;
  if 'g3@garage-g3.example' = any(a) then raise exception 'archivée incluse'; end if;

  run := public.gmail_sync_start('write');
  if run->'cursor' <> '{}'::jsonb then raise exception 'curseur initial'; end if;

  -- 1) Envoi à G1 : étape 1 de la campagne due → message manuel, relance J7, statut Contacté.
  -- 2) Envoi à G2 (casse différente) : historique seulement, statut « Intéressé » conservé.
  -- 3) G3 archivée : ignorée.
  r := public.gmail_record(jsonb_build_array(
    jsonb_build_object('gm_id','m1','direction','envoye','address','G1@garage-g1.example','subject','Bonjour G1','at', now()::text),
    jsonb_build_object('gm_id','m2','direction','envoye','address','patron@garage-g2.example','subject','Bonjour G2','at', now()::text),
    jsonb_build_object('gm_id','m3','direction','envoye','address','g3@garage-g3.example','subject','X','at', now()::text)));
  if r->>'campagne' <> '1' or r->>'historique' <> '1' or r->>'passes_contacte' <> '1' then raise exception 'envois: %', r; end if;
  if (select count(*) from public.email_messages where company_id = c1 and mode = 'manuel' and status = 'envoye' and step = 0 and subject = 'Bonjour G1') <> 1 then raise exception 'message G1'; end if;
  if (select next_step || ':' || state from public.campaign_recipients where company_id = c1) <> '1:actif' then raise exception 'séquence G1'; end if;
  if (select next_due_at::date - now()::date from public.campaign_recipients where company_id = c1) <> 7 then raise exception 'J7 G1'; end if;
  if (select s.label from public.companies c join public.commercial_statuses s on s.id = c.status_id where c.id = c1) <> 'Contacté' then raise exception 'statut G1'; end if;
  if (select s.label from public.companies c join public.commercial_statuses s on s.id = c.status_id where c.id = c2) <> 'Intéressé' then raise exception 'statut G2 écrasé'; end if;
  if (select count(*) from public.interactions where company_id = c1 and kind = 'email_envoye' and content like 'Campagne « Gmail », étape 1/2 (e-mail, lu dans Gmail)%') <> 1 then raise exception 'historique G1'; end if;
  if (select count(*) from public.interactions where company_id = c2 and kind = 'email_envoye' and content like 'E-mail envoyé à patron@garage-g2.example%') <> 1 then raise exception 'historique G2'; end if;
  if exists (select 1 from public.mail_log where company_id = '99999999-0000-0000-0000-00000000000c') then raise exception 'G3 notée'; end if;

  -- Rejeu : rien en double.
  r := public.gmail_record(jsonb_build_array(jsonb_build_object('gm_id','m1','direction','envoye','address','g1@garage-g1.example','subject','Bonjour G1','at', now()::text)));
  if r->>'deja_lus' <> '1' or (select count(*) from public.interactions where company_id = c1) <> 1 then raise exception 'rejeu: %', r; end if;

  -- Deuxième envoi le même jour à G1 : J7 pas encore due → simple historique.
  r := public.gmail_record(jsonb_build_array(jsonb_build_object('gm_id','m4','direction','envoye','address','g1@garage-g1.example','subject','Précision','at', now()::text)));
  if r->>'deja_note' <> '1' then raise exception 'déjà noté: %', r; end if;

  -- Réponse automatique : notée, séquence intacte. Vraie réponse : séquence arrêtée.
  r := public.gmail_record(jsonb_build_array(jsonb_build_object('gm_id','m5','direction','auto','address','g1@garage-g1.example','subject','Absence','at', now()::text)));
  if r->>'auto' <> '1' or (select state from public.campaign_recipients where company_id = c1) <> 'actif' then raise exception 'auto: %', r; end if;
  r := public.gmail_record(jsonb_build_array(jsonb_build_object('gm_id','m6','direction','recu','address','g1@garage-g1.example','subject','Re: Bonjour G1','at', now()::text,'snippet','Oui, rappelez-moi')));
  if r->>'reponses' <> '1' or r->>'sequences_arretees' <> '1' then raise exception 'réponse: %', r; end if;
  if (select state || ':' || coalesce(next_due_at::text, '-') from public.campaign_recipients where company_id = c1) <> 'repondu:-' then raise exception 'arrêt G1'; end if;
  if (select count(*) from public.interactions where company_id = c1 and kind = 'email_recu' and content like '%Oui, rappelez-moi') <> 1 then raise exception 'historique réponse'; end if;

  -- Élément invalide : tout le lot est refusé.
  begin perform public.gmail_record(jsonb_build_array(jsonb_build_object('gm_id','m7','direction','x','address','a@b.example','at', now()::text)));
    raise exception 'invalide accepté';
  exception when others then if sqlerrm = 'invalide accepté' then raise; end if; end;

  -- Fin : la position n'avance qu'en écriture réussie.
  perform public.gmail_sync_finish((run->>'run_id')::uuid, true, '{"uidvalidity":"5","last_uid":42}', 6, r, null);
  if (select value->>'last_uid' from public.settings where key = 'gmail_sync') <> '42' then raise exception 'curseur'; end if;
  run := public.gmail_sync_start('dry');
  perform public.gmail_sync_finish((run->>'run_id')::uuid, true, '{"uidvalidity":"5","last_uid":99}', 0, '{}', null);
  if (select value->>'last_uid' from public.settings where key = 'gmail_sync') <> '42' then raise exception 'curseur avancé en essai'; end if;
  if (select count(*) from public.sync_runs where kind = 'gmail' and status = 'ok') <> 2 then raise exception 'historique des lectures'; end if;
end $$;
reset role;

-- Un membre lit le journal.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009b1';
do $$ begin
  if (select count(*) from public.mail_log) < 5 then raise exception 'journal illisible'; end if;
  begin insert into public.mail_log(gm_id, company_id, address, direction, occurred_at, outcome)
        values ('z', '99999999-0000-0000-0000-00000000000a', 'a@b.example', 'recu', now(), 'reponse'); raise exception 'membre écrit';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'gmail OK';
