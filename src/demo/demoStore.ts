import type { DataStore } from '../data/store';
import type { Company, Establishment, Provenance, Settings } from '../data/types';
import { matchesFilters } from '../lib/filters';
import { buildSeed, DEMO_VERSION, type DemoState } from './seed';

const KEY = 'carally-growth-demo';

export interface KeyValueStorage { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

/** Mode démo : tout reste dans le navigateur (localStorage), données fictives uniquement. */
export class DemoStore implements DataStore {
  readonly mode = 'demo' as const;
  private s: DemoState;

  constructor(private storage: KeyValueStorage, private currentUserId: () => string | null) {
    const raw = storage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as DemoState) : null;
    this.s = parsed && parsed.version === DEMO_VERSION ? parsed : buildSeed();
    this.persist();
  }

  reset() { this.s = buildSeed(); this.persist(); }
  private persist() { this.storage.setItem(KEY, JSON.stringify(this.s)); }
  private me() { return this.currentUserId(); }

  private setProvenance(entity_type: Provenance['entity_type'], entity_id: string, field: string, value: string | null) {
    const existing = this.s.provenance.find((p) => p.entity_id === entity_id && p.field === field);
    const rec: Provenance = {
      id: existing?.id ?? uid(), entity_type, entity_id, field, value, source: 'manuel', source_url: null,
      level: value === null ? 'inconnu' : 'verifie', collected_at: now(), manual_lock: true,
    };
    if (existing) Object.assign(existing, rec); else this.s.provenance.push(rec);
  }

