// Échantillon de fiches à vérifier à la main (règle 10 : valider avant d'étendre la collecte).
import type { CollectedRecord } from './types.ts';

const PLAN: { reason: string; n: number; test: (r: CollectedRecord) => boolean }[] = [
  { reason: 'Rapprochement OSM par position seule', n: 3, test: (r) => r.osmMatch === 'position' },
  { reason: 'Rapprochement OSM par nom + proximité', n: 2, test: (r) => r.osmMatch === 'nom+proximite' },
  { reason: 'Fiche OSM sans SIREN', n: 2, test: (r) => r.sources.length === 1 && r.sources[0] === 'osm' },
  { reason: 'Exclusion automatique', n: 2, test: (r) => !!r.excludedReason },
  { reason: 'Réseau / enseigne', n: 1, test: (r) => r.company.fields.is_network?.v === 'true' && !r.excludedReason },
  { reason: 'Carrosserie déduite du nom', n: 1, test: (r) => r.categories.some((c) => c.label === 'Carrosserie' && c.source === 'regle:nom') },
  { reason: 'Garage généraliste (NAF seul)', n: 1, test: (r) => r.categories.some((c) => c.label === 'Garage mécanique généraliste') && !r.osmMatch },
  { reason: 'Professionnel avec véhicules', n: 2, test: (r) => r.segment === 'fleet' },
];

/** Choix déterministe et réparti (pas toujours les premiers de la liste). */
export function markSample(records: CollectedRecord[]): number {
  let marked = 0;
  for (const p of PLAN) {
    const pool = records.filter((r) => !r.verify && p.test(r));
    const step = Math.max(1, Math.floor(pool.length / p.n));
    for (let i = 0; i < p.n && i * step < pool.length; i++) { pool[i * step].verify = p.reason; marked++; }
  }
  return marked;
}
