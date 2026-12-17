# Modèle de données

> **S01 (15/12/2026)** : le périmètre CRM est implémenté dans `supabase/migrations/20261215000001_s01_crm.sql`
> (noms de colonnes en anglais, ex. `legal_name` = raison sociale, `opposition_prospection`, `manual_lock` = verrou manuel).
> Tables créées : `app_users`, `categories`, `commercial_statuses`, `settings`, `companies`, `establishments`,
> `establishment_categories`, `contacts`, `fleet_info`, `field_provenance`, `interactions`, `status_history`, `tasks`,
> `tags`, `company_tags`, `saved_views`, `audit_log`, `expenses`. Collecte, campagnes, invitations et CarAlly : sessions suivantes.
> Garanties en base : RLS (membres actifs de `app_users` seulement), paramètres modifiables par l'admin seul,
> historique des statuts écrit par déclencheur, verrou manuel protégé par déclencheur, `audit_log` en ajout seul.


Postgres (Supabase). Toutes les tables : `id uuid`, `created_at`, `updated_at`, `created_by`. RLS activée partout ; seuls les membres de `app_users` accèdent aux données.

## Référentiels administrables (modifiables depuis l'interface)
- `categories` (id, segment `repairer|fleet`, libellé, parent_id, actif, fusionnée_dans_id, règles de classification jsonb : NAF, codes métier, mots-clés)
- `commercial_statuses` (id, segment, libellé, ordre, est_final, arrête_campagnes bool)
- `sectors` → fusionné dans `categories` (segment `fleet`)
- `geo_zones` (id, type `commune|cp|departement|region|rayon|france`, code, libellé, géométrie/centre+rayon)
- `scoring_rules` (id, segment, critère, condition jsonb, points, actif)
- `settings` (clé/valeur : budget mensuel = 0, plafond e-mails/jour, niveau d'automatisation = 1, mode simulation = true, fréquence synchro)

## Cœur CRM
- `companies` (entreprise juridique) : siren unique, raison_sociale, nom_complet, nature_juridique, naf, naf_2025, tranche_effectif, categorie_entreprise, date_creation, etat_administratif, nb_etablissements, est_reseau, **opposition_prospection** bool, segment, statut_commercial_id, priorité, owner_id, score, score_détail jsonb, archived_at
- `establishments` : company_id, siret unique, nom_commercial, enseigne, adresse, cp, commune_insee, ville, departement, region, lat, lon, etat_administratif, diffusible bool, est_siege, téléphone, email, site_web, horaires, marques jsonb, prestations jsonb
- `establishment_categories` (establishment_id, category_id, confiance `verifie|declare|deduit`, source)
- `contacts` : company_id, establishment_id?, nom, fonction, email, téléphone, base_légale, opposition bool, source
- `fleet_info` (1-1 company) : nb_véhicules, types, fréquence_réparations, besoins, organisation_maintenance, prestataires, responsable_flotte, intérêt, probabilité_flotte (estimée, jamais présentée comme vérifiée)

## Provenance et qualité (règle « ne jamais inventer »)
- `field_provenance` : entity_type, entity_id, champ, valeur, source (`sirene|osm|site|import|manuel|carally`), url_source, niveau (`verifie|declare|estime|deduit|inconnu`), collecté_le, vérifié_le, **verrou_manuel** bool.
  La collecte n'écrase jamais un champ verrouillé ; elle crée une proposition à valider.

## Historique commercial
- `interactions` : company_id, contact_id?, type (email_envoyé, email_reçu, appel, rencontre, rdv, sms_manuel, document, invitation, note, objection, relance_prévue, inscription_détectée, activation_détectée), date, auteur_id, contenu court, campaign_id?
- `status_history` : company_id, ancien, nouveau, auteur_id, date
- `tasks` : company_id, type, échéance, assigné_à, faite_le
- `tags`, `company_tags`, `saved_views` (filtres jsonb)

## Collecte
> **S02 (15/12/2026)** : implémenté dans `supabase/migrations/20261216000001_s02_collecte.sql` : `collection_jobs`, `collection_results` (aperçu, payload jsonb avec provenance par champ), `field_proposals`, `api_usage`, `job_logs`, `establishments.osm_ref`, fonctions `import_collection_results`, `decide_field_proposal`, `purge_collection`. `source_cache` non créé (inutile : la collecte complète prend 2 min).
- `collection_jobs` : zone(s), catégories, sources, état (`brouillon|en_attente|en_cours|en_pause|annulée|terminée|erreur`), progression, curseur de reprise, compteurs, quotas consommés
- `collection_results` (aperçu avant import, purgé après import ou 30 jours)
- `source_cache` : clé de requête hachée, réponse réduite (champs utiles), expire_le (30 j)
- `api_usage` : source, jour, nb_appels, quota
- `job_logs` : niveau, message (purge 90 j)

## Campagnes (S05, migration `20261218000001_s05_campagnes.sql`)
- `email_templates` : segment (null = les deux), nom, objet, corps avec variables `{{entreprise}}`, `{{ville}}`, `{{salutation}}`, `{{expediteur}}`, `{{lien_inscription}}`, actif
- `campaigns` : nom, segment, `steps` jsonb `[{day, template_id}]` (≤ 6, J0 d'abord), état (`brouillon|active|en_pause|terminee`), `simulation` (**toujours vrai en S05**, contrainte), plafond/jour (null = paramètres), signature, lien d'inscription
- `campaign_recipients` : campagne, fiche, contact?, adresse retenue, `next_step`, `next_due_at`, état (`actif|termine|repondu|arrete`), raison d'arrêt, opposition (instantané), jeton de désinscription ; ajout uniquement par `campaign_add_recipients` ; les membres ne peuvent que passer à `repondu`/`arrete` ou retirer avant tout envoi
- `email_messages` : destinataire, étape, adresse, objet, corps, mode (`simulation|reel`), état (`simule|a_envoyer|envoye|erreur`), identifiants externes (S06) ; écrit uniquement par `campaign_record_send`, lecture seule
- **`suppression_list`** : email/domaine/siren, motif (désinscription, opposition, invalide, demande de suppression, manuel), note, date — jamais purgée automatiquement ; suppression par l'admin seulement
- Déclencheurs : statut `stops_campaigns`, archivage ou nouvelle exclusion → séquences arrêtées ; `unsubscribe(jeton)` publique (anon)

## Lecture Gmail (S07, migration `20261224000001_s07_gmail.sql`)
- `mail_log` : un message Gmail par fiche (`gm_id` = X-GM-MSGID), sens (`envoye`, `recu`, `auto`), suite donnée (`historique`, `campagne`, `deja_note`, `reponse`, `auto`), liens vers l'interaction et le message de campagne. Lecture membres, écriture service_role.
- `sync_runs.kind = 'gmail'` : passages ; `settings.gmail_sync` : position (UIDVALIDITY, dernier UID).
- Fonctions service_role : `gmail_known_addresses`, `gmail_sync_start`, `gmail_record`, `gmail_sync_finish`.

## Invitations et CarAlly
- `invite_links` : code unique, company_id?, campaign_id?, canal, support, apporteur, créé_par
- `invite_clicks` : code, date (sans IP stockée, sans empreinte)
- `carally_accounts` (miroir minimal) : carally_id, type, siret, nom, date_inscription, état, complétion, métier, dernière_activité, nb_demandes, nb_devis, nb_devis_acceptés, nb_interventions, synced_at
- `carally_matches` : carally_account_id, company_id, méthode (`siret|manuel`), confiance, validé_par
- `sync_runs` : début, fin, curseur, lignes lues, erreurs, état

> **S04 (15/12/2026)** : implémenté dans `supabase/migrations/20261217000001_s04_carally.sql` : `carally_accounts` (miroir sans donnée personnelle + rapprochement : `match_status` sans_fiche / auto / a_verifier / valide / rejete, effets appliqués une fois), `sync_runs`, fonctions `apply_carally_sync` (service_role), `decide_carally_match`, `carally_apply_effects`. `carally_matches` fusionnée dans `carally_accounts`. Invitations : non traitées (D-30).

## Sécurité et conformité
- `audit_log` : actions sensibles (exports, envois, suppressions, changements de paramètres)
- `expenses` : date, service, montant, validé_par (vide en V1)

## Taille estimée
~2,5 Ko par fiche (entreprise + établissement + provenance + index), ~2 Ko d'historique moyen. Voir PROJECT §5.
