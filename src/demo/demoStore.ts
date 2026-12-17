import type { DataStore } from '../data/store';
import type {
  BulkPatch, CollectionResult, Company, Establishment, ImportSummary, NewResult, PayloadField, Provenance, ResultFilters, Segment, Settings,
} from '../data/types';
import { normalize } from '../lib/filters';
const norm = (s: string | null | undefined) => normalize(s ?? '');
import { matchesFilters } from '../lib/filters';
import { buildSeed, DEMO_VERSION, type DemoState } from './seed';
import type { CarallyAccount } from '../data/types';
import { isActive, isLinked, matchAccount, targetStatus } from '../lib/carally';
import type { AddRecipientsSummary, Campaign, CampaignRecipient, Channel, EmailTemplate, SendResult, Suppression, UnsubscribeResult } from '../data/types';
import { afterSend, blockReason, cleanEmail, companyLabel, findSuppression, isDue, parisDayStart, pickEmail } from '../lib/campaigns';
import { DEFAULT_TEMPLATES } from '../lib/defaultTemplates';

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

  async bulkUpdate(companyIds: string[], patch: BulkPatch, onProgress?: (done: number, total: number) => void) {
    let n = 0;
    for (const id of companyIds) {
      const c = this.s.companies.find((x) => x.id === id);
      if (!c) continue;
      if ('status_id' in patch && c.status_id !== patch.status_id) {
        this.s.statusHistory.push({ id: uid(), company_id: id, old_status_id: c.status_id, new_status_id: patch.status_id ?? null, author_id: this.me(), changed_at: now() });
        c.status_id = patch.status_id ?? null;
      }
      if ('owner_id' in patch) c.owner_id = patch.owner_id ?? null;
      if ('archived' in patch) c.archived_at = patch.archived ? (c.archived_at ?? now()) : null;
      c.updated_at = now(); n++;
    }
    this.persist(); onProgress?.(n, companyIds.length);
    return n;
  }

  // --- S03 bis : vues enregistrées ---
  async listViews(segment: Segment) {
    return clone((this.s.views ?? []).filter((v) => v.segment === segment).sort((a, b) => a.name.localeCompare(b.name, 'fr')));
  }
  async saveView(v: Parameters<DataStore['saveView']>[0]) {
    if (!v.name.trim()) throw new Error('Donnez un nom à la vue.');
    this.s.views ??= [];
    const ex = v.id && this.s.views.find((x) => x.id === v.id);
    if (ex) { Object.assign(ex, { name: v.name.trim(), filters: clone(v.filters) }); this.persist(); return ex.id; }
    const id = uid();
    this.s.views.push({ id, name: v.name.trim(), segment: v.segment, filters: clone(v.filters), owner_id: this.me(), shared: true });
    this.persist();
    return id;
  }
  async deleteView(id: string) { this.s.views = (this.s.views ?? []).filter((v) => v.id !== id); this.persist(); }

  // --- S02 : collecte (mode démo, même logique que la fonction SQL import_collection_results) ---
  async listJobs() { return clone([...this.s.jobs].sort((a, b) => b.created_at.localeCompare(a.created_at))); }
  async requestCollection(params: { sources: string[]; segments: Segment[] }) {
    if (this.s.jobs.some((j) => j.kind === 'collecte' && (j.state === 'en_attente' || j.state === 'en_cours'))) {
      throw new Error('Une collecte est déjà en attente ou en cours.');
    }
    this.s.jobs.push({ id: uid(), kind: 'collecte', label: 'Demandée depuis l’application', params, state: 'en_attente',
      counters: {}, error: null, started_at: null, finished_at: null, created_at: now() });
    this.persist();
  }
  async cancelJob(jobId: string) {
    const j = this.s.jobs.find((x) => x.id === jobId && x.state === 'en_attente');
    if (j) { j.state = 'annulee'; this.persist(); }
  }
  async listResults(jobId: string, f: ResultFilters) {
    return clone(this.s.results.filter((r) => r.job_id === jobId && (!f.status || r.status === f.status)
      && (!f.segment || r.segment === f.segment) && (!f.hideExcluded || !r.excluded_reason))
      .sort((a, b) => a.display_name.localeCompare(b.display_name, 'fr')));
  }
  async ignoreResults(ids: string[]) {
    for (const r of this.s.results) if (ids.includes(r.id)) r.status = 'ignore';
    this.persist();
  }
  async createImportJob(label: string, rows: NewResult[]) {
    const jobId = uid();
    this.s.jobs.push({ id: jobId, kind: 'import_csv', label, params: {}, state: 'terminee', counters: { total: rows.length },
      error: null, started_at: now(), finished_at: now(), created_at: now() });
    for (const r of rows) {
      this.s.results.push({ ...r, id: uid(), job_id: jobId, sources: ['import'], action: 'nouveau', excluded_reason: null,
        status: 'a_valider', company_id: null, message: null });
    }
    this.persist();
    return jobId;
  }
  async listProposals() {
    return clone(this.s.proposals.filter((p) => p.status === 'a_valider').map((p) => {
      const c = this.s.companies.find((x) => x.id === p.company_id);
      return { ...p, company_name: c?.display_name || c?.legal_name };
    }));
  }
  async decideProposal(id: string, accept: boolean) {
    const p = this.s.proposals.find((x) => x.id === id && x.status === 'a_valider');
    if (!p) throw new Error('Proposition introuvable ou déjà traitée');
    if (accept) {
      const target = p.entity_type === 'company' ? this.s.companies.find((c) => c.id === p.entity_id) : this.s.establishments.find((e) => e.id === p.entity_id);
      if (target) (target as unknown as Record<string, unknown>)[p.field] = castValue(p.field, p.value);
      const prov = this.s.provenance.find((x) => x.entity_id === p.entity_id && x.field === p.field);
      if (prov) Object.assign(prov, { value: p.value, source: p.source, source_url: p.source_url, level: p.level, collected_at: p.collected_at, manual_lock: false });
    }
    p.status = accept ? 'accepte' : 'refuse';
    this.persist();
  }
  async importResults(ids: string[], onProgress?: (done: number, total: number) => void): Promise<ImportSummary> {
    const sum: ImportSummary = { importes: 0, nouvelles: 0, erreurs: 0, propositions: 0 };
    for (const r of this.s.results) {
      if (!ids.includes(r.id) || (r.status !== 'a_valider' && r.status !== 'erreur')) continue;
      try {
        const res = this.importOne(r);
        Object.assign(r, { status: 'importe', company_id: res.companyId, message: res.proposals ? `${res.proposals} proposition(s) sur des champs verrouillés` : null });
        sum.importes++; if (res.created) sum.nouvelles++; sum.propositions += res.proposals;
      } catch (e) {
        Object.assign(r, { status: 'erreur', message: (e as Error).message });
        sum.erreurs++;
      }
    }
    this.persist();
    onProgress?.(ids.length, ids.length);
    return sum;
  }

  private importOne(r: CollectionResult) {
    const cf = r.payload.company?.fields ?? {};
    const ef = r.payload.establishment?.fields ?? {};
    const siren = cf.siren?.v ?? null; const siret = ef.siret?.v ?? null; const osm = r.payload.establishment?.osm_ref ?? null;
    let est = (siret && this.s.establishments.find((e) => e.siret === siret)) || (osm && this.s.establishments.find((e) => e.osm_ref === osm)) || undefined;
    let company = est ? this.s.companies.find((c) => c.id === est!.company_id) : undefined;
    if (!company && siren) company = this.s.companies.find((c) => c.siren === siren);
    if (!company && !siren && !siret && !osm) {
      const name = norm(cf.legal_name?.v); const cp = ef.postal_code?.v ?? null;
      company = this.s.companies.find((c) => norm(c.legal_name) === name
        && this.s.establishments.some((e) => e.company_id === c.id && (e.postal_code ?? null) === cp));
      if (company) est = this.s.establishments.find((e) => e.company_id === company!.id && (e.postal_code ?? null) === cp);
    }
    if (!est && company && !siret && !osm) {
      const cid = company.id;
      est = this.s.establishments.filter((e) => e.company_id === cid).sort((a, b) => Number(b.is_head_office) - Number(a.is_head_office))[0];
    }
    if (est && siren && company && !company.siren && this.s.companies.some((c) => c.siren === siren && c.id !== company!.id)) {
      throw new Error(`Doublon : la fiche OpenStreetMap existe à part de l'entreprise SIREN ${siren} (fusion manuelle)`);
    }
    let created = false;
    if (!company) {
      const status = this.s.statuses.filter((x) => x.segment === r.segment && x.active).sort((a, b) => a.sort_order - b.sort_order)[0];
      company = {
        id: uid(), segment: r.segment, siren, legal_name: cf.legal_name?.v ?? r.display_name, display_name: null, legal_form: null, naf: null,
        headcount_range: null, founded_on: null, admin_state: null, is_network: null, opposition_prospection: false,
        status_id: status?.id ?? null, priority: null, owner_id: null, score: null, is_demo: true, archived_at: null, created_at: now(), updated_at: now(),
      };
      this.s.companies.push(company);
      if (company.status_id) this.s.statusHistory.push({ id: uid(), company_id: company.id, old_status_id: null, new_status_id: company.status_id, author_id: this.me(), changed_at: now() });
      created = true;
    }
    if (!est) {
      est = {
        id: uid(), company_id: company.id, siret, trade_name: null, address: null, postal_code: null, city: null, department: null,
        lat: null, lon: null, diffusible: true, is_head_office: false, phone: null, email: null, website: null, osm_ref: osm,
      };
      this.s.establishments.push(est);
    } else if (osm && !est.osm_ref) est.osm_ref = osm;
    let proposals = this.applyFields('company', company as unknown as Record<string, unknown>, company.id, cf);
    proposals += this.applyFields('establishment', est as unknown as Record<string, unknown>, company.id, ef);
    for (const c of r.payload.categories ?? []) {
      const cat = this.s.categories.find((x) => x.segment === r.segment && x.label === c.label && x.active);
      if (cat && !this.s.establishmentCategories.some((x) => x.establishment_id === est!.id && x.category_id === cat.id)) {
        this.s.establishmentCategories.push({ establishment_id: est.id, category_id: cat.id, confidence: c.confidence, source: c.source });
      }
    }
    return { companyId: company.id, created, proposals };
  }

  private applyFields(entity_type: 'company' | 'establishment', target: Record<string, unknown>, companyId: string, fields: Record<string, PayloadField>) {
    let n = 0;
    for (const [field, f] of Object.entries(fields)) {
      if (f.v === null || f.v === undefined) continue;
      const id = target.id as string;
      const prov = this.s.provenance.find((p) => p.entity_id === id && p.field === field);
      if (prov?.manual_lock) {
        const refused = this.s.proposals.some((p) => p.entity_id === id && p.field === field && p.status === 'refuse' && p.value === f.v);
        if (prov.value !== f.v && !refused) {
          const pending = this.s.proposals.find((p) => p.entity_id === id && p.field === field && p.source === f.src && p.status === 'a_valider');
          const rec = { company_id: companyId, entity_type, entity_id: id, field, value: f.v, current_value: prov.value,
            source: f.src, source_url: f.url ?? null, level: f.lvl, collected_at: f.at ?? now(), status: 'a_valider' as const };
          if (pending) Object.assign(pending, rec); else this.s.proposals.push({ id: uid(), ...rec });
          n++;
        }
        continue;
      }
      target[field] = castValue(field, f.v);
      const rec: Provenance = { id: prov?.id ?? uid(), entity_type, entity_id: id, field, value: f.v, source: f.src,
        source_url: f.url ?? null, level: f.lvl, collected_at: f.at ?? now(), manual_lock: false };
      if (prov) Object.assign(prov, rec); else this.s.provenance.push(rec);
    }
    return n;
  }

  // S04 — Synchro CarAlly simulée (comptes fictifs, aucune connexion à CarAlly).
  async listCarallyAccounts() {
    return clone((this.s.carally ?? []).map((a) => {
      const c = this.s.companies.find((x) => x.id === a.company_id);
      return { ...a, company_name: c ? c.display_name || c.legal_name : null };
    }).sort((a, b) => b.signed_up_at.localeCompare(a.signed_up_at)));
  }
  async getCarallyAccountForCompany(companyId: string) {
    const a = (this.s.carally ?? []).find((x) => x.company_id === companyId && ['auto', 'valide', 'a_verifier'].includes(x.match_status));
    return a ? clone(a) : null;
  }
  async listSyncRuns(kind: 'carally' | 'gmail' = 'carally') { if (kind === 'gmail') return []; return clone([...(this.s.syncRuns ?? [])].sort((a, b) => b.started_at.localeCompare(a.started_at))); }

  /** Effets uniques sur la fiche (historique + statut), comme carally_apply_effects. */
  private carallyEffects(a: CarallyAccount): string[] {
    const done: string[] = [];
    const c = this.s.companies.find((x) => x.id === a.company_id);
    if (!c || !isLinked(a)) return done;
    const apply = this.s.settings.carally_sync?.apply_status ?? true;
    const move = (step: 'inscription' | 'activation') => {
      const cur = this.s.statuses.find((x) => x.id === c.status_id) ?? null;
      const t = apply ? targetStatus(step, cur, this.s.statuses, c.segment) : null;
      if (t && t.id !== c.status_id) {
        this.s.statusHistory.push({ id: uid(), company_id: c.id, old_status_id: c.status_id, new_status_id: t.id, author_id: null, changed_at: now() });
        c.status_id = t.id; c.updated_at = now();
      }
    };
    if (!a.signup_applied_at) {
      this.s.interactions.push({ id: uid(), company_id: c.id, kind: 'inscription_detectee', occurred_at: a.signed_up_at,
        author_id: null, content: `Inscription détectée sur CarAlly (synchro simulée, ${a.match_method}).` });
      move('inscription'); a.signup_applied_at = now(); done.push('inscription');
    }
    if (!a.activation_applied_at && isActive(a, c.segment)) {
      this.s.interactions.push({ id: uid(), company_id: c.id, kind: 'activation_detectee', occurred_at: now(),
        author_id: null, content: `Activité détectée sur CarAlly : ${a.requests_count} demande(s), ${a.quotes_count} devis, ${a.bookings_count} réservation(s) confirmée(s).` });
      move('activation'); a.activation_applied_at = now(); done.push('activation');
    }
    return done;
  }

  async decideCarallyMatch(carallyId: string, companyId: string | null, accept: boolean) {
    const a = (this.s.carally ?? []).find((x) => x.carally_id === carallyId);
    if (!a) throw new Error('Compte CarAlly introuvable');
    if (!accept) { Object.assign(a, { match_status: 'rejete', company_id: null, matched_at: now() }); this.persist(); return; }
    if (!companyId || !this.s.companies.some((c) => c.id === companyId)) throw new Error('Fiche introuvable');
    const same = companyId === a.company_id;
    Object.assign(a, { company_id: companyId, match_status: 'valide', match_method: same ? a.match_method : 'manuel', matched_at: now(),
      signup_applied_at: same ? a.signup_applied_at : null, activation_applied_at: same ? a.activation_applied_at : null });
    this.carallyEffects(a);
    this.persist();
  }

  async simulateCarallySync() {
    const list = (this.s.carally ??= []);
    const stamp = now();
    const base = (siret: string, segment: 'repairer' | 'fleet', i: number): CarallyAccount => ({
      carally_id: `demo-carally-${i}`, siret, siren: siret.slice(0, 9), segment, can_request: segment === 'fleet', can_repair: segment === 'repairer',
      department: '78', signed_up_at: new Date(Date.now() - (i + 1) * 86_400_000).toISOString(), verification_status: 'pending', verified_at: null,
      suspended: false, requests_count: 0, first_request_at: null, quotes_count: 0, first_quote_at: null, bookings_count: 0, first_booking_at: null,
      last_activity_at: null, changed_at: stamp, company_id: null, match_method: null, match_status: 'sans_fiche', matched_at: null,
      signup_applied_at: null, activation_applied_at: null, synced_at: stamp,
    });
    if (!list.length) {
      const withSiret = (seg: 'repairer' | 'fleet') => this.s.establishments.filter((e) => e.siret && this.s.companies.find((c) => c.id === e.company_id)?.segment === seg);
      const [r1, r2] = withSiret('repairer');
      const [f1] = withSiret('fleet');
      if (r1) list.push(base(r1.siret!, 'repairer', 1));
      if (r2) list.push({ ...base(r2.siret!, 'repairer', 2), quotes_count: 1, first_quote_at: stamp, last_activity_at: stamp });
      if (f1) list.push({ ...base(`${f1.siret!.slice(0, 9)}99999`, 'fleet', 3), requests_count: 2, first_request_at: stamp, last_activity_at: stamp });
      list.push(base('00099999900011', 'repairer', 4));
    } else {
      // Passage suivant : le premier compte rapproché sans activité envoie un devis.
      const a = list.find((x) => isLinked(x) && !x.activation_applied_at && x.segment === 'repairer');
      if (a) Object.assign(a, { quotes_count: a.quotes_count + 1, first_quote_at: a.first_quote_at ?? stamp, last_activity_at: stamp, changed_at: stamp });
    }
    const stats = { lignes: list.length, rapproches_siret: 0, a_verifier: 0, inscriptions: 0, activations: 0 };
    for (const a of list) {
      if (['sans_fiche', 'auto', 'a_verifier'].includes(a.match_status)) {
        const m = matchAccount(a.siret, this.s.companies, this.s.establishments, true);
        if (m.company_id !== a.company_id) a.matched_at = stamp;
        Object.assign(a, m);
        if (m.match_status === 'auto') stats.rapproches_siret++; else if (m.match_status === 'a_verifier') stats.a_verifier++;
      }
      a.synced_at = stamp;
      const fx = this.carallyEffects(a);
      if (fx.includes('inscription')) stats.inscriptions++;
      if (fx.includes('activation')) stats.activations++;
    }
    (this.s.syncRuns ??= []).push({ id: uid(), mode: 'dry', status: 'ok', started_at: stamp, finished_at: now(), rows_read: list.length, stats, error: null });
    this.persist();
    return stats;
  }

  // -------------------------------------------------------------------------
  // S05 — Campagnes (simulation). Mêmes règles que les fonctions SQL.
  // -------------------------------------------------------------------------
  private templates() {
    return (this.s.templates ??= DEFAULT_TEMPLATES.map((t) => ({ ...t, id: uid(), updated_at: now() })));
  }
  private camps() { return (this.s.campaigns ??= []); }
  private recips() { return (this.s.recipients ??= []); }
  private msgs() { return (this.s.messages ??= []); }
  private supps() { return (this.s.suppressions ??= []); }
  private blockFor(companyId: string, email: string | null) {
    const c = this.s.companies.find((x) => x.id === companyId);
    if (!c) return 'Fiche supprimée';
    return blockReason(c, this.s.statuses.find((st) => st.id === c.status_id), findSuppression(this.supps(), email, c.siren));
  }
  /** Équivalent des déclencheurs : statut qui arrête, archivage, exclusion → séquence arrêtée. */
  private sweepStops() {
    let changed = false;
    for (const r of this.recips()) {
      if (r.state !== 'actif') continue;
      const why = this.blockFor(r.company_id, r.email);
      if (why) { Object.assign(r, { state: 'arrete', stop_reason: why, next_due_at: null }); changed = true; }
    }
    if (changed) this.persist();
  }
  private withLabels(r: CampaignRecipient): CampaignRecipient {
    const c = this.s.companies.find((x) => x.id === r.company_id);
    const ests = this.s.establishments.filter((e) => e.company_id === r.company_id);
    const head = ests.find((e) => e.is_head_office) ?? ests[0] ?? null;
    return { ...r, company_name: c ? companyLabel(c, head) : '', city: head?.city ?? null,
      contact_name: this.s.contacts.find((k) => k.id === r.contact_id)?.full_name ?? null };
  }

  async listTemplates() { return clone([...this.templates()].sort((a, b) => a.name.localeCompare(b.name))); }
  async saveTemplate(t: Parameters<DataStore['saveTemplate']>[0]) {
    if (!t.name.trim() || !t.subject.trim() || !t.body.trim()) throw new Error('Nom, objet et message sont obligatoires.');
    const ex = t.id && this.templates().find((x) => x.id === t.id);
    if (ex) { Object.assign(ex, t, { updated_at: now() }); this.persist(); return ex.id; }
    const rec: EmailTemplate = { active: true, ...t, id: uid(), updated_at: now() };
    this.templates().push(rec); this.persist(); return rec.id;
  }
  async listCampaigns() { return clone([...this.camps()].sort((a, b) => b.created_at.localeCompare(a.created_at))); }
  async getCampaign(id: string) { return clone(this.camps().find((c) => c.id === id) ?? null); }
  async saveCampaign(c: Parameters<DataStore['saveCampaign']>[0]) {
    const ex = c.id && this.camps().find((x) => x.id === c.id);
    const { simulation: _s, manual, auto, ...rest } = c;
    // Le mode (simulation ou envoi manuel) est fixé à la création, comme en base.
    if (ex) { Object.assign(ex, rest, { updated_at: now() }); this.persist(); return ex.id; }
    const rec: Campaign = { status: 'brouillon', daily_cap: null, sender_name: 'Thomas – CarAlly', signup_url: 'https://carally.fr',
      ...rest, simulation: !manual && !auto, manual: !!manual && !auto, id: uid(), created_at: now(), updated_at: now() };
    this.camps().push(rec); this.persist(); return rec.id;
  }
  async setCampaignStatus(id: string, status: Campaign['status']) {
    const c = this.camps().find((x) => x.id === id);
    if (!c) throw new Error('Campagne introuvable');
    c.status = status; c.updated_at = now(); this.persist();
  }
  async addRecipients(campaignId: string, companyIds: string[]): Promise<AddRecipientsSummary> {
    const camp = this.camps().find((x) => x.id === campaignId);
    if (!camp) throw new Error('Campagne introuvable');
    if (camp.status === 'terminee') throw new Error('Campagne terminée');
    const out: AddRecipientsSummary = { added: 0, skipped: {} };
    const skip = (k: keyof AddRecipientsSummary['skipped']) => { out.skipped[k] = (out.skipped[k] ?? 0) + 1; };
    for (const id of companyIds) {
      const c = this.s.companies.find((x) => x.id === id);
      if (!c) continue;
      if (this.recips().some((r) => r.campaign_id === campaignId && r.company_id === id)) { skip('deja'); continue; }
      if (c.segment !== camp.segment) { skip('autre_segment'); continue; }
      const picked = pickEmail(this.s.contacts.filter((k) => k.company_id === id), this.s.establishments.filter((e) => e.company_id === id));
      const why = this.blockFor(id, picked?.email ?? null);
      if (why?.startsWith('Fiche archivée')) { skip('archive'); continue; }
      if (why?.startsWith('Statut')) { skip('statut'); continue; }
      if (why?.startsWith('Exclusion')) { skip('exclusion'); continue; }
      if (!picked) { skip('sans_email'); continue; }
      this.recips().push({ id: uid(), campaign_id: campaignId, company_id: id, contact_id: picked.contact_id, email: picked.email, phone: picked.phone,
        next_step: 0, next_due_at: now(), state: 'actif', stop_reason: null, opposition: c.opposition_prospection,
        unsubscribe_token: uid(), added_at: now(), last_sent_at: null });
      out.added++;
    }
    this.persist();
    return out;
  }
  async listRecipients(campaignId: string) {
    this.sweepStops();
    return clone(this.recips().filter((r) => r.campaign_id === campaignId).map((r) => this.withLabels(r)));
  }
  async listRecipientsForCompany(companyId: string) {
    this.sweepStops();
    return clone(this.recips().filter((r) => r.company_id === companyId)
      .map((r) => ({ ...r, campaign_name: this.camps().find((c) => c.id === r.campaign_id)?.name ?? '' })));
  }
  async stopRecipient(id: string, state: 'repondu' | 'arrete', reason: string) {
    const r = this.recips().find((x) => x.id === id);
    if (!r) throw new Error('Destinataire introuvable');
    Object.assign(r, { state, stop_reason: reason.slice(0, 300) }); this.persist();
  }
  async removeRecipient(id: string) {
    if (this.msgs().some((m) => m.recipient_id === id)) throw new Error('Retrait impossible : un message a déjà été enregistré pour ce destinataire (utilisez « Arrêter »).');
    this.s.recipients = this.recips().filter((r) => r.id !== id); this.persist();
  }
  async recordSend(recipientId: string, subject: string, body: string, channel: Channel = 'email'): Promise<SendResult> {
    const r = this.recips().find((x) => x.id === recipientId);
    if (!r) throw new Error('Destinataire introuvable');
    const camp = this.camps().find((c) => c.id === r.campaign_id)!;
    if (camp.status !== 'active') return { ok: false, reason: `Campagne non active (${camp.status})` };
    if (r.state !== 'actif') return { ok: false, reason: 'Destinataire hors séquence' };
    if (!isDue(r)) return { ok: false, reason: 'Étape pas encore due' };
    const auto = !camp.simulation && !camp.manual;
    if (auto && channel !== 'email') return { ok: false, reason: 'L’envoi automatique se fait par e-mail seulement' };
    if (channel === 'email' && !r.email) return { ok: false, reason: 'Pas d’adresse e-mail pour ce destinataire' };
    if (channel === 'whatsapp' && !r.phone) return { ok: false, reason: 'Pas de portable pour ce destinataire' };
    const mode = camp.simulation ? 'simulation' : auto ? 'reel' : 'manuel';
    const why = this.blockFor(r.company_id, r.email);
    if (why) { Object.assign(r, { state: 'arrete', stop_reason: why, next_due_at: null }); this.persist(); return { ok: false, reason: why }; }
    const cap = camp.daily_cap ?? this.s.settings.email_daily_cap ?? 20;
    const start = parisDayStart().getTime();
    if (this.msgs().filter((m) => m.mode === mode && new Date(m.sent_at).getTime() >= start).length >= cap) return { ok: false, reason: `Plafond du jour atteint (${cap})` };
    if (!camp.steps[r.next_step]) return { ok: false, reason: 'Aucune étape à envoyer' };
    if (!subject.trim() || subject.length > 200) throw new Error('Objet invalide');
    if (mode === 'simulation' && !body.includes(r.unsubscribe_token)) throw new Error('Lien de désinscription absent du message');
    const id = uid(); const at = new Date();
    this.msgs().push({ id, campaign_id: camp.id, recipient_id: r.id, company_id: r.company_id, step: r.next_step,
      to_email: channel === 'whatsapp' ? `+${r.phone}` : r.email!, channel,
      subject: subject.trim(), body, mode, status: mode === 'simulation' ? 'simule' : mode === 'reel' ? 'a_envoyer' : 'envoye', sent_at: at.toISOString(),
      queued_at: mode === 'reel' ? at.toISOString() : null, created_by: this.me() });
    if (mode === 'manuel') {
      this.s.interactions.push({ id: uid(), company_id: r.company_id, kind: channel === 'whatsapp' ? 'sms_manuel' : 'email_envoye', occurred_at: at.toISOString(),
        author_id: this.me(), content: `Campagne « ${camp.name} », étape ${r.next_step + 1}/${camp.steps.length} (${channel === 'whatsapp' ? 'WhatsApp' : 'e-mail'}) : ${subject.trim()}` });
    }
    Object.assign(r, afterSend(camp.steps, r.next_step, at), { last_sent_at: at.toISOString() });
    this.persist();
    return { ok: true, message_id: id, queued: mode === 'reel' };
  }
  async cancelQueued(messageId: string) {
    const m = this.msgs().find((x) => x.id === messageId && x.status === 'a_envoyer');
    if (!m) return false;
    Object.assign(m, { status: 'annule', last_error: 'Annulé avant envoi' }); this.persist(); return true;
  }
  async simulateTime(campaignId: string, days: number) {
    if (!Number.isInteger(days) || days < 1 || days > 30) throw new Error('Entre 1 et 30 jours');
    if (!this.camps().find((c) => c.id === campaignId)?.simulation) throw new Error('Campagne réelle : impossible');
    let n = 0;
    for (const r of this.recips()) {
      if (r.campaign_id !== campaignId || r.state !== 'actif' || !r.next_due_at) continue;
      r.next_due_at = new Date(new Date(r.next_due_at).getTime() - days * 86_400_000).toISOString(); n++;
    }
    this.persist(); return n;
  }
  async listMessages(f: { campaignId?: string; companyId?: string }) {
    return clone(this.msgs().filter((m) => (!f.campaignId || m.campaign_id === f.campaignId) && (!f.companyId || m.company_id === f.companyId))
      .sort((a, b) => b.sent_at.localeCompare(a.sent_at)));
  }
  async countMessagesToday() {
    const start = parisDayStart().getTime();
    return this.msgs().filter((m) => new Date(m.sent_at).getTime() >= start).length;
  }
  async listSuppressions() { return clone([...this.supps()].sort((a, b) => b.created_at.localeCompare(a.created_at))); }
  async addSuppression(s: Pick<Suppression, 'kind' | 'value' | 'reason' | 'note'>) {
    const value = s.value.trim().toLowerCase();
    if (s.kind === 'email' && !cleanEmail(value)) throw new Error('Adresse e-mail invalide.');
    if (s.kind === 'siren' && !/^[0-9]{9}$/.test(value)) throw new Error('SIREN invalide (9 chiffres).');
    if (s.kind === 'domaine' && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(value)) throw new Error('Domaine invalide (ex. exemple.fr).');
    if (this.supps().some((x) => x.kind === s.kind && x.value === value)) throw new Error('Cette valeur est déjà dans la liste d’exclusion.');
    this.supps().push({ ...s, value, id: uid(), created_at: now() });
    this.persist();
    this.sweepStops();
  }
  async removeSuppression(id: string) {
    const me = this.s.users.find((u) => u.user_id === this.me());
    if (me?.role !== 'admin') throw new Error('Seul un administrateur peut retirer une exclusion.');
    this.s.suppressions = this.supps().filter((x) => x.id !== id); this.persist();
  }
  async unsubscribe(token: string): Promise<UnsubscribeResult> {
    const r = this.recips().find((x) => x.unsubscribe_token === token);
    if (!r) return 'invalide';
    if (this.camps().find((c) => c.id === r.campaign_id)?.simulation !== false) return 'simulation';
    const siren = this.s.companies.find((c) => c.id === r.company_id)?.siren ?? null;
    const [kind, value] = r.email ? ['email', r.email] as const : siren ? ['siren', siren] as const : [null, null];
    if (!kind) {
      const active = this.recips().filter((x) => x.company_id === r.company_id && x.state === 'actif');
      if (!active.length) return 'deja';
      active.forEach((x) => Object.assign(x, { state: 'arrete', stop_reason: 'Désinscription', next_due_at: null }));
    } else {
      if (this.supps().some((x) => x.kind === kind && x.value === value)) return 'deja';
      this.supps().push({ id: uid(), kind, value, reason: 'desinscription', note: 'Lien de désinscription', created_at: now() });
    }
    this.s.interactions.push({ id: uid(), company_id: r.company_id, kind: 'objection', occurred_at: now(), author_id: null,
      content: `Désinscription (lien du message) : ${r.email ?? 'WhatsApp'}` });
    this.persist();
    this.sweepStops();
    return 'ok';
  }
}


const BOOL_FIELDS = new Set(['opposition_prospection', 'is_network', 'diffusible', 'is_head_office']);
const NUM_FIELDS = new Set(['lat', 'lon', 'establishments_count']);
function castValue(field: string, v: string | null): unknown {
  if (v === null) return null;
  if (BOOL_FIELDS.has(field)) return v === 'true';
  if (NUM_FIELDS.has(field)) return Number(v);
  return v;

}
