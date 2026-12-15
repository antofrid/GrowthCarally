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

describe('DemoStore · collecte', () => {
  it('importe l\'aperçu, respecte le verrou manuel puis accepte une proposition', async () => {
    const [job] = await store.listJobs();
    const results = await store.listResults(job.id, { status: 'a_valider', hideExcluded: true });
    expect(results).toHaveLength(4);
    const r = await store.importResults(results.map((x) => x.id));
    expect(r).toMatchObject({ importes: 4, nouvelles: 4, erreurs: 0 });
    const imported = (await store.listResults(job.id, { status: 'importe' }))[0];
    const d = (await store.getCompany(imported.company_id!))!;
    expect(d.company.is_demo).toBe(true);
    expect(d.provenance.find((p) => p.field === 'siren')).toMatchObject({ source: 'sirene', level: 'verifie', manual_lock: false });
    const est = d.establishments[0];
    await store.editEstablishmentField(est.id, 'city', 'Ville corrigée');

    // Nouvel import CSV de la même entreprise : la ville verrouillée devient une proposition.
    const siret = est.siret!;
    const jobId = await store.createImportJob('test.csv', [{
      match_key: `siret:${siret}`, segment: d.company.segment, display_name: 'X', city: 'Autre',
      payload: { company: { fields: {} }, establishment: { fields: { siret: { v: siret, src: 'import', lvl: 'declare' }, city: { v: 'Autre', src: 'import', lvl: 'declare' } } } },
    }]);
    const [row] = await store.listResults(jobId, {});
    expect((await store.importResults([row.id])).propositions).toBe(1);
    expect((await store.getCompany(d.company.id))!.establishments[0].city).toBe('Ville corrigée');
    const [p] = await store.listProposals();
    await store.decideProposal(p.id, true);
    expect((await store.getCompany(d.company.id))!.establishments[0].city).toBe('Autre');
    expect(await store.listProposals()).toHaveLength(0);
  });
  it('refuse une 2e collecte en attente', async () => {
    await store.requestCollection({ sources: ['sirene'], segments: ['repairer'] });
    await expect(store.requestCollection({ sources: ['sirene'], segments: ['repairer'] })).rejects.toThrow(/déjà/);
  });
});

describe('DemoStore — S03 bis', () => {
  it('action groupée : statut (avec historique), suivi, archivage', async () => {
    const rows = (await store.listProspects({ segment: 'repairer' })).slice(0, 3);
    const ids = rows.map((r) => r.company.id);
    const target = (await store.listStatuses('repairer')).find((s) => s.label === 'À contacter')!;
    expect(await store.bulkUpdate(ids, { status_id: target.id })).toBe(3);
    for (const id of ids) {
      const d = (await store.getCompany(id))!;
      expect(d.company.status_id).toBe(target.id);
    }
    await store.bulkUpdate(ids, { owner_id: DEMO_MEMBER_ID });
    expect((await store.getCompany(ids[0]))!.company.owner_id).toBe(DEMO_MEMBER_ID);
    await store.bulkUpdate(ids, { archived: true });
    const visible = await store.listProspects({ segment: 'repairer' });
    expect(visible.some((r) => ids.includes(r.company.id))).toBe(false);
    await store.bulkUpdate(ids, { archived: false });
    expect((await store.listProspects({ segment: 'repairer' })).length).toBe(visible.length + 3);
  });

  it('vues enregistrées : création, mise à jour, suppression, par segment', async () => {
    const id = await store.saveView({ name: 'Garages à appeler', segment: 'repairer', filters: { contact: 'phone', minScore: 40, sort: 'score' } });
    expect((await store.listViews('repairer')).map((v) => v.name)).toEqual(['Garages à appeler']);
    expect(await store.listViews('fleet')).toEqual([]);
    await store.saveView({ id, name: 'Garages à appeler', segment: 'repairer', filters: { minScore: 60 } });
    expect((await store.listViews('repairer'))[0].filters).toEqual({ minScore: 60 });
    await store.deleteView(id);
    expect(await store.listViews('repairer')).toEqual([]);
  });

  it('règles de score : réservées à l’administrateur', async () => {
    user = DEMO_MEMBER_ID;
    await expect(store.saveSetting('scoring_rules', { repairer: [] })).rejects.toThrow(/administrateur/);
    user = DEMO_ADMIN_ID;
    await store.saveSetting('scoring_rules', { repairer: [] });
    expect((await store.getSettings()).scoring_rules).toEqual({ repairer: [] });
  });
});
