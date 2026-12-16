// Tests de la collecte sur des réponses fictives (aucune donnée réelle).
import { describe, expect, it } from 'vitest';
import { classify } from './classify.ts';
import { buildSireneUrl, findOpposition, mapSireneResult } from './sirene.ts';
import { mergeOsm, type OsmElement } from './osm.ts';
import { summarize } from './summary.ts';
import { clean, nameSimilarity } from './util.ts';
import { OVERPASS_QUERY, SIRENE_QUERIES, departmentOf } from './config.ts';
import type { SireneQuery } from './types.ts';

const AT = '2026-12-15T00:00:00Z';
const Q: SireneQuery = { id: 'naf-45.20A@78', department: '78', segment: 'repairer', naf: '45.20A', maxPages: 1 };

const result = (over: Record<string, unknown> = {}) => ({
  siren: '000111222', nom_raison_sociale: 'CARROSSERIE DU TEST', nom_complet: 'CARROSSERIE DU TEST (CDT)',
  activite_principale: '45.20A', nature_juridique: '5499', tranche_effectif_salarie: 'NN', date_creation: '2015-03-01',
  etat_administratif: 'A', nombre_etablissements_ouverts: 1,
  complements: { est_entrepreneur_individuel: false },
  matching_etablissements: [
    { siret: '00011122200015', code_postal: '78000', libelle_commune: 'VERSAILLES', commune: '78646', adresse: '1 RUE FICTIVE 78000 VERSAILLES',
      latitude: '48.8000', longitude: '2.1300', etat_administratif: 'A', est_siege: true, nom_commercial: '12/05/2025', liste_enseignes: ['CDT'] },
    { siret: '00011122200023', code_postal: '75001', libelle_commune: 'PARIS', etat_administratif: 'A' },
    { siret: '00011122200031', code_postal: '78100', libelle_commune: 'ST GERMAIN', etat_administratif: 'F' },
  ],
  ...over,
});

describe('SIRENE', () => {
  it('ne garde que les établissements ouverts du 78 et pose la provenance', () => {
    const recs = mapSireneResult(result(), Q, AT);
    expect(recs).toHaveLength(1);
    const r = recs[0];
    expect(r.matchKey).toBe('siret:00011122200015');
    expect(r.company.fields.siren).toMatchObject({ v: '000111222', src: 'sirene', lvl: 'verifie' });
    expect(r.company.fields.headcount_range.v).toBeNull();
    expect(r.establishment.fields.trade_name.v).toBeNull(); // date en guise de nom commercial
    expect(r.establishment.fields.phone).toBeUndefined();  // jamais inventé
    expect(r.categories.map((c) => c.label)).toEqual(['Carrosserie']);
    expect(r.company.fields.opposition_prospection.v).toBe('false');
  });
  it('détecte l\'opposition quel que soit l\'emplacement du champ', () => {
    const r = result({ siege: { opposition_diffusion_commerciale: true } });
    expect(findOpposition(r)).toEqual(['siege.opposition_diffusion_commerciale']);
    expect(mapSireneResult(r, Q, AT)[0].company.fields.opposition_prospection.v).toBe('true');
  });
  it('masque les valeurs non diffusibles', () => {
    expect(clean('[ND]')).toBeNull();
    const r = result({ matching_etablissements: [{ siret: '00011122200015', code_postal: '78000', etat_administratif: 'A', adresse: '[ND]' }] });
    expect(mapSireneResult(r, Q, AT)[0].establishment.fields.diffusible.v).toBe('false');
  });
  it('reste dans le 78 (règle 10) et respecte les filtres', () => {
    const u = new URL(buildSireneUrl({ id: 'x', department: '78', segment: 'fleet', naf: '43.21A', headcount: ['02', '03'], maxPages: 1 }, 2));
    expect(u.searchParams.get('departement')).toBe('78');
    expect(u.searchParams.get('tranche_effectif_salarie')).toBe('02,03');
    expect(u.searchParams.get('page')).toBe('2');
    expect(SIRENE_QUERIES.every((q) => q.maxPages <= 120)).toBe(true);
  });
  it('interroge le 78 et le 92 séparément, et rien d\'autre (règle 10)', () => {
    expect([...new Set(SIRENE_QUERIES.map((q) => q.department))]).toEqual(['78', '92']);
    expect(SIRENE_QUERIES.filter((q) => q.department === '92').length).toBe(SIRENE_QUERIES.length / 2);
    expect(new Set(SIRENE_QUERIES.map((q) => q.id)).size).toBe(SIRENE_QUERIES.length);
    expect(OVERPASS_QUERY).toContain('FR-(78|92)');
    expect(departmentOf('92100')).toBe('92');
    expect(departmentOf('75008')).toBeNull();
  });
  it('écarte un établissement hors du département de la requête', () => {
    const q92: SireneQuery = { ...Q, id: 'naf-45.20A@92', department: '92' };
    expect(mapSireneResult(result(), q92, AT)).toHaveLength(0);
  });
});

