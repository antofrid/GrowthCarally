# Avancement

## État au 15/12/2026 — Session S01 (fondations + CRM) : PR ouverte, en attente de revue

### Réalisé (S01)
- Projet Vite 8 + React 19 + TypeScript (SPA statique), `vercel.json` (réécriture SPA, `noindex`, en-têtes de sécurité).
- Schéma Supabase CRM : `supabase/migrations/20261215000001_s01_crm.sql` (18 tables, RLS partout, déclencheurs historique des statuts / verrou manuel / `updated_at`, référentiels initiaux : 14 catégories, 16 statuts, 6 paramètres). Guide de mise en service : `supabase/README.md`.
- Authentification 2 utilisateurs (e-mail + mot de passe, liste blanche `app_users`, rôles admin/membre) ; mode démo sans Supabase.
- Écrans : **Prospects** (bascule Réparateurs/Professionnels, recherche sans accents, filtres statut/catégorie/ville/opposition/archivés, création, export CSV protégé contre l'injection de formules) ; **Fiche** (entreprise, établissement, provenance par champ avec niveau/source/date, correction manuelle verrouillée, statut, responsable, archivage, contacts, flotte « estimée », tâches/relances, historique notes + statuts) ; **Paramètres** (catégories, statuts, garde-fous, utilisateurs, réinitialisation démo).
- Données de test 100 % fictives : 12 réparateurs + 10 professionnels dans les Yvelines.
- CI GitHub Actions : typage, tests, build, tests SQL.

### Tests effectués et résultats
- `npm run typecheck` : OK. `npm test` : 19/19 (verrou manuel, CSV, filtres, magasin démo : historique, droits admin, SIREN, archivage).
- `npm run test:sql` (Postgres 16 local, `auth.uid()` simulé) : 7 groupes OK — membre lit/écrit, membre ne modifie pas les paramètres ni l'historique, verrou manuel bloque une collecte, admin modifie les paramètres, compte non autorisé ne voit rien, anonyme refusé.
- Parcours navigateur (Playwright, mode démo, bureau + iPhone) : connexion, liste, recherche, bascule, création, correction, statut, note, tâche, paramètres ; 0 erreur console.
- **Non testé** : le mode Supabase réel (`src/data/supabaseStore.ts`) — aucun projet Supabase n'existe encore.

### Problèmes restants / hors périmètre S01
- Import CSV/Excel, tags, vues enregistrées, actions groupées : tables prêtes, écrans à faire (S02 avec la collecte).
- Liste Prospects en mode Supabase : 1 000 lignes max, recherche texte côté client (suffisant pour le pilote 78).
- Le projet Supabase réel ne contient pas de prospects fictifs (le mode démo sert de jeu de test).
- Branche par défaut du dépôt encore `claude/project-thread-bdjzsa` → à passer sur `main` dans GitHub.

### Actions manuelles nécessaires (Antonio)
1. GitHub → Settings → Branches : branche par défaut = `main`.
2. Supabase : projet `GrowthCarally` créé et relié à GitHub (15/12). Réglages : working directory `.`, branche `main`, Deploy to production activé, Automatic branching désactivé ; puis 2 comptes et inscriptions désactivées (`supabase/README.md`).
3. Vercel (équipe Pro CarAlly) : nouveau projet depuis `antofrid/GrowthCarally`, variables `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`, domaine `growth.carally.fr`.
4. OVHcloud : CNAME `growth` → `cname.vercel-dns.com`.

### Prochaine étape
Valider S01 (revue de la PR, test en mode démo), puis mise en service Supabase/Vercel et premier test réel. Ensuite S02 — Collecte (SIRENE + OSM sur les Yvelines) et import CSV.

### Prompt de reprise
« Session S02 CarAlly Growth. Lis CLAUDE.md puis docs/PROGRESS.md et docs/DECISIONS.md. S01 livrée (Vite+React+TS, schéma CRM Supabase avec RLS, auth 2 utilisateurs, écrans Prospects/fiche/Paramètres, mode démo). Vérifie d'abord si le projet Supabase est en service. Construis la collecte : tâches GitHub Actions SIRENE (API Recherche d'entreprises) et OSM limitées au 78, aperçu avant import, provenance par champ, respect du verrou manuel (src/lib/provenance.ts), import CSV. »
