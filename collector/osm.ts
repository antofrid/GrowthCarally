// OpenStreetMap via Overpass (ODbL, « © contributeurs OpenStreetMap ») et rapprochement avec SIRENE.
import { MATCH, OVERPASS_QUERY, OVERPASS_SERVERS } from './config.ts';
import { classify } from './classify.ts';
import type { CollectedRecord, Fields, FieldValue, Stats } from './types.ts';
import { clean, distanceM, fetchJson, nameSimilarity } from './util.ts';

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const first = (s: string | undefined) => clean(s?.split(';')[0]);

/** Champs de contact publiés dans OSM (niveau « déclaré »). */
export function osmContactFields(el: OsmElement, at: string): Fields {
  const t = el.tags ?? {};
  const url = `https://www.openstreetmap.org/${el.type}/${el.id}`;
  const F = (v: string | null): FieldValue => ({ v, src: 'osm', lvl: v ? 'declare' : 'inconnu', url, at });
  const out: Fields = {};
  const phone = first(t.phone ?? t['contact:phone'] ?? t['contact:mobile']);
  const email = first(t.email ?? t['contact:email']);
  const website = first(t.website ?? t['contact:website'] ?? t.url);
  if (phone) out.phone = F(phone);
  if (email && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) out.email = F(email);
  if (website && /^https?:\/\//i.test(website)) out.website = F(website);
  if (clean(t.opening_hours)) out.opening_hours = F(clean(t.opening_hours));
  return out;
}

export function osmToRecord(el: OsmElement, at: string): CollectedRecord | null {
  const t = el.tags ?? {};
  const name = clean(t.name) ?? clean(t.brand) ?? clean(t.operator);
  if (!name) return null;
  const lat = el.lat ?? el.center?.lat ?? null;
  const lon = el.lon ?? el.center?.lon ?? null;
  const url = `https://www.openstreetmap.org/${el.type}/${el.id}`;
  const F = (v: unknown): FieldValue => ({ v: clean(v), src: 'osm', lvl: clean(v) ? 'declare' : 'inconnu', url, at });
  const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
  const cls = classify('repairer', [name, t.brand, t.operator], null, { osmTags: t });
  const company: Fields = { legal_name: F(name) };
  if (cls.isNetwork) company.is_network = { v: 'true', src: 'osm', lvl: 'deduit', url, at };
  return {
    segment: 'repairer',
    matchKey: `osm:${el.type}/${el.id}`,
    displayName: name,
    city: clean(t['addr:city']),
    sources: ['osm'],
    company: { fields: company },
    establishment: {
      osm_ref: `${el.type}/${el.id}`,
      fields: {
        trade_name: F(name),
        address: F(street || null),
        postal_code: F(t['addr:postcode']),
        city: F(t['addr:city']),
        department: F(clean(t['addr:postcode'])?.startsWith('78') ? '78' : null),
        lat: F(lat), lon: F(lon),
        ...osmContactFields(el, at),
      },
    },
    categories: cls.categories,
    excludedReason: cls.excludedReason,
    queries: ['osm'],
    lat, lon,
  };
}

export async function fetchOverpass(stats: Stats): Promise<OsmElement[]> {
  const errors: string[] = [];
  // Serveurs publics instables : 3 tours sur tous les serveurs, 45 s d'attente entre deux tours.
  for (let round = 0; round < 3; round++) {
  if (round) await new Promise((r) => setTimeout(r, 45000));
  for (const server of OVERPASS_SERVERS) {
    try {
      stats.apiCalls.osm = (stats.apiCalls.osm ?? 0) + 1;
      const data = (await fetchJson(server, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: OVERPASS_QUERY }).toString(),
      }, 2)) as { elements?: OsmElement[]; remark?: string };
      if (data.remark && /error|timed out/i.test(data.remark)) throw new Error(data.remark.slice(0, 120));
      stats.notes.push(`Overpass : ${new URL(server).host}`);
      return data.elements ?? [];
    } catch (e) {
      errors.push(`${new URL(server).host} : ${(e instanceof Error ? e.message : String(e)).slice(0, 60)}`);
    }
  }
  }
  throw new Error(`Overpass indisponible après 3 tours (${errors.slice(-OVERPASS_SERVERS.length).join(' ; ')})`);
}