describe('classification', () => {
  it('exclut lavages et holdings, étiquette les réseaux', () => {
    expect(classify('repairer', ['HYPROMAT LAVAGE'], '45.20A').excludedReason).toMatch(/lavage/i);
    expect(classify('repairer', ['X HOLDING'], '64.20Z').excludedReason).toMatch(/Holding/);
    const n = classify('repairer', ['NORAUTO FRANCE'], '45.32Z');
    expect(n.isNetwork).toBe(true);
    expect(classify('repairer', ['GARAGE MARTIN'], '45.20A').categories[0].label).toBe('Garage mécanique généraliste');
    expect(classify('repairer', ['CARROSSERIE INDUSTRIELLE'], '25.62B', { fromKeyword: true }).excludedReason).toMatch(/hors réparation/);
    expect(classify('fleet', ['TRANSPORTS X'], '49.41A').categories[0].label).toBe('Transport et logistique');
    expect(classify('fleet', ['ELEC'], '43.21A').categories[0].label).toBe('BTP');
  });
});

describe('rapprochement OSM', () => {
  it('rapproche par proximité + nom, complète les contacts, garde le reste en OSM seul', () => {
    const sirene = new Map(mapSireneResult(result(), Q, AT).map((r) => [r.matchKey, r]));
    const els: OsmElement[] = [
      { type: 'node', id: 1, lat: 48.8002, lon: 2.1301, tags: { craft: 'panel_beater', name: 'Carrosserie du Test', phone: '+33 1 00 00 00 00;+33 6', email: 'pas-un-email' } },
      { type: 'way', id: 2, center: { lat: 48.9, lon: 2.0 }, tags: { shop: 'tyres', name: 'Pneus Fictifs', website: 'https://exemple.test' } },
      { type: 'node', id: 3, lat: 48.8001, lon: 2.1301, tags: { shop: 'car_repair' } }, // sans nom : ignoré
    ];
    const m = mergeOsm(sirene, els, AT);
    expect(m.byProximity).toBe(1);
    expect(m.byPosition).toBe(0);
    const r = sirene.get('siret:00011122200015')!;
    expect(r.sources).toEqual(['sirene', 'osm']);
    expect(r.establishment.osm_ref).toBe('node/1');
    expect(r.establishment.fields.phone).toMatchObject({ v: '+33 1 00 00 00 00', src: 'osm', lvl: 'declare' });
    expect(r.establishment.fields.email).toBeUndefined();
    expect(m.osmOnly).toHaveLength(1);
    expect(m.osmOnly[0].categories[0]).toMatchObject({ label: 'Pneumatiques', confidence: 'declare' });
    const s = summarize([...sirene.values(), ...m.osmOnly]);
    expect(s.pct.phone).toBe('50 %');
    expect(s.osmOnly).toBe(1);
  });
  it('similarité de noms ignore les mots génériques', () => {
    expect(nameSimilarity('GARAGE DUPONT SARL', 'Garage Dupont')).toBe(1);
    expect(nameSimilarity('GARAGE DUPONT', 'GARAGE MARTIN')).toBe(0);
  });
});

describe('échantillon à vérifier', () => {
  it('marque des fiches variées, sans doublon', async () => {
    const { markSample } = await import('./sample.ts');
    const recs = Array.from({ length: 30 }, (_, i) => mapSireneResult(result({ siren: `000${(100000 + i)}`, matching_etablissements: [
      { siret: `000${100000 + i}00011`, code_postal: '78000', etat_administratif: 'A' }] }), i % 2 ? Q : { ...Q, segment: 'fleet' as const }, AT)[0]);
    const n = markSample(recs);
    expect(n).toBeGreaterThan(0);
    expect(recs.filter((r) => r.verify).length).toBe(n);
  });
});
