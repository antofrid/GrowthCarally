# Avancement

## État au 17/12/2026 — Session S07 : envois Gmail notés automatiquement

### Demande d'Antonio (17/12)
- Que les e-mails envoyés depuis Gmail aux prospects soient notés sur leur fiche sans rien faire, et si possible leurs réponses (option « lecture des mails envoyés », D-47).

### Réalisé
- Migration `20261224000001_s07_gmail.sql` : `mail_log` (rejouable, un message par fiche), `sync_runs.kind = 'gmail'`, `settings.gmail_sync` (position), fonctions service_role `gmail_known_addresses`, `gmail_sync_start`, `gmail_record`, `gmail_sync_finish`.
- `collector/gmail.ts` (dépendance `imapflow`) + `.github/workflows/gmail.yml` (toutes les 2 h, 8 h–20 h, tous les jours ; lancement manuel avec option « essai » sans écriture). Dossier « Tous les messages » ouvert en **lecture seule** ; seuls les échanges avec une adresse connue d'un prospect sortent du script.
- Envoi vers un prospect : étape due d'une campagne « Envoi manuel » → comptée comme « J'ai envoyé » (relance planifiée) ; déjà noté dans les 24 h → rien ; sinon ligne « E-mail envoyé » dans l'historique. Statut « À qualifier » / « À contacter » / vide → « Contacté ».
- Réponse d'un prospect → « E-mail reçu » avec un court extrait, séquences arrêtées ; réponse automatique (absence) → historique seulement.
- Paramètres : carte « Lecture Gmail » (dernière lecture, compteurs, erreur).

### Tests
- `npm run typecheck` OK ; `npm test` 93/93 (dont 7 lecture Gmail) ; `npm run build` OK.
- `npm run test:sql` : tous les groupes + `gmail_test.sql` (droits membre/anon, adresses connues sans fiches archivées, étape de campagne + J7 + « Contacté », statut « Intéressé » conservé, rejeu sans doublon, déjà noté, réponse automatique, réponse → séquence arrêtée, lot invalide refusé, position non avancée en essai).
- Essai de bout en bout local : serveur IMAP fictif façon Gmail (hoodiecrow, dossier `\All`, X-GM-EXT-1) + faux PostgREST : 5 messages lus, 3 retenus (envoi, réponse avec extrait décodé, absence), messages personnels non transmis ; 2e passage : 0 relu ; mauvais mot de passe : erreur claire, passage noté en erreur.
- Playwright iPhone 13 (démo) : carte « Lecture Gmail » affichée, 0 erreur console.
- **Non testé** : vraie boîte Gmail (imap.gmail.com inaccessible depuis le cloud) et vraie base.

