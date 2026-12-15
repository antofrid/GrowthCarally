# CarAlly Growth — règles du projet

Outil interne d'acquisition commerciale B2B pour la marketplace CarAlly (réparateurs ↔ professionnels ayant des véhicules).
Application en **français**, utilisée par 1 à 2 personnes (Antonio, puis son père).

## Documents (lire uniquement ce qui sert la tâche)
- `docs/PROGRESS.md` : état réel, prochaine étape, prompt de reprise. **Lire en premier.**
- `docs/DECISIONS.md` : décisions validées et questions ouvertes.
- `docs/PROJECT.md` : périmètre, architecture, feuille de route, coûts, stockage.
- `docs/DATABASE.md` : modèle de données et règles des données.
- `docs/S00-FEASIBILITY.md` : résultats observés des tests de sources (S00).

## Règles absolues
1. **0 € par mois** : aucun abonnement, API payante, crédit ou dépassement sans accord écrit d'Antonio.
2. **Aucune modification de CarAlly** (dépôt, base, production) sans autorisation explicite. Synchronisation en lecture seule.
3. **Aucun e-mail réel** envoyé en développement ou test. Mode simulation par défaut ; automatisation niveau 1 par défaut.
4. **Jamais de secret ni de donnée prospect dans Git** (bases, exports, CSV, dumps). Utiliser `.env` (ignoré) et `.env.example`.
5. Ne jamais exposer une clé Supabase `service_role` côté navigateur.
6. **Ne jamais inventer une donnée.** Chaque champ porte sa source, sa date et son niveau : vérifié / déclaré / estimé / déduit / inconnu.
7. Une correction manuelle n'est jamais écrasée par une collecte automatique (verrou par champ).
8. Pas de scraping de Google Maps ni d'annuaires propriétaires. Respecter quotas, robots.txt, CGU et licences.
9. Signaler `opposition_diffusion_commerciale` par un badge (non exclus, DECISIONS V-03) ; respecter les établissements non diffusibles.
10. Pilote : pas de collecte au-delà des Yvelines (78) sans validation des résultats par Antonio.
11. Ne pas déclarer une fonctionnalité terminée sans vérification réelle.

## Pile technique (voir DECISIONS)
- Front : Vite + React + TypeScript, SPA statique, Leaflet/OpenStreetMap.
- Données/Auth : Supabase (projet **dédié**, organisation Free séparée de CarAlly). Hébergement : nouveau projet dans l'équipe Vercel Pro de CarAlly, RLS partout.
- Tâches : GitHub Actions planifiées (collecte, synchro, sauvegarde, anti-pause) + Supabase Edge Functions.
- Scripts de collecte : TypeScript (Node), dépendances minimales, exécutables en CI ou en local.

## Économie de ressources
- Disque du Mac limité : développer dans le cloud ; pas de Docker, pas de modèle IA local, pas de navigateur automatisé, pas de téléchargement de bases nationales complètes.
- Ne pas stocker de HTML brut, images, captures ; seulement les champs utiles + source + date.
- Ne pas relire tout le dépôt ; pas d'audit complet systématique ; pas de refactorisation hors périmètre.
- Tests ciblés pendant le développement ; vérifications complètes avant fusion.
- Réponses courtes ; ne pas recopier de longs fichiers.

## Modèles
- Opus : architecture, schéma de données, sécurité, intégrations (CarAlly, Gmail), problèmes difficiles. Mode OpusPlan si disponible.
- Sonnet : tâches d'exécution bien définies, UI, documentation, travaux répétitifs.
- Jamais de crédits supplémentaires payants sans accord.

## Git
- `main` stable ; une branche par session/fonctionnalité ; PR avec vérifications avant fusion.
- Commits explicites en français.

## Fin de session (obligatoire)
Mettre à jour `docs/PROGRESS.md` : réalisé, décisions, tests et résultats, problèmes restants, actions manuelles, prochaine étape, prompt de reprise. Mettre à jour `docs/DECISIONS.md` si besoin.
