import type {
  AppUser, Category, CommercialStatus, CompanyDetail, Contact, EditableCompanyField,
  EditableEstablishmentField, FleetInfo, Interaction, NewCompany, ProspectFilters, ProspectRow,
  Segment, Settings, Task,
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
}
