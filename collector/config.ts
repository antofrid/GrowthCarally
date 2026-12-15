// Paramètres de la collecte pilote. Règle 10 : Yvelines (78) uniquement.
import type { SireneQuery } from './types.ts';

export const DEPARTMENT = '78';
export const OSM_AREA = 'FR-78';

/** ≤ 4 appels/s (limite officielle : 7/s). */
export const SIRENE_INTERVAL_MS = 260;
export const SIRENE_PER_PAGE = 25;

// Effectif ≥ 3 salariés (codes INSEE 02 et plus) pour les entreprises à flotte probable.
const FROM_3 = ['02', '03', '11', '12', '21', '22', '31', '32', '41', '42', '51', '52', '53'];

export const SIRENE_QUERIES: SireneQuery[] = [
  // Réparateurs : codes NAF puis mots-clés (S00 : le NAF ne distingue pas mécanique et carrosserie).
  { id: 'naf-45.20A', segment: 'repairer', naf: '45.20A', maxPages: 120 },
  { id: 'naf-45.20B', segment: 'repairer', naf: '45.20B', maxPages: 40 },
  { id: 'mot-carrosserie', segment: 'repairer', q: 'carrosserie', maxPages: 20 },
  { id: 'mot-debosselage', segment: 'repairer', q: 'debosselage', maxPages: 4 },
  { id: 'mot-jante', segment: 'repairer', q: 'jante', maxPages: 4 },
  { id: 'mot-pare-brise', segment: 'repairer', q: 'pare-brise', maxPages: 8 },
  { id: 'mot-pneu', segment: 'repairer', q: 'pneu', maxPages: 8 },
  { id: 'mot-depannage-auto', segment: 'repairer', q: 'depannage automobile', maxPages: 8 },
  // Professionnels ayant des véhicules (pilote plafonné : ~200 résultats par requête).
  { id: 'naf-49.41A', segment: 'fleet', naf: '49.41A', maxPages: 8 },
  { id: 'naf-49.41B', segment: 'fleet', naf: '49.41B', maxPages: 8 },
  { id: 'naf-53.20Z', segment: 'fleet', naf: '53.20Z', maxPages: 8 },
  { id: 'naf-49.32Z', segment: 'fleet', naf: '49.32Z', maxPages: 8 },
  { id: 'naf-77.11A', segment: 'fleet', naf: '77.11A', maxPages: 4 },
  { id: 'naf-77.12Z', segment: 'fleet', naf: '77.12Z', maxPages: 4 },
  { id: 'naf-43.21A', segment: 'fleet', naf: '43.21A', headcount: FROM_3, maxPages: 8 },
  { id: 'naf-43.22A', segment: 'fleet', naf: '43.22A', headcount: FROM_3, maxPages: 8 },
  { id: 'naf-43.22B', segment: 'fleet', naf: '43.22B', headcount: FROM_3, maxPages: 8 },
  { id: 'naf-43.99C', segment: 'fleet', naf: '43.99C', headcount: FROM_3, maxPages: 8 },
  { id: 'naf-81.30Z', segment: 'fleet', naf: '81.30Z', headcount: FROM_3, maxPages: 8 },
  { id: 'naf-81.21Z', segment: 'fleet', naf: '81.21Z', headcount: FROM_3, maxPages: 8 },
  { id: 'naf-86.90A', segment: 'fleet', naf: '86.90A', maxPages: 4 },
];

export const OVERPASS_SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

export const OVERPASS_QUERY = `[out:json][timeout:180];
area["ISO3166-2"="${OSM_AREA}"]["admin_level"="6"]->.a;
(
  nwr["shop"~"^(car_repair|tyres)$"](area.a);
  nwr["craft"~"^(car_repair|panel_beater|car_painter)$"](area.a);
);
out center tags;`;

/** Rapprochement OSM ↔ SIRENE. */
export const MATCH = { nearM: 60, nearSim: 0.34, farM: 200, farSim: 0.6, aloneM: 30 };
