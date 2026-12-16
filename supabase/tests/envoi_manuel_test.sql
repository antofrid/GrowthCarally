-- S05 bis : envoi manuel assisté (e-mail ou WhatsApp fait par l'utilisateur), historique, désinscription réelle.
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-0000000007b2','membre7@example.test');
insert into public.app_users(user_id,email,display_name,role) values ('00000000-0000-0000-0000-0000000007b2','membre7@example.test','Membre7','member');
-- J : e-mail + portable ; K : portable seul (fixe ignoré) ; L : fixe seul → écarté.
insert into public.companies(id, segment, siren, legal_name) values
 ('77777777-0000-0000-0000-00000000000a','repairer','000777001','GARAGE J'),
 ('77777777-0000-0000-0000-00000000000b','repairer','000777002','GARAGE K'),
 ('77777777-0000-0000-0000-00000000000c','repairer','000777003','GARAGE L');
insert into public.establishments(company_id, siret, email, phone, is_head_office) values
 ('77777777-0000-0000-0000-00000000000a','00077700100011','j@garage-j.example','06 12 34 56 78',true),
 ('77777777-0000-0000-0000-00000000000b','00077700200011',null,'01 30 00 00 00',true),
 ('77777777-0000-0000-0000-00000000000b','00077700200029',null,'+33 7 98 76 54 32',false),
 ('77777777-0000-0000-0000-00000000000c','00077700300011',null,'01 39 00 00 00',true);
create table pg_temp.ids(k text primary key, v uuid);
grant all on pg_temp.ids to authenticated, anon;

do $$ begin
  if public.fr_mobile('06 12 34 56 78') <> '33612345678' or public.fr_mobile('+33 (0)7 98 76 54 32') is not null
     or public.fr_mobile('0033798765432') <> '33798765432' or public.fr_mobile('01 30 00 00 00') is not null then
    raise exception 'fr_mobile'; end if;
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000007b2';
do $$ declare t0 uuid; t7 uuid; c uuid; r jsonb; rj uuid; rk uuid; tj text; tk text; begin
  select id into t0 from public.email_templates where name like 'Réparateurs · J0%';
  select id into t7 from public.email_templates where name like 'Réparateurs · J7%';
  -- Ni simulation ni manuel : refusé (aucun envoi automatique).
  begin insert into public.campaigns(name, segment, simulation, manual) values ('Auto', 'repairer', false, false); raise exception 'auto permis';
  exception when check_violation then null; end;
  insert into public.campaigns(name, segment, simulation, manual, status, steps)
  values ('Voyage', 'repairer', false, true, 'active', jsonb_build_array(jsonb_build_object('day',0,'template_id',t0), jsonb_build_object('day',7,'template_id',t7)))
  returning id into c;
  insert into pg_temp.ids values ('camp', c);
  begin update public.campaigns set manual = false, simulation = true where id = c; raise exception 'mode modifiable';
  exception when others then if sqlerrm = 'mode modifiable' then raise; end if; end;
  r := public.campaign_add_recipients(c, array['77777777-0000-0000-0000-00000000000a','77777777-0000-0000-0000-00000000000b','77777777-0000-0000-0000-00000000000c']::uuid[]);
  if (r->>'added')::int <> 2 or (r->'skipped'->>'sans_email')::int <> 1 then raise exception 'ajout: %', r; end if;
  select id, unsubscribe_token::text into rj, tj from public.campaign_recipients where campaign_id = c and company_id = '77777777-0000-0000-0000-00000000000a';
  select id, unsubscribe_token::text into rk, tk from public.campaign_recipients where campaign_id = c and company_id = '77777777-0000-0000-0000-00000000000b';
  if (select email || ' ' || phone from public.campaign_recipients where id = rj) <> 'j@garage-j.example 33612345678' then raise exception 'coordonnées J'; end if;
  if (select coalesce(email, '-') || ' ' || phone from public.campaign_recipients where id = rk) <> '- 33798765432' then raise exception 'coordonnées K'; end if;
  -- K : e-mail impossible, WhatsApp oui.
  r := public.campaign_record_send(rk, 'Objet', 'Corps ' || tk, 'email');
  if (r->>'ok')::boolean then raise exception 'e-mail sans adresse'; end if;
  r := public.campaign_record_send(rk, 'Objet K', 'Corps ' || tk, 'whatsapp');
  if not (r->>'ok')::boolean then raise exception 'whatsapp: %', r; end if;
  -- Envoi manuel : lien de désinscription non exigé (D-40).
  r := public.campaign_record_send(rj, 'Objet J', 'Corps sans lien', 'email');
  if not (r->>'ok')::boolean then raise exception 'email: %', r; end if;
  if (select string_agg(channel || ':' || mode || ':' || status || ':' || to_email, ',' order by channel) from public.email_messages where campaign_id = c)
     <> 'email:manuel:envoye:j@garage-j.example,whatsapp:manuel:envoye:+33798765432' then raise exception 'messages'; end if;
  if (select count(*) from public.interactions where company_id = '77777777-0000-0000-0000-00000000000a' and kind = 'email_envoye' and content like 'Campagne « Voyage », étape 1/2 (e-mail)%') <> 1 then raise exception 'historique J'; end if;
  if (select count(*) from public.interactions where company_id = '77777777-0000-0000-0000-00000000000b' and kind = 'sms_manuel') <> 1 then raise exception 'historique K'; end if;
  if (select next_due_at::date - now()::date from public.campaign_recipients where id = rj) <> 7 then raise exception 'relance J7'; end if;
  begin perform public.campaign_simulate_time(c, 7); raise exception 'temps simulé en réel';
  exception when others then if sqlerrm = 'temps simulé en réel' then raise; end if; end;
end $$;
reset role;
insert into pg_temp.ids select 'tokJ', unsubscribe_token from public.campaign_recipients where company_id = '77777777-0000-0000-0000-00000000000a';
insert into pg_temp.ids select 'tokK', unsubscribe_token from public.campaign_recipients where company_id = '77777777-0000-0000-0000-00000000000b';

-- Désinscription réelle (anon) : J par adresse, K (WhatsApp seul) par SIREN.
set role anon;
reset request.jwt.claim.sub;
do $$ begin
  if public.unsubscribe((select v from pg_temp.ids where k = 'tokJ')) <> 'ok' then raise exception 'désinscription J'; end if;
  if public.unsubscribe((select v from pg_temp.ids where k = 'tokJ')) <> 'deja' then raise exception 'J x2'; end if;
  if public.unsubscribe((select v from pg_temp.ids where k = 'tokK')) <> 'ok' then raise exception 'désinscription K'; end if;
end $$;
do $$ begin
  perform 1 from public.suppression_list; raise exception 'anon lit les exclusions';
exception when insufficient_privilege then null; end $$;
reset role;
do $$ begin
  if not exists (select 1 from public.suppression_list where kind = 'email' and value = 'j@garage-j.example') then raise exception 'exclusion J'; end if;
  if not exists (select 1 from public.suppression_list where kind = 'siren' and value = '000777002') then raise exception 'exclusion K'; end if;
  if exists (select 1 from public.campaign_recipients where company_id in ('77777777-0000-0000-0000-00000000000a','77777777-0000-0000-0000-00000000000b') and state = 'actif') then
    raise exception 'séquences non arrêtées'; end if;
end $$;
select 'S05 bis envoi manuel : 4 groupes OK';
