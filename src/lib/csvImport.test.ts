import { describe, expect, it } from 'vitest';
import { buildImportRows, guessMapping, parseCsv } from './csvImport';

describe('import CSV', () => {
  it('détecte le séparateur, gère les guillemets et le BOM', () => {
    const rows = parseCsv('﻿Nom;Ville\r\n"Garage ""Test""; fictif";Poissy\r\n\r\n');
    expect(rows).toEqual([['Nom', 'Ville'], ['Garage "Test"; fictif', 'Poissy']]);
    expect(parseCsv('a,b\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('propose la correspondance des colonnes', () => {
    expect(guessMapping(['Raison sociale', 'SIRET', 'Code postal', 'Téléphone', 'E-mail', 'Site web', 'Divers']))
      .toEqual(['legal_name', 'siret', 'postal_code', 'phone', 'email', 'website', '']);
  });
  it('valide, déduplique, marque la provenance « import · déclaré »', () => {
    const data = [
      ['Garage Fictif', '000 111 222 00011', '78000', 'pas-un-mail', 'exemple.test'],
      ['Garage Fictif', '00011122200011', '78000', '', ''],
      ['', '', '', '', ''],
      ['Transports Démo', '123', '75001', 'contact@exemple.test', ''],
    ];
    const r = buildImportRows(data, ['legal_name', 'siret', 'postal_code', 'email', 'website'], 'repairer', 'test.csv', 'T');
    expect(r.rows).toHaveLength(2);
    const a = r.rows[0];
    expect(a.match_key).toBe('siret:00011122200011');
    expect(a.payload.company.fields.siren).toMatchObject({ v: '000111222', src: 'import', lvl: 'declare' });
    expect(a.payload.establishment.fields.email).toBeUndefined();
    expect(a.payload.establishment.fields.website?.v).toBe('https://exemple.test');
    expect(r.rows[1].match_key).toBe('import:transports demo|75001');
    expect(r.warnings.join(' ')).toMatch(/e-mail invalide/);
    expect(r.warnings.join(' ')).toMatch(/doublon/);
    expect(r.warnings.join(' ')).toMatch(/SIRET invalide/);
    expect(r.warnings.join(' ')).toMatch(/hors Yvelines/);
  });
});