function sireneNames(r: CollectedRecord): string[] {
  const f = r.establishment.fields;
  return [r.company.fields.legal_name?.v, r.company.fields.display_name?.v, f.trade_name?.v, f.sign_name?.v]
    .filter((x): x is string => !!x);
}

/**
 * Rapproche chaque objet OSM d'un établissement SIRENE (SIRET dans OSM, sinon distance + similarité de nom),
 * puis complète la fiche SIRENE avec les coordonnées OSM. Les objets OSM non rapprochés deviennent des fiches à part.
 */
export function mergeOsm(sirene: Map<string, CollectedRecord>, elements: OsmElement[], at: string) {
  const list = [...sirene.values()].filter((r) => r.segment === 'repairer' && r.lat !== null && r.lon !== null);
  const used = new Set<string>();
  const osmOnly: CollectedRecord[] = [];
  let bySiret = 0; let byProximity = 0; let byPosition = 0;

  for (const el of elements) {
    const rec = osmToRecord(el, at);
    if (!rec) continue;
    let target: CollectedRecord | undefined;
    const tagSiret = clean(el.tags?.['ref:FR:SIRET'])?.replace(/\s/g, '');
    if (tagSiret && sirene.has(`siret:${tagSiret}`) && !used.has(`siret:${tagSiret}`)) {
      target = sirene.get(`siret:${tagSiret}`)!; bySiret++; target.osmMatch = 'siret';
    } else if (rec.lat !== null && rec.lon !== null) {
      let best: { r: CollectedRecord; score: number } | null = null;
      for (const r of list) {
        if (used.has(r.matchKey)) continue;
        const d = distanceM(rec.lat, rec.lon, r.lat!, r.lon!);
        if (d > MATCH.farM) continue;
        const sim = Math.max(...sireneNames(r).map((n) => nameSimilarity(rec.displayName, n)), 0);
        const ok = (d <= MATCH.nearM && sim >= MATCH.nearSim) || sim >= MATCH.farSim;
        const score = sim - d / 1000;
        if (ok && (!best || score > best.score)) best = { r, score };
      }
      if (best) { target = best.r; byProximity++; target.osmMatch = 'nom+proximite'; }
      else {
        // Seul établissement SIRENE à moins de 30 m (nom OSM souvent = marque) : rapprochement « déduit ».
        const close = list.filter((r) => !used.has(r.matchKey) && distanceM(rec.lat!, rec.lon!, r.lat!, r.lon!) <= MATCH.aloneM);
        if (close.length === 1) { target = close[0]; byPosition++; target.osmMatch = 'position'; }
      }
    }
    if (target) {
      used.add(target.matchKey);
      target.sources = ['sirene', 'osm'];
      target.establishment.osm_ref = rec.establishment.osm_ref;
      Object.assign(target.establishment.fields, osmContactFields(el, at));
      for (const c of rec.categories) if (c.source.startsWith('osm') && !target.categories.some((x) => x.label === c.label)) target.categories.push(c);
      // Une catégorie déclarée dans OSM remplace le « généraliste » déduit du seul NAF.
      if (target.categories.some((c) => c.source.startsWith('osm') && c.label !== 'Garage mécanique généraliste')) {
        target.categories = target.categories.filter((c) => !(c.label === 'Garage mécanique généraliste' && c.source === 'regle:naf'));
      }
      if (!target.queries.includes('osm')) target.queries.push('osm');
    } else osmOnly.push(rec);
  }
  return { osmOnly, bySiret, byProximity, byPosition };
}