  async listUsers() { return clone(this.s.users); }
  async listCategories(segment?: 'repairer' | 'fleet') {
    return clone(this.s.categories.filter((c) => !segment || c.segment === segment).sort((a, b) => a.sort_order - b.sort_order));
  }
  async saveCategory(c: Parameters<DataStore['saveCategory']>[0]) {
    const ex = c.id && this.s.categories.find((x) => x.id === c.id);
    if (ex) Object.assign(ex, c);
    else {
      if (this.s.categories.some((x) => x.segment === c.segment && x.label === c.label)) throw new Error('Cette catégorie existe déjà.');
      const max = Math.max(0, ...this.s.categories.filter((x) => x.segment === c.segment).map((x) => x.sort_order));
      this.s.categories.push({ id: uid(), active: true, sort_order: max + 1, ...c });
    }
    this.persist();
  }
  async listStatuses(segment?: 'repairer' | 'fleet') {
    return clone(this.s.statuses.filter((c) => !segment || c.segment === segment).sort((a, b) => a.sort_order - b.sort_order));
  }
  async saveStatus(st: Parameters<DataStore['saveStatus']>[0]) {
    const ex = st.id && this.s.statuses.find((x) => x.id === st.id);
    if (ex) Object.assign(ex, st);
    else {
      if (this.s.statuses.some((x) => x.segment === st.segment && x.label === st.label)) throw new Error('Ce statut existe déjà.');
      const max = Math.max(0, ...this.s.statuses.filter((x) => x.segment === st.segment).map((x) => x.sort_order));
      this.s.statuses.push({ id: uid(), active: true, is_final: false, stops_campaigns: false, sort_order: max + 1, ...st });
    }
    this.persist();
  }
  async getSettings() { return clone(this.s.settings); }
  async saveSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    const me = this.s.users.find((u) => u.user_id === this.me());
    if (me?.role !== 'admin') throw new Error('Seul un administrateur peut modifier les paramètres.');
    this.s.settings[key] = value; this.persist();
  }

  async listProspects(f: Parameters<DataStore['listProspects']>[0]) {
    const rows = this.s.companies.map((company) => {
      const establishment = this.s.establishments.find((e) => e.company_id === company.id && e.is_head_office)
        ?? this.s.establishments.find((e) => e.company_id === company.id) ?? null;
      const estIds = this.s.establishments.filter((e) => e.company_id === company.id).map((e) => e.id);
      const categoryIds = this.s.establishmentCategories.filter((ec) => estIds.includes(ec.establishment_id)).map((ec) => ec.category_id);
      return { company, establishment, categoryIds };
    });
    return clone(rows.filter((r) => matchesFilters(r, f)).sort((a, b) => a.company.legal_name.localeCompare(b.company.legal_name, 'fr')));
  }

  async getCompany(companyId: string) {
    const company = this.s.companies.find((c) => c.id === companyId);
    if (!company) return null;
    const establishments = this.s.establishments.filter((e) => e.company_id === companyId);
    const estIds = establishments.map((e) => e.id);
    const contacts = this.s.contacts.filter((c) => c.company_id === companyId);
    return clone({
      company, establishments,
      categories: this.s.establishmentCategories.filter((ec) => estIds.includes(ec.establishment_id)),
      contacts,
      fleet: this.s.fleet.find((f) => f.company_id === companyId) ?? null,
      provenance: this.s.provenance.filter((p) => p.entity_id === companyId || estIds.includes(p.entity_id) || contacts.some((c) => c.id === p.entity_id)),
      interactions: this.s.interactions.filter((i) => i.company_id === companyId).sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)),
      statusHistory: this.s.statusHistory.filter((h) => h.company_id === companyId).sort((a, b) => b.changed_at.localeCompare(a.changed_at)),
      tasks: this.s.tasks.filter((t) => t.company_id === companyId),
    });
  }

  async createCompany(c: Parameters<DataStore['createCompany']>[0]) {
    if (c.siren && !/^\d{9}$/.test(c.siren)) throw new Error('Le SIREN doit contenir 9 chiffres.');
    if (c.siren && this.s.companies.some((x) => x.siren === c.siren)) throw new Error('Un prospect avec ce SIREN existe déjà.');
    const id = uid();
    const company: Company = {
      id, segment: c.segment, siren: c.siren || null, legal_name: c.legal_name.trim(), display_name: c.display_name || null,
      legal_form: null, naf: c.naf || null, headcount_range: null, founded_on: null, admin_state: null, is_network: null,
      opposition_prospection: false, status_id: c.status_id ?? null, priority: null, owner_id: this.me(), score: null,
      is_demo: true, archived_at: null, created_at: now(), updated_at: now(),
    };
    this.s.companies.push(company);
    const est: Establishment = {
      id: uid(), company_id: id, siret: null, trade_name: c.display_name || null, address: null, postal_code: c.postal_code || null,
      city: c.city || null, department: c.postal_code ? c.postal_code.slice(0, 2) : null, lat: null, lon: null,
      diffusible: true, is_head_office: true, phone: null, email: null, website: null,
    };
    this.s.establishments.push(est);
    if (c.categoryId) this.s.establishmentCategories.push({ establishment_id: est.id, category_id: c.categoryId, confidence: 'declare', source: 'manuel' });
    for (const f of ['legal_name', 'siren', 'naf'] as const) if (company[f]) this.setProvenance('company', id, f, company[f]);
    for (const f of ['postal_code', 'city'] as const) if (est[f]) this.setProvenance('establishment', est.id, f, est[f]);
    if (company.status_id) this.s.statusHistory.push({ id: uid(), company_id: id, old_status_id: null, new_status_id: company.status_id, author_id: this.me(), changed_at: now() });
    this.persist();
    return id;
  }

  async editCompanyField(companyId: string, field: Parameters<DataStore['editCompanyField']>[1], value: string | null) {
    const c = this.s.companies.find((x) => x.id === companyId);
    if (!c) throw new Error('Prospect introuvable');
    if (field === 'siren' && value && !/^\d{9}$/.test(value)) throw new Error('Le SIREN doit contenir 9 chiffres.');
    if (field === 'legal_name' && !value) throw new Error('La raison sociale est obligatoire.');
    (c as unknown as Record<string, unknown>)[field] = value;
    c.updated_at = now();
    this.setProvenance('company', companyId, field, value);
    this.persist();
  }

  async editEstablishmentField(establishmentId: string, field: Parameters<DataStore['editEstablishmentField']>[1], value: string | null) {
    const e = this.s.establishments.find((x) => x.id === establishmentId);
    if (!e) throw new Error('Établissement introuvable');
    (e as unknown as Record<string, unknown>)[field] = value;
    this.setProvenance('establishment', establishmentId, field, value);
    this.persist();
  }

  async setStatus(companyId: string, statusId: string | null) {
    const c = this.s.companies.find((x) => x.id === companyId);
    if (!c || c.status_id === statusId) return;
    this.s.statusHistory.push({ id: uid(), company_id: companyId, old_status_id: c.status_id, new_status_id: statusId, author_id: this.me(), changed_at: now() });
    c.status_id = statusId; c.updated_at = now();
    this.persist();
  }
  async setOwner(companyId: string, ownerId: string | null) {
    const c = this.s.companies.find((x) => x.id === companyId);
    if (c) { c.owner_id = ownerId; c.updated_at = now(); this.persist(); }
  }
  async setArchived(companyId: string, archived: boolean) {
    const c = this.s.companies.find((x) => x.id === companyId);
    if (c) { c.archived_at = archived ? now() : null; c.updated_at = now(); this.persist(); }
  }
  async addContact(c: Parameters<DataStore['addContact']>[0]) {
    this.s.contacts.push({ ...c, id: uid(), created_at: now() }); this.persist();
  }
  async addInteraction(i: Parameters<DataStore['addInteraction']>[0]) {
    if (i.content && i.content.length > 4000) throw new Error('Texte trop long (4 000 caractères maximum).');
    this.s.interactions.push({ ...i, id: uid(), author_id: this.me() }); this.persist();
  }
  async addTask(t: Parameters<DataStore['addTask']>[0]) {
    this.s.tasks.push({ ...t, id: uid(), done_at: null }); this.persist();
  }
  async setTaskDone(taskId: string, done: boolean) {
    const t = this.s.tasks.find((x) => x.id === taskId);
    if (t) { t.done_at = done ? now() : null; this.persist(); }
  }
  async saveFleetInfo(f: Parameters<DataStore['saveFleetInfo']>[0]) {
    const i = this.s.fleet.findIndex((x) => x.company_id === f.company_id);
    if (i >= 0) this.s.fleet[i] = f; else this.s.fleet.push(f);
    this.persist();
  }
}
