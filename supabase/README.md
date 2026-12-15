# Supabase — CarAlly Growth

Projet **dédié** (organisation Free séparée de CarAlly, décision V-02). Rien ici ne touche la base CarAlly.

## Mise en service (actions manuelles d'Antonio, 0 €)
1. supabase.com → organisation **Free** séparée → projet `GrowthCarally` (région UE).
2. **Intégration GitHub** (Project Settings → Integrations → GitHub) reliée à `antofrid/GrowthCarally` :
   - Working directory : `.` (le dossier `supabase/` est à la racine du dépôt).
   - Production branch : `main`.
   - **Deploy to production : activé** → chaque fusion dans `main` applique les nouveaux fichiers de `supabase/migrations/`.
   - **Automatic branching : désactivé** (les branches de prévisualisation sont facturées à l'heure et hors plafond de dépenses → contraire à la règle 0 €).
   - Ne **pas** exécuter la migration à la main dans le SQL Editor : l'intégration la rejouerait et échouerait (tables déjà existantes).
   - `supabase/tests/` n'est pas appliqué par l'intégration (tests locaux uniquement). Pas de `config.toml` ni de `seed.sql` : non requis.
3. Authentication → Sign In / Providers : **désactiver « Allow new users to sign up »** ; garder E-mail + mot de passe.
4. Authentication → Users → « Add user » pour chacun des 2 comptes (mot de passe choisi par la personne).
5. SQL Editor, pour chaque compte (remplacer les valeurs) :
   ```sql
   insert into public.app_users(user_id, email, display_name, role)
   select id, email, 'Antonio', 'admin' from auth.users where email = 'adresse@exemple.fr';
   ```
6. Settings → API : copier l'URL du projet et la clé **anon** dans `.env` (local) et dans Vercel (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`). **Jamais** la clé `service_role` côté navigateur.

## Nouvelles migrations
Nommer `supabase/migrations/AAAAMMJJHHMMSS_description.sql` (horodatage croissant), ne jamais modifier une migration déjà fusionnée : en ajouter une nouvelle. Vérifier avec `npm run test:sql` avant la PR.

Sans ces variables, l'application démarre en **mode démo** (données fictives dans le navigateur).

## Tests
`npm run test:sql` crée un Postgres local temporaire, simule `auth.uid()` et les rôles Supabase, applique les migrations puis vérifie la RLS (membre / admin / compte non autorisé / anonyme), l'historique des statuts et le verrou manuel.
