import type { ProspectFilters, ProspectRow } from '../data/types';

export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export function matchesFilters(row: ProspectRow, f: ProspectFilters): boolean {
  const { company: c, establishment: e } = row;
  if (c.segment !== f.segment) return false;
  if (!f.includeArchived && c.archived_at) return false;
  if (f.statusId && c.status_id !== f.statusId) return false;
  if (f.categoryId && !row.categoryIds.includes(f.categoryId)) return false;
  if (f.opposition === 'only' && !c.opposition_prospection) return false;
  if (f.opposition === 'hide' && c.opposition_prospection) return false;
  if (f.contact === 'phone' && !e?.phone) return false;
  if (f.contact === 'email' && !e?.email) return false;
  if (f.contact === 'none' && (e?.phone || e?.email)) return false;
  if (f.city) {
    const city = normalize(f.city);
    if (!e || !(normalize(e.city ?? '').includes(city) || (e.postal_code ?? '').startsWith(f.city.trim()))) return false;
  }
  if (f.search) {
    const q = normalize(f.search);
    const hay = normalize([c.legal_name, c.display_name, c.siren, e?.trade_name, e?.siret, e?.city].filter(Boolean).join(' '));
    if (!hay.includes(q)) return false;
  }
  return true;
}