### Actions manuelles (Antonio), dans l'ordre
1. Fusionner la PR.
2. SQL Editor du projet **GrowthCarally** (https://supabase.com/dashboard/project/pzzarjgqxfklxonmjflg/sql/new) : bloc court ci-dessous → Run. Attendu : `S07 OK`.
3. Mot de passe d'application Google (compte fribev.dev, validation en 2 étapes requise) : https://myaccount.google.com/apppasswords → nom « Growth » → copier les 16 lettres.
4. GitHub → secrets (https://github.com/antofrid/GrowthCarally/settings/secrets/actions) : `GMAIL_USER` = l'adresse Gmail, `GMAIL_APP_PASSWORD` = les 16 lettres (sans espaces).
5. Essai : https://github.com/antofrid/GrowthCarally/actions/workflows/gmail.yml → Run workflow, cocher « Essai » → vérifier le compteur ; puis relancer sans cocher. Résultat visible dans https://growth.carally.fr/parametres (carte « Lecture Gmail ») et sur les fiches.

Bloc SQL (télécharge la migration figée sur le commit `a8b6577`) :
```sql
do $$ declare r record; begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261224000001') then raise notice 'S07 déjà appliquée'; return; end if;
  select status, content into r from extensions.http_get('https://raw.githubusercontent.com/antofrid/GrowthCarally/a8b6577f835e3d072aff29c97c23935e34479660/supabase/migrations/20261224000001_s07_gmail.sql');
  if r.status <> 200 or position('gmail_sync_finish' in r.content) = 0 then raise exception 'Téléchargement incomplet (%)', r.status; end if;
  execute r.content;
  insert into supabase_migrations.schema_migrations(version, name) values ('20261224000001', 's07_gmail');
end $$;
select 'S07 OK' from public.settings where key = 'gmail_sync';
```

### Problèmes restants
- Correspondance par adresse exacte seulement (une réponse depuis une autre adresse du garage n'est pas reconnue).
- Les rebonds (« Mail Delivery Subsystem ») ne sont pas encore lus.
- Si Antonio envoie depuis l'app Mail d'iPhone avec un autre compte que Gmail, l'envoi n'est pas vu.

### Prochaine étape
Vérifier le premier passage réel (carte « Lecture Gmail », fiches des prospects contactés). Ensuite : lecture des rebonds → liste d'exclusion.

### Prompt de reprise
« Session S07 bis CarAlly Growth. Lis CLAUDE.md puis docs/PROGRESS.md et docs/DECISIONS.md (D-47). Lecture Gmail livrée : migration 20261224000001, workflow gmail.yml, secrets GMAIL_USER / GMAIL_APP_PASSWORD. Vérifie d'abord le dernier passage (sync_runs kind gmail) et mail_log. Aucun e-mail envoyé, aucune modification de la boîte. Rappel : migrations appliquées à la main par un court bloc http_get figé sur un commit. »

## Historique — Session S06 (envoi automatique éteint) + collecte 92

### Demandes et décisions d'Antonio (16/12)
- Ajouter les garages et professionnels du **92** : accord (D-41). Essai à blanc dans Actions (run 49835872664, aucune écriture) : **6 888 fiches** (réparateurs 2 924, professionnels 3 964) ; le 92 ajoute ~2 800 fiches. Totaux API 92 : 45.20A = 1 160, 49.41A = 1 165, 49.41B = 1 227.
- Envoi automatique par un **compte Brevo séparé** (D-42) ; Antonio a créé le compte le 16/12 et configure le domaine.

### Réalisé
- Collecte 78 + 92 (`collector/config.ts` : `DEPARTMENTS`, requêtes par département, zone OSM `FR-(78|92)`), import CSV et écrans.
- **Bug corrigé** : depuis D-40, en envoi manuel, « Ouvrir dans Mail / WhatsApp » et « J'ai envoyé » restaient grisés (l'aperçu exigeait encore le lien de désinscription).
- Migration `20261221000001_s06_envoi_auto.sql` : file d'envoi (`a_envoyer`, `en_cours`, `envoye`, `erreur`, `annule`), paramètre `auto_send` **éteint**, campagne automatique réservée à l'admin, `campaign_record_send` (mise en file, lien obligatoire, e-mail seulement), `auto_send_cancel` (membres), `auto_send_claim` / `auto_send_done` / `auto_send_event` (service_role seulement) (D-43).
- `collector/envoi.ts` + `.github/workflows/envoi.yml` (toutes les 30 min, 8 h–18 h en semaine) : rien sans `BREVO_API_KEY` ; API Brevo `POST /v3/smtp/email` (depuis D-44 : texte simple seulement, sans en-tête `List-Unsubscribe` ni étiquette) ; lecture des événements Brevo (rebonds, invalides, bloqués, spam, désinscriptions) → exclusions.
- Écrans : mode « Envoi automatique (Brevo) » à la création (admin), bannière et état de l'interrupteur sur la campagne, « Valider et mettre en file d'envoi », statut des messages et « Retirer de la file » ; Paramètres → carte « Envoi automatique (Brevo) » (allumer/éteindre avec confirmation, plafonds, plage horaire, adresses de test).

### Tests
- `npm run typecheck` OK ; `npm test` 85/85 (dont 4 envoi Brevo sans réseau, 1 file démo, 2 collecte 78/92).
- `npm run test:sql` : tous les groupes + `envoi_auto_test.sql` (4 groupes : création auto réservée à l'admin, lien obligatoire, mise en file sans historique, script interdit aux membres, membre ne peut pas allumer, éteint → rien, liste de test, double réservation impossible, envoyé → historique, rejeu sans effet, rebond → exclusion, 3 essais puis erreur, rendu sans essai, pause, exclusion entre-temps → annulé, `en_cours` abandonné → erreur, plafond horaire, plage horaire).
- Playwright iPhone 13 (démo) : campagne automatique créée, 7 ajoutées, validation → « mis en file », « Retirer de la file », Paramètres → allumé en mode essai ; envoi manuel : boutons de nouveau actifs ; 0 erreur console.
- **Non testé** : envoi réel par Brevo (aucune clé ici, aucun e-mail envoyé), base réelle (migration à appliquer).

### Actions manuelles (Antonio), dans l'ordre
1. Fusionner la PR.
2. SQL Editor du projet **GrowthCarally** (https://supabase.com/dashboard/project/pzzarjgqxfklxonmjflg/sql/new) : coller le bloc court ci-dessous → Run.
3. Brevo (compte Growth) : domaine carally.fr « Authenticated » (https://app.brevo.com/senders/domain/list), expéditeur contact@carally.fr validé, clé API v3 (https://app.brevo.com/settings/keys/api).
4. GitHub → secret **`BREVO_API_KEY`** : https://github.com/antofrid/GrowthCarally/settings/secrets/actions
5. Essai vers soi : créer une fiche avec sa propre adresse (https://growth.carally.fr/prospects), campagne « Envoi automatique » (https://growth.carally.fr/campagnes), l'ajouter, activer, « Valider et mettre en file d'envoi » ; Paramètres (https://growth.carally.fr/parametres) → adresses de test = son adresse → « Allumer l'envoi » ; GitHub → Actions → « Envoi e-mails » → Run workflow (https://github.com/antofrid/GrowthCarally/actions/workflows/envoi.yml), entre 9 h et 18 h en semaine.
6. Vérifier la réception (boîte de réception, pas « Spam »), puis seulement après validation : vider la liste de test.

Bloc SQL (télécharge la migration figée sur le commit `55cd749`) :
```sql
do $$ declare r record; begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261221000001') then raise notice 'S06 déjà appliquée'; return; end if;
  select status, content into r from extensions.http_get('https://raw.githubusercontent.com/antofrid/GrowthCarally/55cd7495a42959bd7b529e9decba83fc3233af46/supabase/migrations/20261221000001_s06_envoi_auto.sql');
  if r.status <> 200 or position('auto_send_event' in r.content) = 0 then raise exception 'Téléchargement incomplet (%)', r.status; end if;
  execute r.content;
  insert into supabase_migrations.schema_migrations(version, name) values ('20261221000001', 's06_envoi_auto');
end $$;
select value->>'enabled' as envoi_auto_allume from public.settings where key = 'auto_send';
```
Résultat attendu : `false`.

### Suite le 16/12 (D-44)
- Essai réel vers Antonio : reçu, mais classé dans « Promotions ». Passage au texte simple, sans en-tête de désinscription (D-44).
- D-45 : plus aucun moyen de désinscription en envoi automatique (choix d'Antonio). Migration `20261222000001_s06b_sans_lien_auto.sql`, bloc à lancer :
```sql
do $$ declare r record; begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261222000001') then raise notice 'S06 bis déjà appliquée'; return; end if;
  select status, content into r from extensions.http_get('https://raw.githubusercontent.com/antofrid/GrowthCarally/f5840d02d46af1ae1aa4e2301010ca1c86b9bfcf/supabase/migrations/20261222000001_s06b_sans_lien_auto.sql');
  if r.status <> 200 or position('D-45' in r.content) = 0 then raise exception 'Téléchargement incomplet (%)', r.status; end if;
  execute r.content;
  insert into supabase_migrations.schema_migrations(version, name) values ('20261222000001', 's06b_sans_lien_auto');
end $$;
select version from supabase_migrations.schema_migrations where version = '20261222000001';
```
- 2e essai : toujours « Promotions ». D-46 : signature « Thomas – CarAlly », modèles sans gras, accroche du J0 réparateurs retirée (migration `20261223000001_signature_thomas.sql`, bloc court collé directement).
- Nouvel essai à faire, puis regarder dans quel onglet il arrive.

### Prochaine étape
Au retour (10/01) : essai vers soi, puis grande campagne en envoi automatique (78 + 92 après import), suivi des rebonds et désinscriptions. Collecte réelle 78 + 92 : Actions → Collecte → Run workflow (write), puis aperçu et import.

### Prompt de reprise
« Session S06 bis CarAlly Growth. Lis CLAUDE.md puis docs/PROGRESS.md et docs/DECISIONS.md (D-41 à D-43). S06 livrée éteinte : file d'envoi, compte Brevo séparé, workflow envoi.yml, interrupteur auto_send. Vérifie d'abord que la migration 20261221000001 est appliquée, que le secret BREVO_API_KEY existe et le résultat de l'essai vers Antonio (email_messages mode reel). Aucun envoi à des prospects sans son accord écrit. Rappel : migrations appliquées à la main par un court bloc http_get figé sur un commit. »

## Historique — Session S05 bis (envoi manuel assisté)

### Demande et décisions d'Antonio (16/12)
- Envoyer, pendant son voyage du 22/12 au 10/01, à des entreprises qu'il connaît autour de lui, puis automatiser à son retour. Choix : **envoi manuel assisté** (D-37).
- Nouveaux textes des 6 modèles ; offre de lancement « commissions offertes à tous les réparateurs, sans limite de réservations, sans date de fin » dans les 3 mails réparateurs, avec un lien vers https://carally.fr/reparateurs ; signature « L'équipe CarAlly » (`supabase/manual/modeles-2026-12-16.sql`, à lancer par Antonio).
- CarAlly (lecture seule) : l'interrupteur « commissions offertes à tous » existe (D-070, `/admin/commissions-offertes`) et a été activé en production le 12/12 selon le journal de CarAlly. Le parcours de réservation suit (confirmation sans paiement, e-mail adapté). **Incohérence signalée** : la page `/reparateurs` et les questions R4/R9 de la FAQ disent « réglez la commission par carte » ; Antonio choisit de **laisser comme ça** (aucune modification de CarAlly).
- Correction : carally.fr n'a pas de boîte OVH (`contact@` est une redirection vers Gmail ; CarAlly envoie par Brevo). L'envoi automatique futur passera plutôt par Brevo (D-36 corrigée).

### Réalisé
- Migration `20261219000001_s05b_envoi_manuel.sql` : `campaigns.manual` (mode figé à la création, contrainte `campaigns_no_auto_send` : simulation ou manuel, jamais automatique) ; destinataire joignable par e-mail **ou** portable (`fr_mobile`, format 336…/337…) ; `email_messages.channel` (email, whatsapp) et mode `manuel` ; `campaign_record_send(…, p_channel)` : en manuel, message `envoye` et ligne dans l'historique de la fiche (`email_envoye` ou `sms_manuel`) ; désinscription d'un destinataire WhatsApp seul → exclusion par SIREN.
- Écrans : choix « Simulation » ou « Envoi manuel » à la création ; en envoi manuel, « Ouvrir dans Mail » (mailto prérempli), « Ouvrir dans WhatsApp » (wa.me prérempli), « Copier le texte », puis « J'ai envoyé l'e-mail / sur WhatsApp » ; coordonnées (e-mail, WhatsApp) dans la liste ; relances J7/J15 dans « À valider ».
- Démo : portables fictifs (tranche 06 39 98 réservée à la fiction par l'ARCEP).

### Tests
- `npm run typecheck` OK ; `npm test` 78/78 ; `npm run build` OK ; `npm run test:sql` : tous les groupes + `envoi_manuel_test.sql` (4 groupes : `fr_mobile`, refus de l'envoi automatique, mode figé, ajout e-mail/portable, WhatsApp sans e-mail, historique, J7, temps simulé refusé, désinscription réelle par adresse et par SIREN, anon sans lecture).
- Playwright iPhone 13, mode démo : création « Envoi manuel », ajout (7 ajoutées), activation, lien WhatsApp et lien Mail préremplis, « J'ai envoyé sur WhatsApp » enregistré ; 0 erreur console.
- Non testé : ouverture réelle de Mail/WhatsApp sur l'iPhone d'Antonio, base réelle (migration à appliquer).

### Actions manuelles (Antonio)
1. Fusionner la PR, puis lancer le court bloc fourni dans le fil (SQL Editor de **GrowthCarally**) : migration S05 bis + enregistrement dans `supabase_migrations.schema_migrations`.
2. Lancer le bloc des nouveaux textes (`modeles-2026-12-16.sql`) s'il ne l'a pas déjà fait.
3. Créer une campagne « Envoi manuel » sur https://growth.carally.fr/campagnes, ajouter les entreprises connues depuis https://growth.carally.fr/prospects, l'activer, faire un premier envoi vers lui-même pour vérifier.

### Prochaine étape
Retour le 10/01 : envoi automatique par Brevo (accord écrit requis), lecture des réponses, grande campagne.

### Prompt de reprise
« Session S06 CarAlly Growth. Lis CLAUDE.md puis docs/PROGRESS.md et docs/DECISIONS.md. S05 bis livrée : envoi manuel assisté (migration s05b_envoi_manuel, D-37). Vérifie d'abord les envois manuels faits pendant le voyage (email_messages mode manuel) et les réponses notées. Ensuite, et seulement avec l'accord écrit d'Antonio : envoi automatique par Brevo (carally.fr déjà authentifié SPF/DKIM/DMARC chez Brevo pour CarAlly ; expéditeur dédié à la prospection), plafond, désinscription en un clic. Rappel : toute migration doit être appliquée à la main dans le SQL Editor du projet GrowthCarally ; depuis l'iPhone, fournir un court bloc qui télécharge le SQL depuis GitHub avec l'extension http. »

## Historique — Session S05 (campagnes e-mail en simulation)

### Constaté avant la session
- Synchro CarAlly réelle réussie le 15/12 (2 comptes lus, 0 rapproché) ; non revérifiée depuis le cloud (pas d'accès à la base).
- **Pas de Google Workspace** sur carally.fr : la messagerie est chez **OVH** (réponse d'Antonio, 15/12). Gmail OAuth abandonné → envoi par SMTP OVH et lecture des réponses par IMAP (D-36).

### Réalisé
- **Base** (migration `20261218000001_s05_campagnes.sql`) : `email_templates`, `campaigns` (séquence J0/J7/J15 en jsonb, état, plafond, signature, lien d'inscription), `campaign_recipients`, `email_messages`, `suppression_list` ; 6 modèles de départ (3 réparateurs, 3 professionnels) à relire. Contrainte `campaigns_simulation_only` : **aucun envoi réel possible** (D-32).
- Fonctions : `campaign_add_recipients` (choix de l'adresse, motifs d'écart), `campaign_record_send` (niveau 1 : campagne active, étape due, exclusions, statut, plafond du jour à l'heure de Paris, lien de désinscription présent), `campaign_simulate_time`, `unsubscribe` (publique, sans donnée renvoyée). Déclencheurs : statut « stops_campaigns » (dont la synchro CarAlly), archivage et nouvelle exclusion arrêtent les séquences (D-33, D-34).
- **Écrans** : menu Campagnes (campagnes, modèles = bibliothèque, exclusions) ; page campagne : activer / arrêt immédiat / terminer, réglages et séquence, file « À valider » avec aperçu modifiable et « Valider (simulation, aucun envoi) », « A répondu », « Arrêter », « Retirer », « Simuler +7 jours », messages enregistrés. Prospects : action groupée « Ajouter à une campagne ». Fiche : carte Campagnes. Page publique `/desinscription?t=…` (bouton de confirmation ; lien de simulation = rien enregistré) (D-35).
- Pied de message ajouté d'office : signature, origine des données (sources publiques), lien de désinscription.

### Tests effectués et résultats
- `npm run typecheck` OK ; `npm test` 76/76 (dont 10 campagnes : rendu, variables, adresses, exclusions, séquence, minuit à Paris, parcours démo complet, plafond) ; `npm run build` OK.
- `npm run test:sql` : groupes existants + `campagnes_test.sql` (6 groupes : intrus, motifs d'écart, ajout direct refusé, campagne réelle refusée, brouillon/pause refusés, lien obligatoire, J0 → J7, plafond, aucune interaction en simulation, arrêt par statut et par exclusion, retrait impossible après envoi, désinscription anon simulation/réelle/déjà, admin seul retire une exclusion).
- Playwright mode démo, bureau + iPhone 13 : création, ajout depuis Prospects (5 ajoutées, 2 statut, 5 sans e-mail), activation, 2 validations, +7 jours, exclusion de domaine → 5 arrêtés, modèle, page de désinscription ; 0 erreur console.
- **Non testé** sur la vraie base (pas d'accès depuis le cloud) : à vérifier par Antonio après la migration.

### Problèmes restants
- Envoi réel, détection des réponses et des rebonds : non faits (S06, accord requis).
- Le plafond du jour compte tous les messages enregistrés (simulation comprise).
- Modifier la séquence d'une campagne en cours ne recalcule pas les dates déjà planifiées.
- Validation juridique (Q-03) toujours recommandée avant le premier envoi réel.

### Application en production (15/12/2026)
- PR #12 fusionnée. Sur iPhone, le collage du fichier de 24 Ko a été **tronqué deux fois** (fin, puis début perdus ; requête refusée en entier, rien d'appliqué).
- Méthode retenue : extension Supabase `http` activée sur GrowthCarally ; un court bloc `do $$ … $$` télécharge les morceaux `supabase/manual/s05/1…5` (lien raw GitHub figé sur un commit) avec `extensions.http_get` et les exécute seulement s'ils manquent, le tout annulé en cas d'erreur. Résultat confirmé par Antonio : 6 modèles, migration enregistrée dans `supabase_migrations.schema_migrations`.
- **Pour les prochaines migrations** : même méthode (fichier ou morceaux sur GitHub, bloc court à coller), plutôt qu'un long collage depuis l'iPhone.

### Actions manuelles (Antonio), dans l'ordre
1. ~~Fusionner la PR~~ et ~~appliquer la migration~~ : fait.
3. growth.carally.fr → Campagnes → Modèles : relire et adapter les 6 textes.
4. Créer une campagne test, ajouter quelques fiches depuis Prospects, l'activer, valider 2 ou 3 messages (simulation).
5. Pour préparer S06 (envoi réel) : indiquer l'offre e-mail OVH (MX Plan, Email Pro ou Exchange), l'adresse d'envoi @carally.fr, et vérifier dans l'espace client OVH que DKIM est activé pour carally.fr.

### Prochaine étape
S06 : envoi réel par SMTP OVH depuis GitHub Actions (file `a_envoyer`, secrets `SMTP_USER` / `SMTP_PASSWORD`, en-tête `List-Unsubscribe`), lecture IMAP des réponses et rebonds, SPF/DKIM/DMARC ; **seulement après accord écrit d'Antonio**, d'abord vers une adresse de test à lui.

### Prompt de reprise
« Session S06 CarAlly Growth. Lis CLAUDE.md puis docs/PROGRESS.md et docs/DECISIONS.md. S05 livrée : campagnes e-mail en simulation (migration s05_campagnes, contrainte campaigns_simulation_only, écrans Campagnes, /desinscription, D-32 à D-36). Vérifie d'abord que la migration est appliquée et qu'une campagne test a été validée en simulation. Pas de Google Workspace : messagerie OVH. Ensuite, et seulement avec l'accord écrit d'Antonio : envoi réel par SMTP OVH depuis GitHub Actions + lecture IMAP des réponses, premier essai vers une adresse d'Antonio. Rappel : toute migration doit être appliquée à la main dans le SQL Editor du projet GrowthCarally (vérifier le sélecteur de projet) puis enregistrée dans supabase_migrations.schema_migrations ; depuis l'iPhone, fournir un court bloc qui télécharge le SQL depuis GitHub avec l'extension http (voir « Application en production » S05). »

## Historique — Session S04 (synchro CarAlly en lecture seule)

### Réalisé
- **Côté CarAlly (à appliquer par Antonio, choix du 15/12)** : `carally-side/growth_export.sql` crée un schéma `growth` non exposé, la vue `growth.growth_export` (SIRET, département, dates, vérification, suspension, capacités, compteurs ; aucune donnée personnelle) et le rôle `growth_reader` (SELECT sur la vue seulement, lecture seule forcée, 2 connexions, 10 s) avec un mot de passe aléatoire affiché une fois. Aucune table ni donnée CarAlly modifiée. Retour arrière : `carally-side/retour-arriere.sql`. Lecture du dépôt CarAlly limitée aux migrations (V-04).
- **Base Growth** (migration `20261217000001_s04_carally.sql`) : `carally_accounts` (miroir + rapprochement), `sync_runs`, `apply_carally_sync` (service_role), `decide_carally_match` (membres), `carally_apply_effects`, paramètre `carally_sync` (D-27 à D-29).
- **Synchro** `collector/carally.ts` + `.github/workflows/synchro-carally.yml` : 3 fois par jour (8 h, 13 h, 18 h, D-31), incrémentale, disjoncteur, lancement manuel (option passage complet). Sans secret `CARALLY_DB_URL` : ne fait rien.
- **Écran CarAlly** (menu) : dernière synchro, filtres (rapprochés, à vérifier, sans fiche, actifs), valider / rejeter / lier à une fiche, historique des synchros ; en démo, bouton « Simuler une synchro ». Fiche : badge « Inscrit sur CarAlly le … » ou « rapprochement à vérifier ».
- Reporté (D-30) : liens d'invitation, QR codes, paramètre `ref` à l'inscription CarAlly.

### Tests effectués et résultats
- `npm run typecheck` OK ; `npm test` 66/66 (dont 5 synchro : colonnes filtrées, curseur, pagination, plafond ; 4 rapprochement + synchro simulée) ; `npm run build` OK.
- `npm run test:sql` : groupes existants + `carally_sync_test.sql` (5 groupes : SIRET → inscrit, SIREN → à vérifier sans toucher au statut, « Ne plus contacter » intact, correction manuelle non écrasée, activation unique, droits membre/intrus, validation, liaison manuelle conservée, rejet conservé) + script CarAlly sur une copie minimale fictive des tables CarAlly (vue, rejouable, `growth_reader` refusé sur `organizations` et `service_requests`, `authenticated` refusé sur la vue, retour arrière).
- Lecture réelle par `psql` avec le rôle `growth_reader` sur Postgres local : pagination OK, `CREATE TABLE` refusé (lecture seule), `organizations` refusée.
- Playwright mode démo, bureau + iPhone 13 : synchro simulée, validation d'un « à vérifier », recherche de fiche à lier, badge sur la fiche ; 0 erreur console.
- **Synchro réelle réussie** (15/12/2026, 21 h 35, lancement manuel, passage complet) : connexion au pooler CarAlly avec `growth_reader`, 2 comptes lus, écrits dans Growth ; 0 rapproché (aucun SIRET/SIREN commun avec les prospects du 78).

### Problèmes restants
- Quota GitHub Actions épuisé le 15/12 (partagé avec CarAlly) : **dépôt GrowthCarally passé en public** par Antonio (minutes gratuites illimitées), consommation réduite (D-31). Le mot de passe `growth_reader` a été changé après avoir été exposé dans la conversation.
- Suppressions de comptes côté CarAlly non détectées (incrémental) : un passage complet manuel les remet à jour sans les supprimer.
- Comptes CarAlly de test éventuels : visibles dans l'écran, à rejeter à la main.
- Le schéma `growth` ajouté à la main n'est pas dans les migrations du dépôt CarAlly : à y reporter plus tard (accord requis), sinon un `supabase db diff` côté CarAlly le signalera comme écart.

### Actions manuelles (Antonio), dans l'ordre
1. Fusionner la PR.
2. Supabase → **vérifier que le sélecteur de projet affiche GrowthCarally** (`pzzarjgqxfklxonmjflg`) → SQL Editor → coller `supabase/migrations/20261217000001_s04_carally.sql` → Run ; puis `insert into supabase_migrations.schema_migrations(version, name) values ('20261217000001', 's04_carally');`
3. Supabase → **projet CarAlly de production** (`hworkqhsgmmmtaqmidlc`) → SQL Editor → coller `carally-side/growth_export.sql` → Run. Copier la valeur `carally_db_url` affichée ; remplacer `HOTE` par le serveur de Connect → « Session pooler » (ex. `aws-0-eu-west-3.pooler.supabase.com`).
4. GitHub GrowthCarally → Settings → Secrets and variables → Actions → New repository secret `CARALLY_DB_URL` = cette valeur (jamais dans Vercel).
5. GitHub → Actions → « Synchro CarAlly » → Run workflow (cocher « passage complet »), puis écran CarAlly : contrôler les « à vérifier ».

### Prochaine étape
S05 : Gmail OAuth, modèles, brouillons, séquences, simulation (aucun envoi réel sans accord) ; les statuts « Inscrit / Actif » arrêtent les campagnes (`stops_campaigns`).

### Prompt de reprise
« Session S05 CarAlly Growth. Lis CLAUDE.md puis docs/PROGRESS.md et docs/DECISIONS.md. S04 livrée : synchro CarAlly en lecture seule (carally-side/growth_export.sql appliqué par Antonio, collector/carally.ts, workflow synchro-carally.yml, migration s04_carally, écran CarAlly, D-27 à D-30). Vérifie d'abord la dernière synchro réelle (sync_runs) et les comptes « à vérifier ». Ensuite : campagnes e-mail en simulation (Gmail OAuth, V-05 adresse @carally.fr). Rappel : toute migration doit être appliquée à la main dans le SQL Editor du projet GrowthCarally (vérifier le sélecteur de projet) puis enregistrée dans supabase_migrations.schema_migrations. »

## Historique — Session S03 bis (notation, vues, actions groupées) : PR #8

### Constaté en production avant la session
- Migrations S01 et S02 appliquées **à la main** dans le SQL Editor du projet GrowthCarally (`pzzarjgqxfklxonmjflg`), puis enregistrées dans `supabase_migrations.schema_migrations` : l'intégration GitHub de Supabase ne les applique pas.
- Import S02 réalisé : ~3 650 prospects du 78 au statut « À qualifier ».
- Enrichissement S03 réel importé : **122 fiches** complétées (téléphone, e-mail, site).

### Réalisé
- `src/lib/scoring.ts` : règles éditables (coordonnée connue, catégorie, tranche d'effectif INSEE, réseau, opposition, ancienneté, code postal), score = somme des règles actives vérifiées, détail par règle (D-24, D-25).
- Prospects : colonne Score (couleur fort/moyen/faible), tri (score, nom, ville, modifiés récemment), filtre « Score min. », **vues enregistrées** (enregistrer, mettre à jour, supprimer), **sélection + actions groupées** (statut, suivi, archiver/désarchiver, exporter la sélection) (D-26). Liste en cartes sur iPhone.
- Fiche : carte « Score » avec le détail des points ; tranche d'effectif lisible.
- Paramètres : éditeur « Règles du score » par segment (points, activer, renommer, supprimer, ajouter, règles par défaut) ; admin seulement.
- `saveSetting` passe en upsert (la clé `scoring_rules` n'existe pas en base au départ). **Aucune migration.**

### Tests effectués et résultats
- `npm run typecheck` OK ; `npm test` 57/57 (dont scoring, actions groupées et vues en démo, lots de 150 côté Supabase) ; `npm run build` OK.
- `npm run test:sql` : groupes existants + `scoring_test.sql` (upsert `scoring_rules` admin, refus membre, vue partagée, mise à jour groupée → 1 ligne d'historique par fiche).
- Playwright mode démo, bureau + iPhone 13 : tri par score, filtre + vue enregistrée rechargée, statut groupé sur 2 fiches, détail du score, modification d'une règle répercutée sur la liste ; 0 erreur console.
- **Non testé** sur la vraie base (pas d'accès depuis le cloud) : à vérifier par Antonio après fusion.

### Problèmes restants
- Le score n'est pas stocké en base (D-24) : suffisant pour trier/filtrer dans l'application, à revoir pour les campagnes (S05).
- Pas encore d'étiquettes (tags) ni de priorité dans les actions groupées.

### Actions manuelles (Antonio)
1. Fusionner la PR ; aucune migration à appliquer.
2. Paramètres → Règles du score : ajuster les points, puis « Enregistrer les règles » (sinon les règles par défaut s'appliquent).
3. Prospects : trier par score, filtrer, « Enregistrer la vue » (ex. « Garages à appeler » : avec téléphone, score ≥ 50).

### Prochaine étape
S04 : synchronisation CarAlly en lecture seule (Q-04 : vue `growth_export` + rôle dédié côté CarAlly, accord requis).

### Prompt de reprise
« Session S04 CarAlly Growth. Lis CLAUDE.md puis docs/PROGRESS.md et docs/DECISIONS.md. S03 bis livrée : score calculé dans le navigateur à partir de settings.scoring_rules (src/lib/scoring.ts, D-24/D-25), vues enregistrées et actions groupées (D-26), sans migration. Vérifie d'abord sur la vraie base qu'une vue s'enregistre et qu'une action groupée écrit l'historique. Ensuite : synchro CarAlly en lecture seule (Q-04, V-04 : lecture ciblée du schéma CarAlly, aucune modification sans accord). Rappel : toute migration doit être appliquée à la main dans le SQL Editor du projet GrowthCarally (vérifier le sélecteur de projet) puis enregistrée dans supabase_migrations.schema_migrations. »

## Historique — Session S03 (enrichissement des coordonnées) : PR #6

### Rappel S02 (constaté en production)
- L'intégration GitHub de Supabase **n'applique pas** les migrations (suite « queued », 0 exécution). S01 et S02 ont été appliquées **à la main** par Antonio dans le SQL Editor du projet **GrowthCarally** (`pzzarjgqxfklxonmjflg`, pas carally-production), puis enregistrées dans `supabase_migrations.schema_migrations`.
- 1re collecte réelle réussie (4 044 fiches) ; ~3 650 prospects du 78 importés au statut « À qualifier ». Réparateurs : téléphone 12 %, e-mail 4 %.

### Réalisé (S03)
- `collector/web.ts` + `collector/site.ts` : tâche « Enrichissement sites web » (sources `site`), règles D-22. Cibles = établissements du CRM à qui il manque téléphone, e-mail ou site. Seuls les champs vides sont proposés, dans l'aperçu ; import manuel (verrou respecté).
- **Aucune migration** (réutilise `collection_results` et `import_collection_results`).
- Workflow : push `claude/**` = essai à blanc (réparateurs, cibles issues d'une collecte en mémoire) ; push `main` modifiant `collector/` = enrichissement réel ; lancement manuel avec « site » ; délai 55 min (budget 40 min).
- Écran Collecte : carte « Compléter les coordonnées », méthode et lien du site dans l'aperçu, badge « à vérifier » pour nom + code postal. Prospects : filtre « Coordonnées » et liens ☎/@ cliquables sur téléphone. Fiche : liens tel:/mailto:/site et « Rechercher ses coordonnées sur le web » (recherche manuelle).

### Tests effectués et résultats
- Essai à blanc n°1 dans Actions (1 828 réparateurs, 12 min, 4 062 pages, 6 598 DNS, 77 refus robots.txt) : sites lus connus 107, trouvés par SIREN 53, par nom + CP 37, 671 domaines rejetés. **Téléphone 12 % → 17 %, e-mail 4 % → 8 %, site 8 % → 13 %** (94 tél., 84 e-mails dont 25 messagerie perso).
- Essai n°2 (variantes « garage-nom » / « nom-auto », confirmation nom + commune ; 13 min, 4 149 pages, 8 095 DNS) : 123 fiches complétées (97 tél., 87 e-mails dont 27 perso, 96 sites ; SIREN 53, nom + CP 43). Gain marginal : **téléphone 12 % → 17 %, e-mail 4 % → 8 %** reste le plafond de la méthode.
- `npm run typecheck` OK ; `npm test` (dont 13 tests web : extraction, robots.txt, confirmation) ; `npm run test:sql` + groupe enrichissement (SIRET, OSM seul, provenance, aucune fiche créée).
- Playwright mode démo, bureau + iPhone 13 : demande, aperçu, import, filtre, liens ; 0 erreur console.

### Problèmes restants
- Plafond de la méthode : la majorité des petits garages n'ont pas de site trouvable par leur nom. Le reste se complète à la main (lien de recherche sur la fiche) ou par import CSV.
- Fiches « nom + code postal » : à contrôler avant import (badge).
- Scoring, vues enregistrées, actions groupées : non traités.

### Actions manuelles (Antonio)
1. Après fusion, l'enrichissement réel part tout seul (environ 15 min) : écran Collecte → « Enrichissement sites web » → Voir l'aperçu → contrôler les « à vérifier » → Importer.
2. Pas de migration à appliquer pour S03.

### Prochaine étape (alors)
S03 bis : scoring, vues enregistrées, actions groupées (fait, voir plus haut).

### Prompt de reprise
« Session S03 bis CarAlly Growth. Lis CLAUDE.md puis docs/PROGRESS.md et docs/DECISIONS.md. S03 livrée : enrichissement des coordonnées par les sites web (collector/web.ts, site.ts, D-22), sans migration. Vérifie le dernier enrichissement réel (collection_jobs, sources site) et l'import. Ensuite : scoring par règles éditables, vues enregistrées, actions groupées. Rappel : toute migration doit être appliquée à la main dans le SQL Editor du projet GrowthCarally puis enregistrée dans supabase_migrations.schema_migrations. »

## Historique — Session S02 (collecte)

S01 est en production (growth.carally.fr, Vercel Pro ; Supabase Free `pzzarjgqxfklxonmjflg`, migrations déployées par l'intégration GitHub sur `main`).

### Réalisé (S02)
- **Collecteur** `collector/` (TypeScript exécuté directement par Node 22, aucune dépendance ajoutée hors `@types/node`) :
  - SIRENE (API Recherche d'entreprises) : 8 requêtes réparateurs (NAF 45.20A/B + mots-clés) et 13 requêtes professionnels plafonnées, 78 uniquement, ≤ 4 appels/s, établissements ouverts seulement, valeurs « [ND] » masquées, opposition détectée (`opposition_diffusion_commerciale`).
  - OpenStreetMap (Overpass, 3 serveurs de secours) : `shop=car_repair|tyres`, `craft=car_repair|panel_beater|car_painter` ; téléphone, e-mail, site, horaires.
  - Rapprochement OSM ↔ SIRENE, classification par règles, exclusions probables, étiquette réseau, compteurs agrégés.
- **Workflow** `.github/workflows/collecte.yml` : essai à blanc sur push `claude/**` (sans secrets), passages planifiés 7 h / 13 h (traite la tâche « en attente »), lancement manuel (Actions → Collecte → Run workflow).
- **Base** (migration `20261216000001_s02_collecte.sql`) : tâches, aperçu avant import, propositions sur champs verrouillés, quotas, journaux, purge 30/90 jours ; import SQL qui respecte le verrou manuel et n'efface jamais avec une valeur nulle.
- **Écran Collecte** : demander/annuler une collecte, historique, aperçu filtrable (statut, type, hors cible, recherche), sélection, import / ignorer, import CSV avec correspondance des colonnes, propositions accepter/refuser, attribution des sources. Liste Prospects : chargement jusqu'à 10 000 fiches, affichage par 500.
- Mode démo : collecte fictive (5 fiches) pour tester l'écran.

### Tests effectués et résultats
- **Essai à blanc réel dans GitHub Actions** (15/12, 2 min, 183 appels) : **4 044 fiches** (1 902 réparateurs, 2 142 professionnels) ; 74 hors cible probables ; **1 121 avec opposition** (~28 %) ; 120 réseaux. OSM : 347 objets, rapprochés par SIRET 64, nom+proximité 52, position seule 34, OSM seul 168. Réparateurs : **téléphone 12 %, e-mail 4 %, site 8 %**, présence OSM 17 %. Totaux API : 45.20A = 1 831 entreprises dans le 78.
- `npm run typecheck` OK ; `npm test` 31/31 (collecteur, import CSV, import démo avec verrou/proposition) ; `npm run test:sql` : 7 groupes RLS + 7 groupes collecte (import, verrou → proposition, acceptation, rapprochement OSM→SIRENE, CSV sans identifiant, intrus, anonyme, quotas en lecture seule).
- Parcours navigateur (Playwright, mode démo, bureau + mobile) : aperçu, import, CSV, demande de collecte, fiches visibles dans Prospects ; 0 erreur console.
- **Non testé** : l'écriture réelle dans Supabase (la migration S02 n'est appliquée qu'à la fusion sur `main`).

### Problèmes restants
- Coordonnées faibles (téléphone 12 %) : la lecture ciblée des sites web (S00 §5.4) reste à faire pour monter le taux.
- Rapprochement « position seule » à vérifier sur quelques fiches réelles.
- Professionnels : pilote plafonné (~200 par NAF) ; 49.32Z (5 172) et 53.20Z (6 376) dépassent largement le plafond.
- Synchro / scoring / doublons d'adresse : non traités.

### Actions manuelles (Antonio)
1. Relire et fusionner la PR S02 (la migration s'applique automatiquement sur Supabase).
2. La 1re collecte réelle part automatiquement à la fusion (push sur `main` modifiant `collector/`). Ensuite : écran Collecte → « Demander une collecte » (exécutée à 7 h ou 13 h), ou GitHub → Actions → Collecte → Run workflow (immédiat).
3. Écran Collecte → filtre « Échantillon à vérifier » (14 fiches choisies par type de règle) : contrôler, puis importer (règle 10 : valider avant toute extension au-delà du 78).

### Prochaine étape
Vérifier la 1re collecte réelle et l'import, puis S03 : enrichissement par lecture ciblée des sites (page contact / mentions légales), scoring par règles, vues enregistrées et actions groupées.

### Prompt de reprise
« Session S03 CarAlly Growth. Lis CLAUDE.md puis docs/PROGRESS.md et docs/DECISIONS.md. S02 livrée : collecte SIRENE + OSM du 78 dans GitHub Actions (collector/, .github/workflows/collecte.yml), aperçu avant import et import SQL avec verrou manuel (migration s02_collecte), écran Collecte avec import CSV. Vérifie d'abord la dernière collecte réelle (collection_jobs) et le résultat de l'import. Ensuite : enrichissement des coordonnées par lecture ciblée des sites web (≤ 2 pages, robots.txt, sans stocker le HTML), scoring par règles éditables, vues enregistrées. »
