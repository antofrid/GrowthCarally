import { describe, expect, it } from 'vitest';
import { DemoStore, type KeyValueStorage } from '../demo/demoStore';
import { DEMO_ADMIN_ID } from '../demo/seed';
import type { CommercialStatus, Company, Establishment } from '../data/types';
import { isActive, matchAccount, targetStatus } from './carally';

class Mem implements KeyValueStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}
const st = (label: string, sort_order: number): CommercialStatus =>
  ({ id: label, segment: 'repairer', label, sort_order, is_final: false, stops_campaigns: false, active: true } as CommercialStatus);
const STATUSES = [st('À contacter', 2), st('Inscrit sur CarAlly', 5), st('Actif sur CarAlly', 6), st('Pas intéressé', 7), st('Ne plus contacter', 8)];

describe('rapprochement CarAlly', () => {
  const companies = [{ id: 'c1', siren: '000111222', is_demo: false }, { id: 'c2', siren: '000333444', is_demo: true }] as Company[];
  const ests = [{ id: 'e1', company_id: 'c1', siret: '00011122200011' }] as Establishment[];
  it('SIRET exact → auto, même SIREN → à vérifier, sinon sans fiche ; fiches démo ignorées en réel', () => {
    expect(matchAccount('00011122200011', companies, ests).match_status).toBe('auto');
    expect(matchAccount('00011122299999', companies, ests)).toMatchObject({ company_id: 'c1', match_status: 'a_verifier' });
    expect(matchAccount('00033344400011', companies, ests).match_status).toBe('sans_fiche');
    expect(matchAccount('00033344400011', companies, ests, true).match_status).toBe('a_verifier');
  });
  it('ne rétrograde jamais et ne touche pas « Ne plus contacter »', () => {
    expect(targetStatus('inscription', STATUSES[0], STATUSES, 'repairer')?.label).toBe('Inscrit sur CarAlly');
    expect(targetStatus('inscription', STATUSES[2], STATUSES, 'repairer')).toBeNull();
    expect(targetStatus('activation', STATUSES[3], STATUSES, 'repairer')?.label).toBe('Actif sur CarAlly');
    expect(targetStatus('activation', STATUSES[4], STATUSES, 'repairer')).toBeNull();
    expect(targetStatus('inscription', null, STATUSES, 'repairer')?.label).toBe('Inscrit sur CarAlly');
  });
  it('activité selon le type', () => {
    expect(isActive({ requests_count: 2, quotes_count: 0, bookings_count: 0 }, 'repairer')).toBe(false);
    expect(isActive({ requests_count: 2, quotes_count: 0, bookings_count: 0 }, 'fleet')).toBe(true);
  });
});

describe('synchro simulée (démo)', () => {
  it('détecte inscriptions et activation une seule fois, puis la validation manuelle', async () => {
    const store = new DemoStore(new Mem(), () => DEMO_ADMIN_ID);
    const s1 = await store.simulateCarallySync();
    expect(s1).toMatchObject({ lignes: 4, rapproches_siret: 2, a_verifier: 1, inscriptions: 2, activations: 1 });
    const acc = await store.listCarallyAccounts();
    const linked = acc.filter((a) => a.match_status === 'auto');
    const statuses = await store.listStatuses();
    for (const a of linked) {
      const d = (await store.getCompany(a.company_id!))!;
      const label = statuses.find((x) => x.id === d.company.status_id)?.label;
      expect(['Inscrit sur CarAlly', 'Actif sur CarAlly']).toContain(label);
      expect(d.interactions.filter((i) => i.kind === 'inscription_detectee')).toHaveLength(1);
    }
    const s2 = await store.simulateCarallySync();
    expect(s2).toMatchObject({ inscriptions: 0, activations: 1 });
    const s3 = await store.simulateCarallySync();
    expect(s3).toMatchObject({ inscriptions: 0, activations: 0 });

    const check = acc.find((a) => a.match_status === 'a_verifier')!;
    await store.decideCarallyMatch(check.carally_id, check.company_id, true);
    const d = (await store.getCompany(check.company_id!))!;
    expect(statuses.find((x) => x.id === d.company.status_id)?.label).toBe('Client actif');
    const none = acc.find((a) => a.match_status === 'sans_fiche')!;
    await store.decideCarallyMatch(none.carally_id, null, false);
    await store.simulateCarallySync();
    expect((await store.listCarallyAccounts()).find((a) => a.carally_id === none.carally_id)?.match_status).toBe('rejete');
    expect((await store.listSyncRuns())).toHaveLength(4);
  });
});
