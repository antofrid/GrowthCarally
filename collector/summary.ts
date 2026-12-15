// Compteurs agrégés d'une collecte (affichés dans GitHub et l'écran Collecte ; aucune donnée nominative).
import type { CollectedRecord } from './types.ts';

export interface Summary {
  total: number;
  bySegment: Record<string, number>;
  excluded: number;
  opposition: number;
  network: number;
  osmOnly: number;
  updates: number;
  pct: { phone: string; email: string; website: string; osm: string };
  categories: Record<string, number>;
}

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)} %` : '–');

export function summarize(records: CollectedRecord[]): Summary {
  const rep = records.filter((r) => r.segment === 'repairer' && !r.excludedReason);
  const has = (r: CollectedRecord, f: string) => !!r.establishment.fields[f]?.v;
  const bySegment: Record<string, number> = {};
  const categories: Record<string, number> = {};
  for (const r of records) {
    bySegment[r.segment] = (bySegment[r.segment] ?? 0) + 1;
    for (const c of r.categories) categories[c.label] = (categories[c.label] ?? 0) + 1;
  }
  return {
    total: records.length,
    bySegment,
    excluded: records.filter((r) => r.excludedReason).length,
    opposition: records.filter((r) => r.company.fields.opposition_prospection?.v === 'true').length,
    network: records.filter((r) => r.company.fields.is_network?.v === 'true').length,
    osmOnly: records.filter((r) => r.sources.length === 1 && r.sources[0] === 'osm').length,
    updates: 0,
    pct: {
      phone: pct(rep.filter((r) => has(r, 'phone')).length, rep.length),
      email: pct(rep.filter((r) => has(r, 'email')).length, rep.length),
      website: pct(rep.filter((r) => has(r, 'website')).length, rep.length),
      osm: pct(rep.filter((r) => r.sources.includes('osm')).length, rep.length),
    },
    categories,
  };
}
