# Avancement

## État au 15/12/2026 — Session S03 (enrichissement des coordonnées) : PR #6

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

### Prochaine étape
S03 bis : scoring par règles éditables, vues enregistrées, actions groupées. Puis S04 (synchro CarAlly en lecture).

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
