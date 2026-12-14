# Décisions et questions ouvertes

## Décisions proposées par défaut (réversibles, sans coût)
- **D-01** Architecture hybride gratuite : SPA en ligne + Supabase + GitHub Actions planifiées. Collecte dans le cloud plutôt que sur le Mac.
- **D-02** Front Vite + React + TypeScript (pas Next.js : pas besoin de SSR, plus léger).
- **D-03** Projet Supabase dédié dans une **organisation Free séparée** de CarAlly (évite ~10 $/mois si l'org CarAlly est en Pro ; isolation des données et secrets).
- **D-04** Dépôt GitHub dédié : `antofrid/GrowthCarally` (déjà créé, privé) au lieu de « CarAlly-Growth ».
- **D-05** Sources V1 : API Recherche d'entreprises (SIRENE), OpenStreetMap/Overpass, lecture ciblée des sites des entreprises, imports CSV/Excel. Pas de Google Maps, pas d'annuaires propriétaires, pas d'API payante, pas d'IA en fonctionnement.
- **D-06** Classification et scoring par règles éditables, avec détail des points visible.
- **D-07** Automatisation e-mail niveau 1 et mode simulation activés par défaut.
- **D-08** Les entreprises avec `opposition_diffusion_commerciale = true` et les établissements non diffusibles sont importés pour la carte et la couverture, mais **exclus des campagnes automatiques** tant que Q-03 n'est pas tranchée.
- **D-09** Interface : une rubrique « Prospects » avec bascule Réparateurs / Professionnels.
- **D-10** Feuille de route réordonnée : synchro CarAlly (S04) avant les campagnes (S05).
- **D-11** Modèles : Opus pour architecture/sécurité/intégrations, Sonnet pour l'exécution ; pas de crédits payants.

## Décisions nécessitant l'accord d'Antonio
- **Q-01 Hébergement de growth.carally.fr.** Vercel Hobby interdit l'usage commercial. Options à 0 € : (a) Cloudflare Pages Free + CNAME `growth` chez le gestionnaire DNS de carally.fr (recommandé si CarAlly est sur Vercel Hobby) ; (b) nouveau projet dans l'équipe Vercel **Pro** de CarAlly si elle existe (pas de surcoût dans les crédits inclus). → Indiquer le plan Vercel de CarAlly et le gestionnaire DNS de carally.fr.
- **Q-02 Plan Supabase de CarAlly** (Free ou Pro) et nombre de projets Free déjà actifs sur le compte (limite : 2). Création d'une organisation Free séparée.
- **Q-03 Validation juridique** : usage des entreprises en opposition à la diffusion commerciale ; base légale (intérêt légitime B2B) ; mentions d'information ; durées de conservation (proposé : 3 ans après le dernier contact pour les prospects inactifs ; liste d'exclusion conservée).
- **Q-04 Synchro CarAlly** : autoriser en S04 un ajout minimal côté CarAlly (vue SQL en lecture seule `growth_export`, rôle Postgres dédié avec `SELECT` uniquement sur cette vue, conservation du paramètre `ref` à l'inscription). Accès ciblé au dépôt CarAlly nécessaire pour lire le schéma (quelques fichiers de migration).
- **Q-05 Adresse d'envoi** : compte Gmail personnel ou adresse @carally.fr (Google Workspace existant ?). Impacte la délivrabilité et l'OAuth.
- **Q-06** Validation de ces conclusions S00 avant de démarrer S01.

## Questions techniques ouvertes (sans décision requise)
- Taux réels d'e-mails et téléphones trouvables (OSM + sites) : mesurés au test technique S02.
- Fréquence de synchro par défaut : horaire en journée, à ajuster après mesure d'impact.
