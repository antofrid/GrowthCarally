import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from './csv';
import { matchesFilters } from './filters';
import { decideApply } from './provenance';
import type { Provenance, ProspectRow } from '../data/types';

const prov = (over: Partial<Provenance> = {}): Provenance => ({
  id: 'p', entity_type: 'company', entity_id: 'c', field: 'legal_name', value: 'A', source: 'sirene',
  source_url: null, level: 'verifie', collected_at: '2026-01-01', manual_lock: false, ...over,
});

describe('decideApply (règle 7)', () => {
  it('écrit si aucun historique', () => expect(decideApply(undefined, { value: 'B', source: 'sirene', level: 'verifie' }).action).toBe('write'));
  it('propose au lieu d’écraser un champ verrouillé', () =>
    expect(decideApply(prov({ manual_lock: true, source: 'manuel' }), { value: 'B', source: 'osm', level: 'declare' })).toEqual({ action: 'propose', reason: 'verrou_manuel' }));
  it('une nouvelle correction manuelle reste possible', () =>
    expect(decideApply(prov({ manual_lock: true, source: 'manuel' }), { value: 'B', source: 'manuel', level: 'verifie' }).action).toBe('write'));
  it('ignore une valeur identique', () => expect(decideApply(prov(), { value: 'A', source: 'sirene', level: 'verifie' }).action).toBe('skip'));
});

describe('CSV', () => {
  it('échappe guillemets et séparateurs', () => expect(csvCell('a;"b"')).toBe('"a;""b"""'));
  it('neutralise les formules', () => expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`));
  it('ajoute le BOM pour Excel', () => expect(toCsv(['a'], [[1]])).toBe('﻿a\r\n1'));
});

describe('filtres', () => {
  const row: ProspectRow = {
    company: { id: 'c', segment: 'repairer', siren: '000000101', legal_name: 'GARAGE DES TILLEULS', display_name: 'Garage des Tilleuls', legal_form: null,
      naf: null, headcount_range: null, founded_on: null, admin_state: 'A', is_network: null, opposition_prospection: true, status_id: 's1',
      priority: null, owner_id: null, score: null, is_demo: true, archived_at: null, created_at: '', updated_at: '' },
    establishment: { id: 'e', company_id: 'c', siret: null, trade_name: null, address: null, postal_code: '78000', city: 'Versailles', department: '78',
      lat: null, lon: null, diffusible: true, is_head_office: true, phone: null, email: null, website: null },
    categoryIds: ['k1'],
  };
  it('recherche sans accents ni casse', () => expect(matchesFilters(row, { segment: 'repairer', search: 'tilléuls' })).toBe(true));
  it('filtre par segment', () => expect(matchesFilters(row, { segment: 'fleet' })).toBe(false));
  it('filtre ville par code postal', () => expect(matchesFilters(row, { segment: 'repairer', city: '780' })).toBe(true));
  it('masque les oppositions sur demande', () => expect(matchesFilters(row, { segment: 'repairer', opposition: 'hide' })).toBe(false));
  it('masque les archivés par défaut', () =>
    expect(matchesFilters({ ...row, company: { ...row.company, archived_at: '2026-01-01' } }, { segment: 'repairer' })).toBe(false));
});
