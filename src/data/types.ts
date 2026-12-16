// Types alignés sur supabase/migrations/20261215000001_s01_crm.sql
import type { ScoringRules } from '../lib/scoring';
export type Segment = 'repairer' | 'fleet';
export type Level = 'verifie' | 'declare' | 'estime' | 'deduit' | 'inconnu';
export type Source = 'sirene' | 'osm' | 'site' | 'import' | 'manuel' | 'carally' | 'demo';
export type InteractionKind =
  | 'email_envoye' | 'email_recu' | 'appel' | 'rencontre' | 'rdv' | 'sms_manuel' | 'document'
  | 'invitation' | 'note' | 'objection' | 'relance_prevue' | 'inscription_detectee' | 'activation_detectee';

export interface AppUser {
  user_id: string;
  email: string;
  display_name: string;
  role: 'admin' | 'member';
  active: boolean;
}

export interface Category {
  id: string;
  segment: Segment;
  label: string;
  active: boolean;
  sort_order: number;
}

export interface CommercialStatus {
  id: string;
  segment: Segment;
  label: string;
  sort_order: number;
  is_final: boolean;
  stops_campaigns: boolean;
  active: boolean;
}

export interface Company {
  id: string;
  segment: Segment;
  siren: string | null;
  legal_name: string;
  display_name: string | null;
  legal_form: string | null;
  naf: string | null;
  headcount_range: string | null;
  founded_on: string | null;
  admin_state: 'A' | 'C' | null;
  is_network: boolean | null;
  opposition_prospection: boolean;
  status_id: string | null;
  priority: 1 | 2 | 3 | null;
  owner_id: string | null;
  score: number | null;
  is_demo: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Establishment {
  id: string;
  company_id: string;
  siret: string | null;
  trade_name: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  department: string | null;
  lat: number | null;
  lon: number | null;
  diffusible: boolean;
  is_head_office: boolean;
  phone: string | null;
  email: string | null;
  website: string | null;
  osm_ref?: string | null;
}

export interface EstablishmentCategory {
  establishment_id: string;
  category_id: string;
  confidence: 'verifie' | 'declare' | 'deduit';
  source: string;
}

export interface Contact {
  id: string;
  company_id: string;
  full_name: string | null;
  role_title: string | null;
  email: string | null;
  phone: string | null;
  opposition: boolean;
  source: string;
  created_at: string;
}

export interface FleetInfo {
  company_id: string;
  vehicles_count: number | null;
  vehicle_types: string | null;
  needs: string | null;
  fleet_manager: string | null;
  fleet_probability: 'faible' | 'moyenne' | 'forte' | null;
}

export interface Provenance {
  id: string;
  entity_type: 'company' | 'establishment' | 'contact' | 'fleet_info';
  entity_id: string;
  field: string;
  value: string | null;
  source: Source;
  source_url: string | null;
  level: Level;
  collected_at: string;
  manual_lock: boolean;
}

export interface Interaction {
  id: string;
  company_id: string;
  kind: InteractionKind;
  occurred_at: string;
  author_id: string | null;
  content: string | null;
}

export interface StatusChange {
  id: string;
  company_id: string;
  old_status_id: string | null;
  new_status_id: string | null;
  author_id: string | null;
  changed_at: string;
}

export interface Task {
  id: string;
  company_id: string;
  title: string;
  due_on: string | null;
  assigned_to: string | null;
  done_at: string | null;
}

export interface Settings {
  budget_monthly_eur: number;
  email_daily_cap: number;
  automation_level: number;
  email_simulation_mode: boolean;
  carally_sync_frequency: string;
  pilot_department: string;
  /** Règles de scoring par segment (absent = règles par défaut, voir lib/scoring). */
  scoring_rules?: Partial<ScoringRules>;
  /** S04 : synchro CarAlly (absent = activée, statuts appliqués). */
  carally_sync?: { enabled: boolean; apply_status: boolean };
  /** S06 : envoi automatique par Brevo (éteint par défaut, admin seulement). */
  auto_send?: AutoSendSettings;
}

export interface AutoSendSettings {
  enabled: boolean;
  /** E-mails réels envoyés par jour et par heure (Brevo gratuit : 300/jour par compte). */
  daily_limit: number;
  hourly_limit: number;
  /** Liste non vide : seules ces adresses reçoivent (premier essai vers soi). */
  allowed_to: string[];
  /** Plage d'envoi, heure de Paris ; jours ISO (lundi = 1). */
  from_hour: number;
  to_hour: number;
  weekdays: number[];
}

export const DEFAULT_AUTO_SEND: AutoSendSettings = {
  enabled: false, daily_limit: 100, hourly_limit: 30, allowed_to: [], from_hour: 9, to_hour: 18, weekdays: [1, 2, 3, 4, 5],
};

/** Ligne de la liste Prospects (entreprise + établissement principal). */
export interface ProspectRow {
  company: Company;
  establishment: Establishment | null;
  categoryIds: string[];
}

export interface ProspectFilters {
  segment: Segment;
  search?: string;
  statusId?: string;
  categoryId?: string;
  city?: string;
  opposition?: 'all' | 'only' | 'hide';
  /** Coordonnées : avec téléphone, avec e-mail, sans téléphone ni e-mail. */
  contact?: 'all' | 'phone' | 'email' | 'none';
  includeArchived?: boolean;
}

export type ProspectSort = 'score' | 'name' | 'city' | 'updated';

/** Filtres, tri et score minimum d'une vue enregistrée (table saved_views, colonne filters). */
export interface ViewState {
  search?: string;
  statusId?: string;
  categoryId?: string;
  city?: string;
  opposition?: ProspectFilters['opposition'];
  contact?: ProspectFilters['contact'];
  includeArchived?: boolean;
  minScore?: number | null;
  sort?: ProspectSort;
}

export interface SavedView {
  id: string;
  name: string;
  segment: Segment | null;
  filters: ViewState;
  owner_id: string | null;
  shared: boolean;
}

/** Action groupée sur plusieurs prospects. */
export interface BulkPatch { status_id?: string | null; owner_id?: string | null; archived?: boolean }

export interface CompanyDetail {
  company: Company;
  establishments: Establishment[];
  categories: EstablishmentCategory[];
  contacts: Contact[];
  fleet: FleetInfo | null;
  provenance: Provenance[];
  interactions: Interaction[];
  statusHistory: StatusChange[];
  tasks: Task[];
}

export type NewCompany = Pick<Company, 'segment' | 'legal_name'> & Partial<Pick<Company, 'siren' | 'display_name' | 'status_id' | 'naf'>> & {
  city?: string;
  postal_code?: string;
  categoryId?: string;
};

export type EditableCompanyField = 'legal_name' | 'display_name' | 'siren' | 'naf' | 'legal_form' | 'headcount_range';
export type EditableEstablishmentField = 'address' | 'postal_code' | 'city' | 'phone' | 'email' | 'website' | 'trade_name';

// --- S02 : collecte ---------------------------------------------------------
export type JobState = 'en_attente' | 'en_cours' | 'annulee' | 'terminee' | 'erreur';
export interface CollectionJob {
  id: string;
  kind: 'collecte' | 'import_csv';
  label: string | null;
  params: { sources?: string[]; segments?: Segment[] };
  state: JobState;
  counters: Record<string, unknown>;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
}

export interface PayloadField { v: string | null; src: Source; lvl: Level; url?: string; at?: string }
export interface CollectedPayload {
  company: { fields: Record<string, PayloadField> };
  establishment: { osm_ref?: string; fields: Record<string, PayloadField> };
  categories?: { label: string; confidence: 'verifie' | 'declare' | 'deduit'; source: string }[];
  osm_match?: 'siret' | 'nom+proximite' | 'position' | null;
  /** Raison de l'inclure dans l'échantillon à vérifier (collecte). */
  verify?: string | null;
  /** Enrichissement sites web : site lu, méthode (connu | siren | nom+cp), pages lues. */
  site?: { url: string | null; methode: 'connu' | 'siren' | 'nom+cp' | null; pages: string[] } | null;
}

export type ResultStatus = 'a_valider' | 'importe' | 'ignore' | 'erreur';
export interface CollectionResult {
  id: string;
  job_id: string;
  match_key: string;
  segment: Segment;
  display_name: string;
  city: string | null;
  sources: Source[];
  payload: CollectedPayload;
  action: 'nouveau' | 'mise_a_jour';
  excluded_reason: string | null;
  status: ResultStatus;
  company_id: string | null;
  message: string | null;
}

export interface ResultFilters { status?: ResultStatus; segment?: Segment; search?: string; hideExcluded?: boolean }

export interface ImportSummary { importes: number; nouvelles: number; erreurs: number; propositions: number }

export interface FieldProposal {
  id: string;
  company_id: string | null;
  entity_type: 'company' | 'establishment';
  entity_id: string;
  field: string;
  value: string | null;
  current_value: string | null;
  source: Source;
  source_url: string | null;
  level: Level;
  collected_at: string;
  company_name?: string;
}

/** Ligne d'aperçu à créer (import CSV). */
export interface NewResult {
  match_key: string;
  segment: Segment;
  display_name: string;
  city: string | null;
  payload: CollectedPayload;
}

// S04 — Synchro CarAlly (lecture seule). Aligné sur supabase/migrations/20261217000001_s04_carally.sql
export type CarallyMatchStatus = 'sans_fiche' | 'auto' | 'a_verifier' | 'valide' | 'rejete';
export interface CarallyAccount {
  carally_id: string;
  siret: string;
  siren: string;
  segment: Segment;
  can_request: boolean;
  can_repair: boolean;
  department: string | null;
  signed_up_at: string;
  verification_status: string | null;
  verified_at: string | null;
  suspended: boolean;
  requests_count: number;
  first_request_at: string | null;
  quotes_count: number;
  first_quote_at: string | null;
  bookings_count: number;
  first_booking_at: string | null;
  last_activity_at: string | null;
  changed_at: string;
  company_id: string | null;
  match_method: 'siret' | 'siren' | 'manuel' | null;
  match_status: CarallyMatchStatus;
  matched_at: string | null;
  signup_applied_at: string | null;
  activation_applied_at: string | null;
  synced_at: string;
  /** Jointure : nom de la fiche rapprochée (affichage). */
  company_name?: string | null;
}
export interface SyncRun {
  id: string;
  mode: 'write' | 'dry';
  status: 'en_cours' | 'ok' | 'erreur' | 'ignore';
  started_at: string;
  finished_at: string | null;
  rows_read: number;
  stats: Record<string, number | boolean>;
  error: string | null;
}

// ---------------------------------------------------------------------------
// S05 — Campagnes e-mail (simulation). Voir supabase/migrations/20261218000001_s05_campagnes.sql
// ---------------------------------------------------------------------------
export interface EmailTemplate {
  id: string;
  /** null = utilisable pour les deux segments. */
  segment: Segment | null;
  name: string;
  subject: string;
  body: string;
  active: boolean;
  updated_at: string;
}

/** Étape d'une séquence : jour relatif au 1er envoi (J0, J7, J15…) et modèle utilisé. */
export interface CampaignStep { day: number; template_id: string }
export type CampaignStatus = 'brouillon' | 'active' | 'en_pause' | 'terminee';

export interface Campaign {
  id: string;
  name: string;
  segment: Segment;
  steps: CampaignStep[];
  status: CampaignStatus;
  /** Simulation : rien n'est envoyé. */
  simulation: boolean;
  /** Envoi manuel assisté (S05 bis) : l'utilisateur envoie lui-même (Mail, WhatsApp) puis le confirme. */
  manual: boolean;
  /* Ni simulation ni manuel = envoi automatique (S06) : message validé → file → Brevo. */
  /** Plafond propre à la campagne (null = plafond global des paramètres). */
  daily_cap: number | null;
  sender_name: string;
  signup_url: string;
  created_at: string;
  updated_at: string;
}

export type RecipientState = 'actif' | 'termine' | 'repondu' | 'arrete';

export interface CampaignRecipient {
  id: string;
  campaign_id: string;
  company_id: string;
  contact_id: string | null;
  email: string | null;
  /** Portable au format international sans « + » (336…, 337…), pour WhatsApp. */
  phone: string | null;
  /** Index (base 0) de la prochaine étape à envoyer. */
  next_step: number;
  next_due_at: string | null;
  state: RecipientState;
  stop_reason: string | null;
  /** Instantané : opposition SIRENE (badge seulement, V-03). */
  opposition: boolean;
  unsubscribe_token: string;
  added_at: string;
  last_sent_at: string | null;
  /** Jointure : nom affiché et ville de la fiche. */
  company_name?: string;
  city?: string | null;
  contact_name?: string | null;
}

export interface EmailMessage {
  id: string;
  campaign_id: string;
  recipient_id: string;
  company_id: string;
  step: number;
  to_email: string;
  subject: string;
  body: string;
  mode: 'simulation' | 'manuel' | 'reel';
  channel: Channel;
  status: 'simule' | 'a_envoyer' | 'en_cours' | 'envoye' | 'erreur' | 'annule';
  sent_at: string;
  /** S06 : file d'envoi automatique. */
  queued_at?: string | null;
  last_error?: string | null;
  delivery_event?: string | null;
  created_by: string | null;
}

export type Channel = 'email' | 'whatsapp';
export type SuppressionKind = 'email' | 'domaine' | 'siren';
export type SuppressionReason = 'desinscription' | 'opposition' | 'invalide' | 'demande_suppression' | 'manuel';
export interface Suppression {
  id: string;
  kind: SuppressionKind;
  value: string;
  reason: SuppressionReason;
  note: string | null;
  created_at: string;
}

/** Résultat de l'ajout de destinataires : nombre ajouté et nombre écarté par motif. */
export interface AddRecipientsSummary {
  added: number;
  skipped: Partial<Record<SkipReason, number>>;
}
export type SkipReason = 'deja' | 'sans_email' | 'archive' | 'statut' | 'exclusion' | 'autre_segment';

export type SendResult = { ok: true; message_id: string; queued?: boolean } | { ok: false; reason: string };
export type CampaignMode = 'simulation' | 'manuel' | 'auto';
export const campaignMode = (c: Pick<Campaign, 'simulation' | 'manual'>): CampaignMode => (c.simulation ? 'simulation' : c.manual ? 'manuel' : 'auto');
export type UnsubscribeResult = 'ok' | 'deja' | 'simulation' | 'invalide';
