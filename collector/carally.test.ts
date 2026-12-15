import { describe, expect, it } from 'vitest';
import { FIXTURE, MAX_PAGES, OVERLAP_MIN, PAGE, PAGE_SQL, maxCursor, readAll, sanitize, startCursor, type ExportRow } from './carally.ts';

const row = (i: number): ExportRow => ({ ...FIXTURE[0], carally_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  changed_at: new Date(Date.UTC(2026, 11, 1) + i * 1000).toISOString() });

describe('synchro CarAlly', () => {
  it('ne garde que les colonnes prévues et des SIRET valides', () => {
    const r = sanitize([{ ...FIXTURE[0], legal_name: 'NE DOIT PAS PASSER' }, { siret: 'abc' }]);
    expect(r).toHaveLength(1);
    expect(r[0]).not.toHaveProperty('legal_name');
    expect(() => sanitize({})).toThrow();
  });
  it('relit une marge de recouvrement, ou tout en passage complet', () => {
    expect(startCursor(null, false).at).toBe('1970-01-01T00:00:00Z');
    expect(startCursor('2026-12-15T10:00:00Z', true).at).toBe('1970-01-01T00:00:00Z');
    expect(new Date(startCursor('2026-12-15T10:00:00Z', false).at).getTime()).toBe(Date.parse('2026-12-15T10:00:00Z') - OVERLAP_MIN * 60_000);
  });
  it('pagine par curseur (changed_at, id) et s’arrête au plafond', async () => {
    const all = Array.from({ length: PAGE * 2 + 3 }, (_, i) => row(i));
    const seen: string[] = [];
    const read = async (c: { at: string; id: string }) => {
      seen.push(c.at);
      return all.filter((r) => r.changed_at > c.at || (r.changed_at === c.at && r.carally_id > c.id)).slice(0, PAGE);
    };
    const r = await readAll(read, startCursor(null, true));
    expect(r.complete).toBe(true);
    expect(r.rows).toHaveLength(all.length);
    expect(seen).toHaveLength(3);
    const many = await readAll(async () => Array.from({ length: PAGE }, (_, i) => row(i)), startCursor(null, true));
    expect(many.complete).toBe(false);
    expect(many.rows).toHaveLength(PAGE * MAX_PAGES);
  });
  it('avance le curseur sans jamais reculer', () => {
    expect(maxCursor(null, [])).toBeNull();
    expect(maxCursor('2026-12-10T00:00:00Z', [row(0)])).toBe('2026-12-10T00:00:00.000Z');
    expect(maxCursor('2026-11-01T00:00:00Z', [row(5), row(2)])).toBe(row(5).changed_at);
  });
  it('requête en lecture sur la seule vue, valeurs en variables psql', () => {
    expect(PAGE_SQL).toContain('from growth.growth_export');
    expect(PAGE_SQL).toContain(":'cur_at'");
    expect(PAGE_SQL).not.toMatch(/insert|update|delete|legal_name/i);
  });
});
