# Décisions et questions ouvertes

## Décisions proposées par défaut (réversibles, sans coût)
- **D-01** Architecture hybride gratuite : SPA en ligne + Supabase + GitHub Actions planifiées. Collecte dans le cloud plutôt que sur le Mac.
- **D-02** Front Vite + React + TypeScript (pas Next.js : pas besoin de SSR, plus léger).
- **D-03** Projet Supabase dédié dans une **organisation Free séparée** de CarAlly (évite ~10 $/mois si l'org CarAlly est en Pro ; isolation des données et secrets).
- **D-04** Dépôt GitHub dédié : `antofrid/GrowthCarally` (déjà créé, privé) au lieu de « CarAlly-Growth ».
- **D-05** Sources V1 : API Recherche d'entreprises (SIRENE), OpenStreetMap/Overpass, lecture ciblée des sites des entreprises, imports CSV/Excel. Pas de Google Maps, pas d'annuaires propriétaires, pas d'API payante, pas d'IA en fonctionnement.
- **D-06** Classification et scoring par règles éditables, avec détail des points visible.
- **D-07** Automatisation e-mail niveau 1 et mode simulation activés par défaut.
- **D-08** (remplacée par V-03) Les entreprises en opposition à la diffusion commerciale sont conservées et non exclues, avec un badge. Les établissements non diffusibles restent sans adresse (donnée masquée par la source).
- **D-09** Interface : une rubrique « Prospects » avec bascule Réparateurs / Professionnels.
- **D-10** Feuille de route réordonnée : synchro CarAlly (S04) avant les campagnes (S05).
- **D-11** Modèles : Opus pour architecture/sécurité/intégrations, Sonnet pour l'exécution ; pas de crédits payants.

- **D-12 (S01)** Mode démo : sans variables Supabase, l'application tourne avec des données fictives dans le navigateur (localStorage). Permet de tester l'interface avant la création du projet Supabase.
- **D-13 (S01)** Authentification e-mail + mot de passe Supabase, inscriptions publiques désactivées, liste blanche `app_users` (rôles admin / membre). Un compte authentifié absent de la liste ne voit rien (RLS) et est déconnecté.
- **D-14 (S01)** Paramètres (budget, plafond, automatisation, simulation) modifiables par l'admin uniquement ; catégories et statuts modifiables par les deux utilisateurs.
- **D-15 (S01)** Données fictives : noms inventés, SIREN commençant par `000` (inexistants), marqueur `is_demo`. Aucune donnée réelle dans le dépôt.

- **D-16 (S02)** Collecte dans GitHub Actions (`.github/workflows/collecte.yml`, `collector/`), écriture **uniquement dans l'aperçu** (`collection_results`) avec la clé service_role ; l'import dans le CRM est une action humaine (écran Collecte → fonction SQL `import_collection_results`, RLS appliquée). Passages planifiés 7 h et 13 h : ils ne font rien s'il n'y a pas de tâche « en attente » (et maintiennent le projet Supabase actif).
- **D-17 (S02)** Niveaux : champs SIRENE = « vérifié » (registre officiel) ; OSM et imports CSV = « déclaré » ; catégories, réseau, hors cible = « déduit ». Une valeur nulle n'efface jamais une valeur existante.
- **D-18 (S02)** Champ verrouillé (correction manuelle) + valeur collectée différente → `field_proposals` (accepter / refuser dans l'écran Collecte). Une valeur refusée n'est plus reproposée.
- **D-19 (S02)** Rapprochement OSM ↔ SIRENE : tag `ref:FR:SIRET`, sinon < 60 m et noms proches, sinon noms très proches < 200 m, sinon seul établissement SIRENE à < 30 m (affiché « position seule, à vérifier »). Objets OSM non rapprochés = fiches à part (sans SIREN).
- **D-20 (S02)** Pilote professionnels plafonné à ~200 résultats par code NAF (transport, VTC, livraison, location, BTP et services ≥ 3 salariés, ambulances). Les « hors cible probables » (lavages, holdings, activité hors auto trouvée par mot-clé) restent dans l'aperçu mais ne sont pas sélectionnés par défaut.
- **D-21 (S02)** Import CSV (Excel : enregistrer en CSV) dans le même aperçu ; sans SIRET/SIREN, dédoublonnage par nom + code postal. Pas de dépendance Excel.
- **D-22 (S03)** Enrichissement des coordonnées par les **sites web des entreprises** uniquement (pas de moteur de recherche automatisé, pas d'annuaire). Site connu (OSM, import) lu tel quel ; sinon domaines plausibles tirés du nom (`.fr`/`.com`, ≤ 8 essais DNS), retenus seulement si le site cite le **SIREN** (niveau « déclaré ») ou le nom + code postal (« déduit », à vérifier). ≤ 3 pages par site (accueil, contact, mentions légales), 1 requête/s par site, robots.txt respecté, HTML non stocké. Seuls les champs vides sont proposés ; import manuel via l'aperçu (aucune migration). E-mails d'un autre domaine que le site écartés sauf messagerie grand public ou lien mailto hors mentions légales ; numéros des mentions légales ignorés (hébergeur).
- **D-23 (S03)** Push sur `main` modifiant `collector/` = enrichissement réel (aperçu seulement), et non plus une collecte SIRENE + OSM complète.
- **D-24 (S03 bis)** Score calculé **dans le navigateur** à l'affichage, à partir des règles enregistrées dans `settings.scoring_rules` (`{ repairer: [...], fleet: [...] }`, écriture admin) ; absent = règles par défaut. Toujours à jour des règles, détail des points sur la fiche et dans l'export CSV. Les colonnes `companies.score` / `score_detail` restent vides (à remplir plus tard si une campagne doit trier côté serveur). Aucune migration.
- **D-25 (S03 bis)** Règles par défaut (modifiables) : téléphone +25, e-mail +20, site +5, opposition −10 ; réparateurs : mécanique +20, carrosserie +15, pneus +5, pas de réseau détecté +15, 1–9 salariés +10, créée il y a < 3 ans +10 ; professionnels : transport +20, BTP +15, services à domicile +15, taxis/VTC +10, location +10, 10–49 salariés +15, 50–249 +20, 1–9 +5. Niveaux d'affichage : ≥ 60 fort, ≥ 30 moyen.
- **D-26 (S03 bis)** Vues enregistrées partagées entre les utilisateurs (table `saved_views` : filtres, tri, score minimum). Actions groupées : statut (historique par fiche via le déclencheur), suivi, archivage/désarchivage, export de la sélection ; lots de 150, confirmation, entrée `companies.bulk_update` au journal d'audit.

## Décisions validées par Antonio (15/12/2026)
- **V-01 (Q-01)** CarAlly est sur **Vercel Pro** → Growth = nouveau projet dans l'équipe Vercel Pro existante (0 € supplémentaire dans les crédits inclus ; surveiller l'usage). `growth.carally.fr` en sous-domaine. DNS de carally.fr chez **OVHcloud** → ajouter en S01 un enregistrement CNAME `growth` vers `cname.vercel-dns.com` (gratuit).
- **V-02 (Q-02)** CarAlly est sur **Supabase Free avec 1 seul projet** → le 2e projet Free est disponible. Création dans une organisation Free séparée (si CarAlly passe en Pro un jour, Growth ne coûtera rien).
- **V-03 (Q-03)** **Ne pas exclure** les entreprises en opposition à la diffusion commerciale : elles sont conservées et utilisables. Elles restent signalées par un badge ; le risque juridique reste documenté (validation juridique recommandée avant le test commercial).
- **V-04 (Q-04)** Accès ciblé au dépôt CarAlly autorisé en lecture (quelques fichiers de schéma, S04). Aucune modification sans nouvel accord.
- **V-05 (Q-05)** Envoi idéalement depuis une adresse **@carally.fr** (à vérifier en S05 : Google Workspace existant ou non ; sinon proposer une alternative gratuite).

## Questions initiales (historique)
- **Q-01 Hébergement de growth.carally.fr.** Vercel Hobby interdit l'usage commercial. Options à 0 € : (a) Cloudflare Pages Free + CNAME `growth` chez le gestionnaire DNS de carally.fr (recommandé si CarAlly est sur Vercel Hobby) ; (b) nouveau projet dans l'équipe Vercel **Pro** de CarAlly si elle existe (pas de surcoût dans les crédits inclus). → Indiquer le plan Vercel de CarAlly et le gestionnaire DNS de carally.fr.
- **Q-02 Plan Supabase de CarAlly** (Free ou Pro) et nombre de projets Free déjà actifs sur le compte (limite : 2). Création d'une organisation Free séparée.
- **Q-03 Validation juridique** : usage des entreprises en opposition à la diffusion commerciale ; base légale (intérêt légitime B2B) ; mentions d'information ; durées de conservation (proposé : 3 ans après le dernier contact pour les prospects inactifs ; liste d'exclusion conservée).
- **Q-04 Synchro CarAlly** : autoriser en S04 un ajout minimal côté CarAlly (vue SQL en lecture seule `growth_export`, rôle Postgres dédié avec `SELECT` uniquement sur cette vue, conservation du paramètre `ref` à l'inscription). Accès ciblé au dépôt CarAlly nécessaire pour lire le schéma (quelques fichiers de migration).
- **Q-05 Adresse d'envoi** : compte Gmail personnel ou adresse @carally.fr (Google Workspace existant ?). Impacte la délivrabilité et l'OAuth.
- **Q-06** Validation de ces conclusions S00 avant de démarrer S01.

## Questions techniques ouvertes (sans décision requise)
- Taux réels d'e-mails et téléphones trouvables (OSM + sites) : mesurés au test technique S02.
- Fréquence de synchro par défaut : horaire en journée, à ajuster après mesure d'impact.
