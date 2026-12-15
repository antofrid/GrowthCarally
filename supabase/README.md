# Supabase — CarAlly Growth

Projet **dédié** (organisation Free séparée de CarAlly, décision V-02). Rien ici ne touche la base CarAlly.

## Mise en service (actions manuelles d'Antonio, 0 €)
1. supabase.com → nouvelle organisation **Free** « CarAlly Growth » → nouveau projet (région UE, ex. Paris `eu-west-3`).
2. SQL Editor → coller et exécuter `migrations/20261215000001_s01_crm.sql`.
3. Authentication → Sign In / Providers : **désactiver « Allow new users to sign up »** ; garder E-mail + mot de passe.
4. Authentication → Users → « Add user » pour chacun des 2 comptes (mot de passe choisi par la personne).
5. SQL Editor, pour chaque compte (remplacer les valeurs) :
   ```sql
   insert into public.app_users(user_id, email, display_name, role)
   select id, email, 'Antonio', 'admin' from auth.users where email = 'adresse@exemple.fr';
   ```
6. Settings → API : copier l'URL du projet et la clé **anon** dans `.env` (local) et dans Vercel (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`). **Jamais** la clé `service_role` côté navigateur.

Sans ces variables, l'application démarre en **mode démo** (données fictives dans le navigateur).

## Tests
`npm run test:sql` crée un Postgres local temporaire, simule `auth.uid()` et les rôles Supabase, applique les migrations puis vérifie la RLS (membre / admin / compte non autorisé / anonyme), l'historique des statuts et le verrou manuel.
