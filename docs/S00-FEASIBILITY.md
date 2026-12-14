# S00 — Résultats des tests de sources (observés)

Date : 14/12/2026. Environnement : session cloud Claude Code (réseau restreint ; API publiques interrogées via le navigateur cloud).
Coût : 0 €. Aucune donnée prospect n'a été enregistrée dans le dépôt.

## 1. Ce qui a réellement été testé

| Requête (API Recherche d'entreprises, filtre `departement=78`, entreprises actives) | Entreprises examinées |
|---|---|
| NAF 45.20A (entretien/réparation véhicules légers), page 1 | 6 (lecture tronquée) |
| Mot-clé « carrosserie » | 10 (sur 135 résultats) |
| Mot-clé « jante » | 1 (sur 1 résultat) |
| Mot-clé « debosselage » | 6 (sur 6 résultats) |
| NAF 45.11Z (commerce de voitures), page 3 | 10 (sur 2 714 résultats) |
| **Total** | **33 entreprises** |

OpenStreetMap / Overpass : **non testé**. Les serveurs `overpass-api.de` (erreur upstream, 2 essais) et `overpass.kumi.systems` / `overpass.private.coffee` (erreur de base interne) étaient indisponibles au moment du test. À rejouer en S02 (voir §5).

Sites internet, téléphones, e-mails : **non testés** (aucune source gratuite de coordonnées n'a pu être interrogée ; voir §5).

## 2. Résultats observés (API Recherche d'entreprises)

| Indicateur | Observé | Commentaire |
|---|---|---|
| Entreprises identifiées | 33 | dont ~23 pertinentes pour CarAlly (voir classification) |
| SIREN/SIRET récupérés | 33/33 (100 %) | SIRET de chaque établissement du 78 fourni |
| Adresse postale | 33/33 entreprises ; 1 établissement fermé « non diffusible » | adresse normalisée INSEE |
| Coordonnées GPS | 100 % des établissements diffusibles | latitude/longitude fournies |
| Téléphone | 0 % | la source n'en fournit pas |
| E-mail | 0 % | la source n'en fournit pas |
| Site internet | 0 % | la source n'en fournit pas |
| Effectif, date de création, statut, NAF, dirigeants | ~100 % (effectif souvent « NN » = non renseigné) | |
| Temps | < 1 s par requête de 10 à 25 entreprises | limite officielle : 7 appels/s |
| Coût | 0 € | API ouverte, sans clé |

### Qualité de la classification (constats)
- **Le NAF 45.20A ne distingue pas mécanique et carrosserie** : les 10 carrosseries testées sont toutes en 45.20A. Le code « registre des métiers » (`4520AA/AB/AC/BC…`) apporte un indice supplémentaire mais incomplet. → La spécialité doit être déduite du nom/enseigne, puis du site web, puis confirmée manuellement.
- **45.20A contient des acteurs hors cible** : stations de lavage (Hypromat/Éléphant Bleu, CPS, Lavance), réseaux nationaux (PDR-Team, Elite Pare-Brise, Dent Wizard). → Règles d'exclusion/étiquetage « réseau » nécessaires.
- **Spécialités de niche mal couvertes** : « jante » → 1 seul résultat, faux positif (ancien établissement fermé, entreprise devenue VTC). Les rénovateurs de jantes ne sont pas identifiables via SIRENE seul.
- **Débosselage** : 6 entreprises, 4 avec un établissement ouvert dans le 78 ; 2 entreprises « actives » sans établissement ouvert (faux positifs à filtrer sur l'établissement, pas sur l'entreprise).
- **Marchands (45.11Z)** : 9/10 sont des concessions ou groupes (Porsche, Nissan, Toyota…), pas des marchands indépendants. Le tri par pertinence favorise les grandes structures. → Filtrer par effectif, nombre d'établissements et mots-clés (« auto », « occasion », « VO »…).
- Anomalies de données : un `nom_commercial` contenant une date (« 12/05/2025 ») ; un siège de holding (NAF 64.20Z) ; enseignes génériques (« LA CARROSSERIE »).

### Doublons et collisions
- 2 SIRET distincts d'une même entreprise à la même adresse (Carrosserie CDA, Versailles) → doublon d'établissement.
- 2 entreprises différentes à la même adresse (14 rue Gustave Eiffel, Rambouillet) → collision d'adresse, pas un doublon.
- Les recherches par NAF et par mot-clé renvoient les mêmes entreprises (ex. PDR-Team). → Déduplication par SIRET obligatoire à l'import ; par adresse + nom normalisé ensuite.

### Point juridique majeur : `opposition_diffusion_commerciale`
Le champ vaut `true` pour une part importante de l'échantillon :

| Sous-échantillon | Opposition = true |
|---|---|
| Carrosseries | 2/10 |
| Débosselage | 4/6 |
| Marchands 45.11Z | 8/10 |
| 45.20A (6 lus) | 5/6 |

Ce champ signale une opposition à l'utilisation commerciale des données du répertoire. **Par défaut, ces entreprises seront importées mais marquées « non prospectables via données du répertoire »**, exclues des campagnes automatiques. Validation juridique nécessaire (DECISIONS Q-03).

## 3. Conditions de réutilisation

| Source | Licence / conditions | Limites |
|---|---|---|
| API Recherche d'entreprises (DINUM) | Licence Ouverte 2.0 (Etalab) ; attribution de la source | 7 appels/s, peut être abaissée ; exclut les entités non diffusibles ; pas de coordonnées de contact |
| Base SIRENE (INSEE) | Licence Ouverte 2.0 ; respecter le statut de diffusion et l'opposition à la prospection | téléchargement complet inutile (recherche ciblée suffit) |
| OpenStreetMap / Overpass | ODbL : attribution « © contributeurs OpenStreetMap », partage à l'identique de la base dérivée si publiée | serveurs publics instables, usage raisonnable |
| Sites des entreprises | Lecture ciblée de la page contact/mentions légales uniquement ; respect robots.txt ; pas de stockage du HTML | coordonnées = données publiées par le professionnel, finalité B2B |

## 4. Hypothèses (non observées)
- Couverture OSM des garages du 78 avec téléphone : probablement partielle (à mesurer).
- Taux d'e-mails trouvables via site web : inconnu, à mesurer au pilote.
- Nombre d'établissements « réparateurs » actifs dans le 78 : de l'ordre de quelques centaines à un millier (à mesurer, pas une donnée).

## 5. Procédure de test minimale à rejouer (S02, technique sur ~50 entreprises)
Exécutable dans GitHub Actions (aucune installation sur le Mac) :
1. Requêtes API Recherche d'entreprises par NAF (45.20A, 45.20B, 45.11Z, 45.32Z, 45.40Z) et mots-clés (carrosserie, jante, débosselage, préparation, detailing, pare-brise) sur le 78, 25 résultats/page, ≤ 5 appels/s.
2. Requête Overpass unique sur le 78 (`shop=car_repair|tyres|car`, `craft=car_repair|panel_beater|car_painter`) en sortie CSV, une fois par jour maximum.
3. Rapprochement OSM ↔ SIRENE par distance (< 50 m) + similarité de nom.
4. Pour les fiches avec site web : lecture de la page d'accueil + page contact/mentions légales (≤ 2 pages, 1 req/s par domaine), extraction téléphone/e-mail/SIRET par expressions régulières, sans stockage du HTML.
5. Mesures : taux SIRET, adresse, téléphone, e-mail, site, classification correcte (contrôle manuel de 50 fiches), doublons, durée, appels consommés, Mo stockés.
