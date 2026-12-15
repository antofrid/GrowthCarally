import type { SupabaseClient } from '@supabase/supabase-js';
import type { DataStore } from './store';
import type {
  AppUser, Category, CommercialStatus, Company, CompanyDetail, Contact, Establishment,
  EstablishmentCategory, FleetInfo, Interaction, Provenance, ProspectRow, Settings, StatusChange, Task,
  CollectionJob, CollectionResult, FieldProposal, ImportSummary, NewResult, ResultFilters, SavedView, BulkPatch,
  CarallyAccount, SyncRun,
} from './types';
import { matchesFilters } from '../lib/filters';

function check<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

const PAGE = 1000;
const LIST_MAX = 10000;
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, (i + 1) * n));

/** Mode réel : accès via la clé anon + session utilisateur ; la sécurité repose sur la RLS. */
export class SupabaseStore implements DataStore {
  readonly mode = 'supabase' as const;
  constructor(private sb: SupabaseClient) {}

  private async manualProvenance(entity_type: Provenance['entity_type'], entity_id: string, field: string, value: string | null) {
    check(await this.sb.from('field_provenance').upsert({
      entity_type, entity_id, field, value, source: 'manuel', source_url: null,
      level: value === null ? 'inconnu' : 'verifie', collected_at: new Date().toISOString(), manual_lock: true,
    }, { onConflict: 'entity_type,entity_id,field' }));
  }

