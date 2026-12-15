import { beforeEach, describe, expect, it } from 'vitest';
import { DemoStore, type KeyValueStorage } from './demoStore';
import { DEMO_ADMIN_ID, DEMO_MEMBER_ID } from './seed';

class Mem implements KeyValueStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

let user = DEMO_ADMIN_ID;
let store: DemoStore;
beforeEach(() => { user = DEMO_ADMIN_ID; store = new DemoStore(new Mem(), () => user); });

describe('DemoStore', () => {
  it('contient uniquement des données fictives', async () => {
    const rows = [...await store.listProspects({ segment: 'repairer' }), ...await store.listProspects({ segment: 'fleet' })];
    expect(rows.length).toBe(22);
    expect(rows.every((r) => r.company.is_demo && (!r.company.siren || r.company.siren.startsWith('000')))).toBe(true);
  });

  it('changement de statut → historique attribué', async () => {
    const [row] = await store.listProspects({ segment: 'repairer' });
    const statuses = await store.listStatuses('repairer');
    const target = statuses.find((s) => s.id !== row.company.status_id)!;
    user = DEMO_MEMBER_ID;
    await store.setStatus(row.company.id, target.id);
    const d = (await store.getCompany(row.company.id))!;
    expect(d.company.status_id).toBe(target.id);
    expect(d.statusHistory[0]).toMatchObject({ old_status_id: row.company.status_id, new_status_id: target.id, author_id: DEMO_MEMBER_ID });
  });

  it('correction manuelle → provenance manuelle verrouillée', async () => {
    const [row] = await store.listProspects({ segment: 'fleet' });
    await store.editCompanyField(row.company.id, 'legal_name', 'NOUVEAU NOM');
    const d = (await store.getCompany(row.company.id))!;
    const p = d.provenance.find((x) => x.entity_id === row.company.id && x.field === 'legal_name')!;
    expect(p).toMatchObject({ value: 'NOUVEAU NOM', source: 'manuel', level: 'verifie', manual_lock: true });
  });

  it('refuse un SIREN invalide ou en double', async () => {
    await expect(store.createCompany({ segment: 'repairer', legal_name: 'X', siren: '123' })).rejects.toThrow('9 chiffres');
    await store.createCompany({ segment: 'repairer', legal_name: 'X', siren: '000000999' });
    await expect(store.createCompany({ segment: 'repairer', legal_name: 'Y', siren: '000000999' })).rejects.toThrow('existe déjà');
  });

  it('seul l’admin modifie les paramètres', async () => {
    user = DEMO_MEMBER_ID;
    await expect(store.saveSetting('email_daily_cap', 50)).rejects.toThrow('administrateur');
    user = DEMO_ADMIN_ID;
    await store.saveSetting('email_daily_cap', 50);
    expect((await store.getSettings()).email_daily_cap).toBe(50);
  });

  it('mode simulation et budget 0 € par défaut', async () => {
    const s = await store.getSettings();
    expect(s).toMatchObject({ budget_monthly_eur: 0, email_simulation_mode: true, automation_level: 1 });
  });

  it('archiver retire le prospect de la liste par défaut', async () => {
    const before = await store.listProspects({ segment: 'repairer' });
    await store.setArchived(before[0].company.id, true);
    expect((await store.listProspects({ segment: 'repairer' })).length).toBe(before.length - 1);
    expect((await store.listProspects({ segment: 'repairer', includeArchived: true })).length).toBe(before.length);
  });
});
