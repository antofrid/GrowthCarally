import { describe, expect, it } from 'vitest';
import type { Category, Company, Establishment, ProspectRow } from '../data/types';
import { ageYears, defaultRules, headcountBand, matchesCondition, rulesFor, scoreRow, type ScoreRule } from './scoring';
import { sortRows } from '../pages/ProspectsPage';

const cats: Category[] = [
  { id: 'c-meca', segment: 'repairer', label: 'Garage mécanique généraliste', active: true, sort_order: 1 },
  { id: 'c-carro', segment: 'repairer', label: 'Carrosserie', active: true, sort_order: 2 },
  { id: 'f-btp', segment: 'fleet', label: 'BTP', active: true, sort_order: 2 },
];
const row = (co: Partial<Company> = {}, e: Partial<Establishment> | null = {}, categoryIds: string[] = []): ProspectRow => ({
  company: {
    id: 'x', segment: 'repairer', siren: '000000001', legal_name: 'GARAGE TEST', display_name: null, legal_form: null, naf: '45.20A',
    headcount_range: null, founded_on: null, admin_state: 'A', is_network: null, opposition_prospection: false, status_id: null,
    priority: null, owner_id: null, score: null, is_demo: true, archived_at: null, created_at: '2026-01-01', updated_at: '2026-01-01', ...co,
  },
  establishment: e === null ? null : {
    id: 'e', company_id: 'x', siret: null, trade_name: null, address: null, postal_code: '78000', city: 'Versailles', department: '78',
    lat: null, lon: null, diffusible: true, is_head_office: true, phone: null, email: null, website: null, ...e,
  },
  categoryIds,
});
const today = new Date('2026-12-15');

describe('scoring', () => {
  it('tranches d’effectif INSEE', () => {
    expect(headcountBand('NN')).toBe('unknown');
    expect(headcountBand(null)).toBe('unknown');
    expect(headcountBand('00')).toBe('zero');
    expect(headcountBand('02')).toBe('micro');
    expect(headcountBand('12')).toBe('small');
    expect(headcountBand('22')).toBe('medium');
    expect(headcountBand('41')).toBe('large');
  });
  it('ancienneté en années révolues', () => {
    expect(ageYears('2024-12-16', today)).toBe(1);
    expect(ageYears('2024-12-15', today)).toBe(2);
    expect(ageYears(null, today)).toBeNull();
  });
  it('conditions', () => {
    expect(matchesCondition(row({}, { phone: '01' }), { kind: 'has', field: 'phone' })).toBe(true);
    expect(matchesCondition(row({}, null), { kind: 'has', field: 'phone' })).toBe(false);
    expect(matchesCondition(row({ is_network: null }), { kind: 'network', value: false })).toBe(true);
    expect(matchesCondition(row({ is_network: true }), { kind: 'network', value: false })).toBe(false);
    expect(matchesCondition(row({ founded_on: null }), { kind: 'age', op: 'lt', years: 3 }, today)).toBe(false);
    expect(matchesCondition(row({}, { postal_code: '78110' }), { kind: 'postal', prefixes: ['781'] })).toBe(true);
    expect(matchesCondition(row({}, { postal_code: '78000' }), { kind: 'postal', prefixes: ['781'] })).toBe(false);
  });
  it('score = somme des règles actives vérifiées, avec détail', () => {
    const rules: ScoreRule[] = [
      { id: 'a', label: 'Téléphone', points: 25, active: true, condition: { kind: 'has', field: 'phone' } },
      { id: 'b', label: 'E-mail', points: 20, active: true, condition: { kind: 'has', field: 'email' } },
      { id: 'c', label: 'Opposition', points: -10, active: true, condition: { kind: 'opposition' } },
      { id: 'd', label: 'Inactive', points: 50, active: false, condition: { kind: 'has', field: 'siren' } },
    ];
    const r = scoreRow(row({ opposition_prospection: true }, { phone: '01 00' }), rules, today);
    expect(r.score).toBe(15);
    expect(r.lines.map((l) => l.ruleId)).toEqual(['a', 'c']);
  });
  it('règles par défaut : catégories retrouvées par libellé, segment respecté', () => {
    const rep = defaultRules('repairer', cats);
    expect(rep.find((r) => r.id === 'cat-meca')?.condition).toEqual({ kind: 'category', categoryId: 'c-meca' });
    expect(rep.some((r) => r.id === 'cat-btp')).toBe(false);
    const garage = row({ headcount_range: '01', founded_on: '2025-01-01' }, { phone: '01', email: 'a@b.fr' }, ['c-meca']);
    expect(scoreRow(garage, rep, today).score).toBe(25 + 20 + 20 + 15 + 10 + 10);
    expect(defaultRules('fleet', cats).find((r) => r.id === 'cat-btp')).toBeTruthy();
  });
  it('règles enregistrées prioritaires sur les règles par défaut', () => {
    const stored = { repairer: [] as ScoreRule[] };
    expect(rulesFor(stored, 'repairer', cats)).toEqual([]);
    expect(rulesFor(stored, 'fleet', cats).length).toBeGreaterThan(0);
    expect(rulesFor(undefined, 'repairer', cats).length).toBeGreaterThan(0);
  });
  it('tri par score décroissant puis nom', () => {
    const mk = (name: string, score: number) => ({ ...row({ legal_name: name }), s: { score, lines: [] } });
    expect(sortRows([mk('B', 10), mk('A', 10), mk('C', 50)], 'score').map((r) => r.company.legal_name)).toEqual(['C', 'A', 'B']);
  });
});