  async listUsers() { return check<AppUser[]>(await this.sb.from('app_users').select('*').order('display_name')); }
  async listCategories(segment?: 'repairer' | 'fleet') {
    let q = this.sb.from('categories').select('*').order('sort_order');
    if (segment) q = q.eq('segment', segment);
    return check<Category[]>(await q);
  }
  async saveCategory(c: Parameters<DataStore['saveCategory']>[0]) {
    check(c.id ? await this.sb.from('categories').update(c).eq('id', c.id) : await this.sb.from('categories').insert(c));
  }
  async listStatuses(segment?: 'repairer' | 'fleet') {
    let q = this.sb.from('commercial_statuses').select('*').order('sort_order');
    if (segment) q = q.eq('segment', segment);
    return check<CommercialStatus[]>(await q);
  }
  async saveStatus(s: Parameters<DataStore['saveStatus']>[0]) {
    check(s.id ? await this.sb.from('commercial_statuses').update(s).eq('id', s.id) : await this.sb.from('commercial_statuses').insert(s));
  }
  async getSettings() {
    const rows = check<{ key: string; value: unknown }[]>(await this.sb.from('settings').select('key,value'));
    return Object.fromEntries(rows.map((r) => [r.key, r.value])) as unknown as Settings;
  }
  async saveSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    // upsert : une clé ajoutée après S01 (ex. scoring_rules) n'existe pas encore en base.
    const r = await this.sb.from('settings').upsert({ key, value }, { onConflict: 'key' }).select('key');
    if (r.error && /row-level security/i.test(r.error.message)) throw new Error('Seul un administrateur peut modifier les paramètres.');
    if (check<unknown[]>(r).length === 0) throw new Error('Seul un administrateur peut modifier les paramètres.');
    await this.sb.from('audit_log').insert({ action: 'settings.update', details: { key, value } });
  }

  async listProspects(f: Parameters<DataStore['listProspects']>[0]) {
    type Row = Company & { establishments: (Establishment & { establishment_categories: { category_id: string }[] })[] };
    const data: Row[] = [];
    // Chargement par pages de 1 000 (limite PostgREST), jusqu'à 10 000 fiches.
    for (let from = 0; from < LIST_MAX; from += PAGE) {
      let q = this.sb.from('companies')
        .select('*, establishments(*, establishment_categories(category_id))')
        .eq('segment', f.segment).order('legal_name').order('id').range(from, from + PAGE - 1);
      if (!f.includeArchived) q = q.is('archived_at', null);
      if (f.statusId) q = q.eq('status_id', f.statusId);
      if (f.opposition === 'only') q = q.eq('opposition_prospection', true);
      if (f.opposition === 'hide') q = q.eq('opposition_prospection', false);
      const page = check<Row[]>(await q);
      data.push(...page);
      if (page.length < PAGE) break;
    }
    const rows: ProspectRow[] = data.map(({ establishments, ...company }) => {
      const head = establishments.find((e) => e.is_head_office) ?? establishments[0] ?? null;
      const categoryIds = establishments.flatMap((e) => e.establishment_categories.map((x) => x.category_id));
      const establishment = head ? (({ establishment_categories: _x, ...e }) => e)(head) : null;
      return { company, establishment, categoryIds };
    });
    // Recherche texte, ville et catégorie : filtrées côté client sur le lot chargé.
    return rows.filter((r) => matchesFilters(r, f));
  }

  async getCompany(id: string): Promise<CompanyDetail | null> {
    const company = check<Company | null>(await this.sb.from('companies').select('*').eq('id', id).maybeSingle());
    if (!company) return null;
    const [establishments, contacts, fleet, interactions, statusHistory, tasks] = await Promise.all([
      this.sb.from('establishments').select('*').eq('company_id', id).then((r) => check<Establishment[]>(r)),
      this.sb.from('contacts').select('*').eq('company_id', id).order('created_at').then((r) => check<Contact[]>(r)),
      this.sb.from('fleet_info').select('*').eq('company_id', id).maybeSingle().then((r) => check<FleetInfo | null>(r)),
      this.sb.from('interactions').select('*').eq('company_id', id).order('occurred_at', { ascending: false }).then((r) => check<Interaction[]>(r)),
      this.sb.from('status_history').select('*').eq('company_id', id).order('changed_at', { ascending: false }).then((r) => check<StatusChange[]>(r)),
      this.sb.from('tasks').select('*').eq('company_id', id).order('due_on').then((r) => check<Task[]>(r)),
    ]);
    const entityIds = [id, ...establishments.map((e) => e.id), ...contacts.map((c) => c.id)];
    const [categories, provenance] = await Promise.all([
      establishments.length
        ? this.sb.from('establishment_categories').select('*').in('establishment_id', establishments.map((e) => e.id)).then((r) => check<EstablishmentCategory[]>(r))
        : Promise.resolve([] as EstablishmentCategory[]),
      this.sb.from('field_provenance').select('*').in('entity_id', entityIds).then((r) => check<Provenance[]>(r)),
    ]);
    return { company, establishments, categories, contacts, fleet, provenance, interactions, statusHistory, tasks };
  }

  async createCompany(c: Parameters<DataStore['createCompany']>[0]) {
    const { data: { user } } = await this.sb.auth.getUser();
    const company = check<{ id: string }>(await this.sb.from('companies').insert({
      segment: c.segment, legal_name: c.legal_name.trim(), display_name: c.display_name || null, siren: c.siren || null,
      naf: c.naf || null, status_id: c.status_id ?? null, owner_id: user?.id ?? null,
    }).select('id').single());
    const est = check<{ id: string }>(await this.sb.from('establishments').insert({
      company_id: company.id, trade_name: c.display_name || null, postal_code: c.postal_code || null, city: c.city || null,
      department: c.postal_code ? c.postal_code.slice(0, 2) : null, is_head_office: true,
    }).select('id').single());
    if (c.categoryId) check(await this.sb.from('establishment_categories').insert({ establishment_id: est.id, category_id: c.categoryId, confidence: 'declare', source: 'manuel' }));
    for (const [f, v] of [['legal_name', c.legal_name], ['siren', c.siren], ['naf', c.naf]] as const) if (v) await this.manualProvenance('company', company.id, f, v);
    for (const [f, v] of [['postal_code', c.postal_code], ['city', c.city]] as const) if (v) await this.manualProvenance('establishment', est.id, f, v);
    return company.id;
  }

  async editCompanyField(companyId: string, field: Parameters<DataStore['editCompanyField']>[1], value: string | null) {
    check(await this.sb.from('companies').update({ [field]: value }).eq('id', companyId));
    await this.manualProvenance('company', companyId, field, value);
  }
  async editEstablishmentField(establishmentId: string, field: Parameters<DataStore['editEstablishmentField']>[1], value: string | null) {
    check(await this.sb.from('establishments').update({ [field]: value }).eq('id', establishmentId));
    await this.manualProvenance('establishment', establishmentId, field, value);
  }
  async setStatus(companyId: string, statusId: string | null) {
    // L'historique est écrit par le déclencheur companies_status_history.
    check(await this.sb.from('companies').update({ status_id: statusId }).eq('id', companyId));
  }
  async setOwner(companyId: string, ownerId: string | null) { check(await this.sb.from('companies').update({ owner_id: ownerId }).eq('id', companyId)); }
  async setArchived(companyId: string, archived: boolean) {
    check(await this.sb.from('companies').update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', companyId));
  }
  async addContact(c: Parameters<DataStore['addContact']>[0]) { check(await this.sb.from('contacts').insert(c)); }
  async addInteraction(i: Parameters<DataStore['addInteraction']>[0]) { check(await this.sb.from('interactions').insert(i)); }
  async addTask(t: Parameters<DataStore['addTask']>[0]) { check(await this.sb.from('tasks').insert(t)); }
  async setTaskDone(taskId: string, done: boolean) {
    check(await this.sb.from('tasks').update({ done_at: done ? new Date().toISOString() : null }).eq('id', taskId));
  }
  async saveFleetInfo(f: Parameters<DataStore['saveFleetInfo']>[0]) { check(await this.sb.from('fleet_info').upsert(f)); }
  async bulkUpdate(companyIds: string[], patch: BulkPatch, onProgress?: (done: number, total: number) => void) {
    const upd: Record<string, unknown> = {};
    if ('status_id' in patch) upd.status_id = patch.status_id; // historique écrit par le déclencheur, fiche par fiche
    if ('owner_id' in patch) upd.owner_id = patch.owner_id;
    if ('archived' in patch) upd.archived_at = patch.archived ? new Date().toISOString() : null;
    if (!Object.keys(upd).length || !companyIds.length) return 0;
    let n = 0;
    for (const part of chunks(companyIds, 150)) {
      n += check<unknown[]>(await this.sb.from('companies').update(upd).in('id', part).select('id')).length;
      onProgress?.(Math.min(n, companyIds.length), companyIds.length);
    }
    await this.sb.from('audit_log').insert({ action: 'companies.bulk_update', details: { count: n, patch } });
    return n;
  }

  // --- S03 bis : vues enregistrées ----------------------------------------------
  async listViews(segment: 'repairer' | 'fleet') {
    return check<SavedView[]>(await this.sb.from('saved_views').select('id,name,segment,filters,owner_id,shared').eq('segment', segment).order('name'));
  }
  async saveView(v: Parameters<DataStore['saveView']>[0]) {
    const row = { name: v.name.trim(), segment: v.segment, filters: v.filters };
    if (v.id) { check(await this.sb.from('saved_views').update(row).eq('id', v.id)); return v.id; }
    return check<{ id: string }>(await this.sb.from('saved_views').insert(row).select('id').single()).id;
  }
  async deleteView(id: string) { check(await this.sb.from('saved_views').delete().eq('id', id)); }

  // --- S02 : collecte -------------------------------------------------------
  async listJobs() {
    return check<CollectionJob[]>(await this.sb.from('collection_jobs').select('*').order('created_at', { ascending: false }).limit(30));
  }
  async requestCollection(params: { sources: string[]; segments: ('repairer' | 'fleet')[] }) {
    const pending = check<unknown[]>(await this.sb.from('collection_jobs').select('id').in('state', ['en_attente', 'en_cours']).eq('kind', 'collecte'));
    if (pending.length) throw new Error('Une collecte est déjà en attente ou en cours.');
    check(await this.sb.from('collection_jobs').insert({ kind: 'collecte', label: 'Demandée depuis l’application', state: 'en_attente', params }));
  }
  async cancelJob(jobId: string) {
    check(await this.sb.from('collection_jobs').update({ state: 'annulee' }).eq('id', jobId).eq('state', 'en_attente'));
  }
  async listResults(jobId: string, f: ResultFilters) {
    const out: CollectionResult[] = [];
    for (let from = 0; from < LIST_MAX; from += PAGE) {
      let q = this.sb.from('collection_results').select('*').eq('job_id', jobId).order('display_name').order('id').range(from, from + PAGE - 1);
      if (f.status) q = q.eq('status', f.status);
      if (f.segment) q = q.eq('segment', f.segment);
      if (f.hideExcluded) q = q.is('excluded_reason', null);
      const page = check<CollectionResult[]>(await q);
      out.push(...page);
      if (page.length < PAGE) break;
    }
    return out;
  }
  async importResults(ids: string[], onProgress?: (done: number, total: number) => void) {
    const total: ImportSummary = { importes: 0, nouvelles: 0, erreurs: 0, propositions: 0 };
    // Lots de 25, chacun dans sa propre transaction côté base. Une coupure réseau (fréquente sur mobile)
    // est rejouée jusqu'à 4 fois : sans risque, la fonction ignore les lignes déjà importées.
    const parts = chunks(ids, 25);
    let done = 0;
    for (const part of parts) {
      let r: ImportSummary | null = null;
      for (let attempt = 0; ; attempt++) {
        try {
          r = check<ImportSummary>(await this.sb.rpc('import_collection_results', { p_ids: part }));
          break;
        } catch (e) {
          if (attempt >= 4) {
            throw new Error(`Import interrompu après ${done} fiche(s) sur ${ids.length} (${(e as Error).message}). Relancez « Importer la sélection » : les fiches déjà importées sont ignorées.`);
          }
          await new Promise((res) => setTimeout(res, 1500 * 2 ** attempt));
        }
      }
      for (const k of Object.keys(total) as (keyof ImportSummary)[]) total[k] += r[k] ?? 0;
      done += part.length;
      onProgress?.(done, ids.length);
    }
    if (total.importes) await this.sb.from('audit_log').insert({ action: 'collection.import', details: total });
    return total;
  }
  async ignoreResults(ids: string[]) {
    for (const part of chunks(ids, 150)) check(await this.sb.from('collection_results').update({ status: 'ignore' }).in('id', part));
  }
  async createImportJob(label: string, rows: NewResult[]) {
    const job = check<{ id: string }>(await this.sb.from('collection_jobs').insert({
      kind: 'import_csv', label, state: 'terminee', finished_at: new Date().toISOString(), counters: { total: rows.length },
    }).select('id').single());
    for (const part of chunks(rows, 200)) {
      check(await this.sb.from('collection_results').upsert(part.map((r) => ({ ...r, job_id: job.id, sources: ['import'] })), { onConflict: 'job_id,match_key' }));
    }
    return job.id;
  }
  async listProposals() {
    type Row = FieldProposal & { companies: { legal_name: string; display_name: string | null } | null };
    const rows = check<Row[]>(await this.sb.from('field_proposals').select('*, companies(legal_name, display_name)').eq('status', 'a_valider').order('collected_at', { ascending: false }).limit(500));
    return rows.map(({ companies, ...p }) => ({ ...p, company_name: companies?.display_name || companies?.legal_name }));
  }
  async decideProposal(id: string, accept: boolean) {
    check(await this.sb.rpc('decide_field_proposal', { p_id: id, p_accept: accept }));
  }

  async listCarallyAccounts() {
    type Row = CarallyAccount & { companies: { legal_name: string; display_name: string | null } | null };
    const rows = check<Row[]>(await this.sb.from('carally_accounts').select('*, companies(legal_name, display_name)')
      .order('signed_up_at', { ascending: false }).limit(LIST_MAX));
    return rows.map(({ companies, ...a }) => ({ ...a, company_name: companies ? companies.display_name || companies.legal_name : null }));
  }
  async getCarallyAccountForCompany(companyId: string) {
    const rows = check<CarallyAccount[]>(await this.sb.from('carally_accounts').select('*').eq('company_id', companyId)
      .in('match_status', ['auto', 'valide', 'a_verifier']).order('signed_up_at').limit(1));
    return rows[0] ?? null;
  }
  async listSyncRuns() {
    return check<SyncRun[]>(await this.sb.from('sync_runs').select('*').eq('kind', 'carally').order('started_at', { ascending: false }).limit(20));
  }
  async decideCarallyMatch(carallyId: string, companyId: string | null, accept: boolean) {
    check(await this.sb.rpc('decide_carally_match', { p_carally_id: carallyId, p_company_id: companyId, p_accept: accept }));
  }
}
