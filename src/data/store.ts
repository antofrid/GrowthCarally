import type {
  AppUser, Category, CommercialStatus, CompanyDetail, Contact, EditableCompanyField,
  EditableEstablishmentField, FleetInfo, Interaction, NewCompany, ProspectFilters, ProspectRow,
  Segment, Settings, SavedView, ViewState, BulkPatch, Task, CollectionJob, CollectionResult, ResultFilters, ImportSummary, FieldProposal, NewResult,
  CarallyAccount, SyncRun,
  EmailTemplate, Campaign, CampaignRecipient, EmailMessage, Suppression, AddRecipientsSummary, SendResult, UnsubscribeResult, Channel,
} from './types';

/** Interface commune au mode démo (navigateur) et au mode Supabase. */
export interface DataStore {
  readonly mode: 'demo' | 'supabase';
  listUsers(): Promise<AppUser[]>;
  listCategories(segment?: Segment): Promise<Category[]>;
  saveCategory(c: Partial<Category> & Pick<Category, 'segment' | 'label'>): Promise<void>;
  listStatuses(segment?: Segment): Promise<CommercialStatus[]>;
  saveStatus(s: Partial<CommercialStatus> & Pick<CommercialStatus, 'segment' | 'label'>): Promise<void>;
  getSettings(): Promise<Settings>;
  saveSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void>;

  listProspects(f: ProspectFilters): Promise<ProspectRow[]>;
  getCompany(id: string): Promise<CompanyDetail | null>;
  createCompany(c: NewCompany): Promise<string>;
  /** Correction manuelle : met à jour le champ et pose un verrou de provenance. */
  editCompanyField(companyId: string, field: EditableCompanyField, value: string | null): Promise<void>;
  editEstablishmentField(establishmentId: string, field: EditableEstablishmentField, value: string | null): Promise<void>;
  setStatus(companyId: string, statusId: string | null): Promise<void>;
  setOwner(companyId: string, ownerId: string | null): Promise<void>;
  setArchived(companyId: string, archived: boolean): Promise<void>;
  addContact(c: Omit<Contact, 'id' | 'created_at'>): Promise<void>;
  addInteraction(i: Omit<Interaction, 'id' | 'author_id'>): Promise<void>;
  addTask(t: Omit<Task, 'id' | 'done_at'>): Promise<void>;
  setTaskDone(taskId: string, done: boolean): Promise<void>;
  saveFleetInfo(f: FleetInfo): Promise<void>;
  /** Action groupée (statut, suivi, archivage) ; renvoie le nombre de fiches modifiées. */
  bulkUpdate(companyIds: string[], patch: BulkPatch, onProgress?: (done: number, total: number) => void): Promise<number>;

  // S03 bis — Vues enregistrées (partagées entre les utilisateurs).
  listViews(segment: Segment): Promise<SavedView[]>;
  saveView(v: { id?: string; name: string; segment: Segment; filters: ViewState }): Promise<string>;
  deleteView(id: string): Promise<void>;

  // S02 — Collecte : tâches, aperçu avant import, propositions sur champs verrouillés.
  listJobs(): Promise<CollectionJob[]>;
  /** Demande une collecte : exécutée par GitHub Actions au prochain passage planifié. */
  requestCollection(params: { sources: string[]; segments: Segment[] }): Promise<void>;
  cancelJob(jobId: string): Promise<void>;
  listResults(jobId: string, f: ResultFilters): Promise<CollectionResult[]>;
  /** Import par lots ; chaque lot est indépendant (rejouable sans doublon). */
  importResults(ids: string[], onProgress?: (done: number, total: number) => void): Promise<ImportSummary>;
  ignoreResults(ids: string[]): Promise<void>;
  /** Import CSV : crée une tâche terminée et ses lignes d'aperçu ; renvoie l'id de la tâche. */
  createImportJob(label: string, rows: NewResult[]): Promise<string>;
  listProposals(): Promise<FieldProposal[]>;
  decideProposal(id: string, accept: boolean): Promise<void>;

  // S04 — Synchro CarAlly (lecture seule) : miroir des comptes, passages, décisions de rapprochement.
  listCarallyAccounts(): Promise<CarallyAccount[]>;
  /** Compte CarAlly rapproché d'une fiche (pour la fiche prospect). */
  getCarallyAccountForCompany(companyId: string): Promise<CarallyAccount | null>;
  /** Passages de synchro : CarAlly (défaut) ou lecture Gmail (S07). */
  listSyncRuns(kind?: 'carally' | 'gmail'): Promise<SyncRun[]>;
  /** Valider (fiche suggérée ou autre fiche) ou rejeter un rapprochement. */
  decideCarallyMatch(carallyId: string, companyId: string | null, accept: boolean): Promise<void>;
  /** Mode démo seulement : synchro simulée avec des comptes CarAlly fictifs. */
  simulateCarallySync?(): Promise<Record<string, number>>;

  // S05 — Campagnes e-mail (simulation uniquement : aucun envoi réel).
  listTemplates(): Promise<EmailTemplate[]>;
  saveTemplate(t: Partial<EmailTemplate> & Pick<EmailTemplate, 'name' | 'subject' | 'body' | 'segment'>): Promise<string>;
  listCampaigns(): Promise<Campaign[]>;
  getCampaign(id: string): Promise<Campaign | null>;
  saveCampaign(c: Partial<Campaign> & Pick<Campaign, 'name' | 'segment' | 'steps'> & { auto?: boolean }): Promise<string>;
  /** S06 : retire de la file un message automatique pas encore parti. */
  cancelQueued(messageId: string): Promise<boolean>;
  setCampaignStatus(id: string, status: Campaign['status']): Promise<void>;
  /** Ajout contrôlé (exclusions, statuts, adresse retenue) ; renvoie les motifs d'écart. */
  addRecipients(campaignId: string, companyIds: string[]): Promise<AddRecipientsSummary>;
  listRecipients(campaignId: string): Promise<CampaignRecipient[]>;
  /** Participations d'une fiche (pour la fiche prospect). */
  listRecipientsForCompany(companyId: string): Promise<(CampaignRecipient & { campaign_name: string })[]>;
  /** Arrêt manuel ou « a répondu » (arrête la séquence). */
  stopRecipient(id: string, state: 'repondu' | 'arrete', reason: string): Promise<void>;
  removeRecipient(id: string): Promise<void>;
  /** Validation individuelle (niveau 1) : enregistre le message (simulé, ou envoyé à la main en envoi manuel) si toutes les règles sont respectées. */
  recordSend(recipientId: string, subject: string, body: string, channel?: Channel): Promise<SendResult>;
  /** Simulation : avance le temps de la campagne (rend dues les relances). */
  simulateTime(campaignId: string, days: number): Promise<number>;
  listMessages(f: { campaignId?: string; companyId?: string }): Promise<EmailMessage[]>;
  /** Messages (simulés compris) enregistrés depuis minuit, heure de Paris. */
  countMessagesToday(): Promise<number>;
  listSuppressions(): Promise<Suppression[]>;
  addSuppression(s: Pick<Suppression, 'kind' | 'value' | 'reason' | 'note'>): Promise<void>;
  /** Admin seulement. */
  removeSuppression(id: string): Promise<void>;
  /** Page publique de désinscription (sans compte). */
  unsubscribe(token: string): Promise<UnsubscribeResult>;
}
