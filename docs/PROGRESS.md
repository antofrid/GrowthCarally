# Avancement

## État au 14/12/2026 — Session S00 terminée (en attente de validation)

### Réalisé
- Étude de faisabilité : comparaison de 3 architectures, recommandation hybride gratuite (docs/PROJECT.md).
- Vérification des offres : Vercel Hobby (usage non commercial uniquement), Supabase Free (2 projets, 500 Mo, pause 7 j, pas de sauvegarde ; Pro = projet supplémentaire ~10 $/mois), API Recherche d'entreprises (7 appels/s, Licence Ouverte 2.0).
- Test réel sur 33 entreprises des Yvelines via l'API Recherche d'entreprises (docs/S00-FEASIBILITY.md).
- Modèle de données initial (docs/DATABASE.md), décisions et questions (docs/DECISIONS.md), règles projet (CLAUDE.md).

### Tests effectués et résultats
- API Recherche d'entreprises : OK. SIRET 100 %, adresse 100 %, GPS 100 %, téléphone/e-mail/site 0 % (non fournis par la source).
- Overpass (OpenStreetMap) : **échec** (serveurs publics indisponibles lors du test). Non mesuré.
- Enrichissement par sites web : non testé.

### Problèmes restants
- Taux de coordonnées (téléphone, e-mail) inconnu → c'est le principal risque de valeur ; mesure en S02.
- Forte proportion d'entreprises en opposition à la diffusion commerciale → validation juridique (Q-03).
- La branche `main` n'existe pas encore (dépôt vide) : la PR S00 nécessite de créer `main`.

### Réponses d'Antonio (15/12/2026)
- Q-01 à Q-05 répondues (voir DECISIONS V-01 à V-05). Reste : confirmation du lancement de S01 et création de la branche `main`.

### Actions manuelles nécessaires (Antonio)
- Plus tard (S01) : créer l'organisation et le projet Supabase Free dédiés, ajouter les secrets dans GitHub.

### Prochaine étape
S01 — Fondations et CRM, après validation de S00.

### Prompt de reprise
« Session S01 CarAlly Growth. Lis CLAUDE.md puis docs/PROGRESS.md et docs/DECISIONS.md. S00 validée (DECISIONS V-01 à V-05 : Vercel Pro, Supabase Free 2e projet, opposition non exclue, e-mail @carally.fr). Initialise le projet Vite+React+TS, le schéma Supabase (docs/DATABASE.md, périmètre CRM), l'authentification 2 utilisateurs et les écrans Prospects/fiche/Paramètres, avec données de test fictives. »
