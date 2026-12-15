# Avancement

## État au 15/12/2026 — Session S02 (collecte) : PR ouverte, en attente de revue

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
