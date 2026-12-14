# CarAlly Growth — projet, architecture et feuille de route

## 1. Objectif
Identifier, qualifier, contacter, recruter et suivre des milliers de professionnels (réparateurs et entreprises ayant des véhicules) avec un minimum de travail manuel, pour 0 €/mois. Priorité : **qualité des données et efficacité commerciale**, pas le volume.

## 2. Comparaison des architectures (S00)

| Critère | 1. Web privée gratuite (tout cloud) | 2. Hybride gratuite (cloud + traitements planifiés) | 3. Entièrement locale (Mac) |
|---|---|---|---|
| Coût réel | 0 € si offres gratuites respectées | 0 € | 0 € |
| Usage commercial | Vercel Hobby : réservé à l'usage **personnel non commercial** → non conforme. Cloudflare Pages/Workers Free et Supabase Free : pas d'interdiction | idem, avec Cloudflare Pages ou Vercel Pro existant | aucune contrainte |
| Limites | Workers Free : CPU 10 ms/requête, inadapté à la collecte | collecte dans GitHub Actions (2 000 min/mois en dépôt privé) | Mac allumé obligatoire |
| Accès distant / iPhone | oui | oui | non (sauf tunnel) |
| Complexité | moyenne (collecte contrainte par les limites serverless) | moyenne | faible au début, forte ensuite |
| Maintenance | faible | faible | moyenne (sauvegardes, mises à jour locales) |
| Sécurité | bonne (Supabase Auth + RLS) | bonne | dépend du Mac |
| Évolutivité | bonne jusqu'à ~80 000 fiches (500 Mo) | idem, puis Supabase Pro si validé | limitée, pas de second utilisateur distant |

**Recommandation : architecture 2 (hybride gratuite).** Interface et base en ligne accessibles depuis l'iPhone, Mac éteint ; collecte, synchronisation, sauvegardes exécutées par **GitHub Actions planifiées** plutôt que sur le Mac (0 octet sur le disque). Le Mac reste une option de secours pour une collecte ponctuelle.

## 3. Architecture technique retenue (proposition)

```
iPhone / Mac ──HTTPS──> growth.carally.fr (SPA Vite+React, hébergement statique)
                               │ supabase-js (clé anon + session utilisateur, RLS)
                               ▼
                 Supabase « carally-growth » (org Free dédiée)
                 Postgres + Auth + Edge Functions (Gmail, invitations)
                               ▲
   GitHub Actions (cron) ──────┘  collecte, enrichissement, synchro CarAlly,
                                  anti-pause, sauvegarde chiffrée
                               │ lecture seule, rôle dédié, vue limitée
                               ▼
                 Supabase CarAlly (production, inchangé sans accord)
```

