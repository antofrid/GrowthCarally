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
