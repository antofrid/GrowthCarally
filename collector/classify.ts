// Classification par règles (DECISIONS D-06). Toujours « déduit » : jamais présenté comme vérifié.
import type { CategoryGuess, Segment } from './types.ts';
import { norm } from './util.ts';

interface KeywordRule { label: string; re: RegExp }

const REPAIRER_KEYWORDS: KeywordRule[] = [
  { label: 'Carrosserie', re: /\b(carross\w*|debossel\w*|peinture auto\w*|smart repair)\b/ },
  { label: 'Pneumatiques', re: /\b(pneu\w*|jante\w*)\b/ },
  { label: 'Vitrage', re: /\b(pare ?brise\w*|vitrage\w*)\b/ },
  { label: 'Dépannage / remorquage', re: /\b(depann\w*|remorqu\w*|fourriere)\b/ },
  { label: 'Poids lourds / utilitaires', re: /\b(poids lourds?|camions?|trucks?|utilitaires?)\b/ },
];

/** Enseignes de réseaux (étiquette « réseau », non exclues). */
const NETWORKS = /\b(norauto|speedy|midas|feu vert|point s|euromaster|carglass|france pare ?brise|mondial pare ?brise|vulco|first stop|eurorepar|motrio|ad garage|precisium|top carrosserie|five star|euro repar|dekra|pdr team|elite pare ?brise|dent wizard|vulco|profil plus|carter cash|roady|siligom|bosch car service|autodistribution)\b/;

const EXCLUSIONS: { reason: string; re: RegExp }[] = [
  { reason: 'Station de lavage (hors cible probable)', re: /\b(lavage|car ?wash|hypromat|elephant bleu|lavance|wash)\b/ },
];

const FLEET_NAF: Record<string, string> = {
  '49.41A': 'Transport et logistique', '49.41B': 'Transport et logistique', '49.41C': 'Transport et logistique',
  '53.20Z': 'Transport et logistique', '52.29A': 'Transport et logistique',
  '49.32Z': 'Taxis / VTC',
  '77.11A': 'Location de véhicules', '77.11B': 'Location de véhicules', '77.12Z': 'Location de véhicules',
  '81.30Z': 'Services à domicile', '81.21Z': 'Services à domicile',
};

/** Codes NAF cohérents avec un réparateur (pour filtrer les recherches par mot-clé). */
const REPAIRER_NAF = /^(45\.|29\.|33\.17|52\.21|77\.)/;

export interface Classification {
  categories: CategoryGuess[];
  isNetwork: boolean;
  excludedReason: string | null;
}

export function classify(segment: Segment, names: (string | null | undefined)[], naf: string | null,
  opts: { openEstablishments?: number | null; osmTags?: Record<string, string>; fromKeyword?: boolean } = {}): Classification {
  const text = norm(names.filter(Boolean).join(' '));
  const cats: CategoryGuess[] = [];
  const add = (label: string, confidence: CategoryGuess['confidence'], source: string) => {
    if (!cats.some((c) => c.label === label)) cats.push({ label, confidence, source });
  };
  let excludedReason: string | null = null;
  let isNetwork = false;

  if (naf === '64.20Z') excludedReason = 'Holding (hors cible)';
  for (const ex of EXCLUSIONS) if (ex.re.test(text)) excludedReason ??= ex.reason;

  if (segment === 'repairer') {
    const t = opts.osmTags ?? {};
    if (t.craft === 'panel_beater' || t.craft === 'car_painter') add('Carrosserie', 'declare', 'osm:craft');
    if (t.shop === 'tyres') add('Pneumatiques', 'declare', 'osm:shop');
    if (t['service:vehicle:glass'] === 'yes') add('Vitrage', 'declare', 'osm:service');
    for (const r of REPAIRER_KEYWORDS) if (r.re.test(text)) add(r.label, 'deduit', 'regle:nom');
    if (naf === '45.20B') add('Poids lourds / utilitaires', 'deduit', 'regle:naf');
    if (NETWORKS.test(text) || (opts.openEstablishments ?? 0) >= 10) {
      isNetwork = true;
      add('Centre auto / réseau', 'deduit', NETWORKS.test(text) ? 'regle:enseigne' : 'regle:etablissements');
    }
    if (!cats.length && (naf?.startsWith('45.20') || t.shop === 'car_repair' || t.craft === 'car_repair')) {
      add('Garage mécanique généraliste', 'deduit', naf ? 'regle:naf' : 'osm:shop');
    }
    if (opts.fromKeyword && naf && !REPAIRER_NAF.test(naf) && !excludedReason) {
      excludedReason = `Activité ${naf} hors réparation automobile (trouvée par mot-clé)`;
    }
  } else {
    const label = naf ? FLEET_NAF[naf] ?? (naf.startsWith('41.') || naf.startsWith('43.') ? 'BTP' : 'Autres entreprises avec véhicules') : null;
    if (label) add(label, 'deduit', 'regle:naf');
  }
  return { categories: cats, isNetwork, excludedReason };
}