- **Front** : Vite + React + TypeScript (plus léger que Next.js ; pas besoin de SSR pour un outil privé). Leaflet + tuiles OSM (respect de la politique d'usage des tuiles ; volume faible).
- **Hébergement** : voir DECISIONS Q-01. Par défaut **Cloudflare Pages** (gratuit, usage commercial autorisé) avec `growth.carally.fr` en CNAME chez le gestionnaire DNS actuel de carally.fr. Alternative à 0 € : projet supplémentaire dans l'équipe **Vercel Pro** de CarAlly si elle existe.
- **Base et Auth** : nouveau projet Supabase dans une **organisation Free séparée**. Raison : dans une organisation Pro, chaque projet supplémentaire coûte ~10 $/mois de calcul (Micro). L'offre Free autorise 2 projets actifs.
- **Pause Supabase Free** (après 7 jours sans activité) : requête quotidienne par GitHub Actions.
- **Sauvegardes** : Supabase Free n'inclut pas de sauvegarde automatique → `pg_dump` hebdomadaire chiffré (clé dans les secrets GitHub), conservé comme artefact privé (rétention 30–90 jours) + export manuel possible vers le Mac.
- **Collecte** : scripts TypeScript (`fetch` natif, aucune dépendance lourde), lancés par l'interface (file de tâches en base) puis exécutés par GitHub Actions ; pause/reprise via l'état de la tâche ; cache des réponses par clé de requête.

## 4. Coût mensuel réel estimé
- Récurrent : **0 €** (Cloudflare Pages Free ou Vercel Pro existant, Supabase Free, GitHub Free, Gmail existant, API publiques).
- Pas de nouveau domaine (sous-domaine de carally.fr).
- Seuil de dépassement prévisible : ~80 000–100 000 fiches complètes avec historique (limite 500 Mo). Option alors : Supabase Pro (25 $/mois) — **uniquement après accord**.

## 5. Stockage estimé (hypothèses de calcul, à vérifier au pilote)
Fiche prospect = entreprise + 1 établissement + provenance des champs + score : ~1,5 Ko de données + ~1 Ko d'index ≈ **2,5 Ko**. Historique commercial moyen (10 interactions, 3 changements de statut) ≈ 2 Ko. Cache de collecte : purgé après 30 jours.

| Prospects | Fiches + index | + historique | + cache/journaux (30 j) | Total estimé |
|---|---|---|---|---|
| 1 000 | 2,5 Mo | 4,5 Mo | ~5 Mo | **~10 Mo** |
| 10 000 | 25 Mo | 45 Mo | ~20 Mo | **~65 Mo** |
| 50 000 | 125 Mo | 225 Mo | ~40 Mo | **~265 Mo** |
| 100 000 | 250 Mo | 450 Mo | ~50 Mo | **~500 Mo (limite Free)** |

- Sauvegarde compressée : ~20–30 % de la base.
- **Mac** : 0 Mo requis si le développement se fait dans le cloud. Si développement local : dépôt + `node_modules` Vite/React/Leaflet/supabase-js ≈ 200–300 Mo (Next.js ≈ 400–600 Mo). Node.js ≈ 100 Mo s'il n'est pas déjà installé.
- Politique de nettoyage : cache de collecte 30 jours, journaux techniques 90 jours, artefacts CI 30–90 jours ; **jamais** de suppression automatique des historiques commerciaux ni des listes d'exclusion.

## 6. Architecture fonctionnelle (V1)
1. **Collecte** : zones (commune, CP, département, région, rayon, multizones) stockées en base, pas en dur ; sources SIRENE (API), OSM, sites web, import CSV/Excel ; aperçu avant import ; tâches pausables ; quotas ; cache.
2. **Qualification** : classification par règles (NAF + code métier + mots-clés nom/enseigne/site) éditables ; détection réseau/indépendant ; doublons ; cohérence.
3. **CRM** : entreprise ↔ établissements ↔ contacts ; statuts et secteurs administrables ; interactions datées et attribuées ; tâches/relances ; tags ; vues enregistrées ; actions groupées ; import/export ; archivage.
4. **Scoring** explicable (règles pondérées éditables, détail des points affiché).
5. **Campagnes** : modèles, variables, séquences J0/J7/J15 configurables, brouillons Gmail, validation individuelle (niveau 1 par défaut), simulation, plafond quotidien, arrêt immédiat, exclusions et désinscription.
6. **Invitations** : liens `?ref=` et QR codes ; distinction clic / inscription confirmée / activation.
7. **Synchronisation CarAlly** (lecture seule) : rapprochement SIRET, inscriptions, activation, arrêt des campagnes.
8. **Carte et tournées** : carte Leaflet filtrable, sélection de visites, ordre proposé (plus proche voisin), ouverture dans Apple Plans/Google Maps/Waze, saisie rapide mobile.
9. **Pilotage** : écran du jour, tableau de bord à formules documentées, tunnels séparés réparateurs/professionnels.
10. **Contrôle des dépenses** : budget 0 € par défaut, compteurs de quotas, blocage des fonctions payantes.

## 7. Organisation de l'interface (proposée)
Menu latéral (repliable en barre d'onglets sur iPhone) :
- **Aujourd'hui** (centre de pilotage)
- **Prospects** (un seul écran avec bascule Réparateurs / Professionnels, plus simple que deux rubriques)
- **Collecte**
- **Campagnes** (inclut relances et bibliothèque de modèles)
- **Carte & tournées**
- **Statistiques**
- **Bibliothèque** (documents commerciaux)
- **Paramètres** (catégories, statuts, scoring, quotas, budget, utilisateurs, synchro CarAlly)

## 8. Dépendances principales
`react`, `react-dom`, `react-router`, `@supabase/supabase-js`, `leaflet`, `react-leaflet`, une petite lib de tableaux (`@tanstack/react-table`), `papaparse` (CSV), `xlsx`/`exceljs` (Excel, chargé à la demande), `qrcode`. Dev : `vite`, `typescript`, `vitest`. Pas de framework UI lourd ; CSS simple aux couleurs de CarAlly.

## 9. Automatisations réalisables gratuitement
- GitHub Actions cron : collecte par lots, synchro CarAlly (ex. toutes les heures en journée), anti-pause, sauvegarde, purge du cache.
- Supabase Edge Functions : création de brouillons / envoi Gmail validé, redirection des liens d'invitation (comptage des clics), webhooks.
- Détection des réponses Gmail : lecture périodique des fils (scope Gmail lecture, voir risques).

## 10. Points potentiellement payants (non activés)
Supabase Pro au-delà de ~80 000 fiches ou pour les sauvegardes gérées ; Google Workspace si envoi depuis une adresse @carally.fr non encore existante ; optimisation avancée d'itinéraires (non nécessaire en V1).

## 11. Principaux risques
- **Coordonnées** : SIRENE ne fournit ni téléphone, ni e-mail, ni site → l'enrichissement (OSM + sites web) déterminera la valeur réelle. Non mesuré en S00.
- **Opposition à la prospection** fréquente dans l'échantillon → réduit le volume prospectable automatiquement.
- **Gmail** : les scopes de lecture sont « restreints » ; un projet OAuth en mode test expire les jetons tous les 7 jours. À valider en S05 (usage personnel non vérifié possible avec écran d'avertissement).
- **Vercel Hobby** : non conforme pour un usage commercial → Cloudflare Pages ou Vercel Pro existant.
- **Supabase Free** : pause après 7 jours, pas de sauvegarde, 500 Mo.
- **Overpass** : serveurs publics instables (observé) → réessais espacés et cache.
- **Synchro CarAlly** : nécessite un petit ajout côté CarAlly (vue + rôle lecture seule, paramètre `ref` à l'inscription) → accord requis.

## 12. Feuille de route optimisée
Réordonnée pour livrer tôt un outil utilisable et placer la synchro CarAlly avant les campagnes (elle arrête les relances après inscription).

| Session | Contenu | Validation |
|---|---|---|
| **S00** | Faisabilité, architecture, docs, tests sources | Antonio valide les conclusions |
| **S01** | Initialisation, Auth (2 utilisateurs), schéma de base, CRM (fiches, contacts, statuts, historique, notes, filtres, import/export), paramètres administrables, déploiement growth.carally.fr | Démo sur données de test |
| **S02** | Moteur de collecte (zones, SIRENE, OSM, cache, quotas, tâches pausables, aperçu, classification par règles) + **test technique ~50 entreprises (78)** | Rapport de mesures |
| **S03** | Enrichissement (sites web), doublons/fusion, scoring, flotte, qualité + **pilote 300–500 établissements (78)** | Antonio valide les seuils |
| **S04** | Synchro CarAlly (lecture seule), rapprochement SIRET, liens d'invitation, QR codes, simulation de synchro | Accord pour l'ajout côté CarAlly |
| **S05** | Gmail OAuth, modèles, brouillons, séquences, simulation, exclusions, désinscription, bibliothèque | Aucun envoi réel sans accord |
| **S06** | Carte, couverture, tournées, interface mobile de visite | |
| **S07** | Tableau de bord, centre « Aujourd'hui », contrôle des dépenses, sauvegardes, tests sécurité, doc utilisateur + **test commercial ~100 prospects** après accord | Antonio autorise le test réel |

Extension Île-de-France puis France : **uniquement après validation des résultats du pilote** ; aucune refonte nécessaire (zones en base, collecte paginée et incrémentale).

## 13. Pilote et indicateurs à mesurer
Étapes : (1) test technique ~50 entreprises en S02 (garages, carrossiers, jantes, débosseleurs, préparateurs, marchands) ; (2) pilote 300–500 établissements du 78 en S03 ; (3) test commercial ~100 prospects en S07, après accord.
Mesures : taux SIRET, adresse, téléphone, e-mail ; qualité de classification (contrôle manuel) ; doublons ; temps de collecte ; quotas consommés ; disque Mac ; stockage distant ; coût réel ; taux de réponse ; taux d'inscription ; fiabilité de la synchro.
Seuils de qualité : **fixés après le test technique à partir des valeurs observées**, pas avant.

## 14. Protection des performances de CarAlly.fr
- Projets Supabase, déploiements et secrets séparés : aucune charge de Growth sur la base CarAlly hors synchronisation.
- Synchronisation incrémentale (`updated_at > dernier curseur`), paginée (≤ 500 lignes), limitée à une vue de champs non sensibles, fréquence configurable (défaut : horaire en journée), délai d'expiration court, arrêt après erreurs répétées (disjoncteur), reprise au dernier curseur.
- Jamais de lecture intégrale répétée ; une seule passe initiale, puis incrémental.
- Test de charge de la requête de synchro sur une copie ou en heure creuse avant activation en production.
