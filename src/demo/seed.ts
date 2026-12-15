// Données de test 100 % FICTIVES (noms inventés, SIREN commençant par 000, inexistants).
// Aucune donnée réelle de prospect ne doit être ajoutée ici (règle 4).
import type {
  AppUser, Category, CommercialStatus, Company, Contact, Establishment, EstablishmentCategory,
  FleetInfo, Interaction, Provenance, Segment, Settings, StatusChange, Task,
} from '../data/types';

export interface DemoState {
  version: number;
  users: AppUser[];
  categories: Category[];
  statuses: CommercialStatus[];
  settings: Settings;
  companies: Company[];
  establishments: Establishment[];
  establishmentCategories: EstablishmentCategory[];
  contacts: Contact[];
  fleet: FleetInfo[];
  provenance: Provenance[];
  interactions: Interaction[];
  statusHistory: StatusChange[];
  tasks: Task[];
}

export const DEMO_VERSION = 2;
export const DEMO_ADMIN_ID = 'demo-user-antonio';
export const DEMO_MEMBER_ID = 'demo-user-associe';

let n = 0;
const id = (p: string) => `${p}-${(++n).toString().padStart(4, '0')}`;

const repairerCats = ['Garage mécanique généraliste', 'Carrosserie', 'Pneumatiques', 'Vitrage',
  'Centre auto / réseau', 'Dépannage / remorquage', 'Poids lourds / utilitaires'];
const fleetCats = ['Transport et logistique', 'BTP', 'Services à domicile', 'Taxis / VTC',
  'Location de véhicules', 'Collectivités et associations', 'Autres entreprises avec véhicules'];
const statusLabels: Record<Segment, string[]> = {
  repairer: ['À qualifier', 'À contacter', 'Contacté', 'Intéressé', 'Inscrit sur CarAlly', 'Actif sur CarAlly', 'Pas intéressé', 'Ne plus contacter'],
  fleet: ['À qualifier', 'À contacter', 'Contacté', 'Intéressé', 'Inscrit sur CarAlly', 'Client actif', 'Pas intéressé', 'Ne plus contacter'],
};

const towns: [string, string, number, number][] = [
  ['Versailles', '78000', 48.8049, 2.1204], ['Saint-Germain-en-Laye', '78100', 48.8989, 2.0938],
  ['Mantes-la-Jolie', '78200', 48.9908, 1.7172], ['Poissy', '78300', 48.9294, 2.0455],
  ['Rambouillet', '78120', 48.6436, 1.8296], ['Sartrouville', '78500', 48.9372, 2.1644],
  ['Trappes', '78190', 48.7775, 2.0025], ['Plaisir', '78370', 48.8232, 1.9472],
  ['Les Mureaux', '78130', 48.9917, 1.9097], ['Houilles', '78800', 48.9261, 2.1892],
];

const repairerNames = ['Garage des Tilleuls', 'Carrosserie du Vieux Moulin', 'Pneus Express Démo', 'Atelier Martin & Fils',
  'Auto Service des Coteaux', 'Vitrage Rapide Exemple', 'Garage de la Gare (test)', 'Dépannage Horizon Fictif',
  'Mécanique Plaine Ouest', 'Carrosserie Lumière', 'Garage du Parc Démo', 'Utilitaires Service 78 (test)'];
const fleetNames = ['Transports Belle Route', 'BTP Les Bâtisseurs Fictifs', 'Plomberie Dupont Démo', 'Taxi Étoile Exemple',
  'Location Auto Vallée', 'Association Mobilité Test', 'Livraisons Express Fictives', 'Électricité Générale Démo',
  'Paysages & Jardins Exemple', 'Ambulances du Plateau (test)'];

function siren(i: number) { return `000000${(100 + i).toString()}`; }

export function buildSeed(now = new Date()): DemoState {
  n = 0;
  const iso = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86400000).toISOString();
  const day = (daysAhead: number) => new Date(now.getTime() + daysAhead * 86400000).toISOString().slice(0, 10);

  const users: AppUser[] = [
    { user_id: DEMO_ADMIN_ID, email: 'antonio@example.test', display_name: 'Antonio', role: 'admin', active: true },
    { user_id: DEMO_MEMBER_ID, email: 'associe@example.test', display_name: 'Second utilisateur', role: 'member', active: true },
  ];
  const categories: Category[] = [
    ...repairerCats.map((label, i) => ({ id: id('cat'), segment: 'repairer' as const, label, active: true, sort_order: i + 1 })),
    ...fleetCats.map((label, i) => ({ id: id('cat'), segment: 'fleet' as const, label, active: true, sort_order: i + 1 })),
  ];
  const statuses: CommercialStatus[] = (['repairer', 'fleet'] as const).flatMap((segment) =>
    statusLabels[segment].map((label, i) => ({
      id: id('st'), segment, label, sort_order: i + 1, is_final: i >= 5, stops_campaigns: i >= 4, active: true,
    })));
  const settings: Settings = {
    budget_monthly_eur: 0, email_daily_cap: 20, automation_level: 1, email_simulation_mode: true,
    carally_sync_frequency: 'hourly_daytime', pilot_department: '78',
  };

  const s: DemoState = {
    version: DEMO_VERSION, users, categories, statuses, settings, companies: [], establishments: [],
    establishmentCategories: [], contacts: [], fleet: [], provenance: [], interactions: [], statusHistory: [], tasks: [],
  };

  const add = (segment: Segment, name: string, i: number) => {
    const [city, cp, lat, lon] = towns[i % towns.length];
    const segStatuses = statuses.filter((x) => x.segment === segment);
    const segCats = categories.filter((x) => x.segment === segment);
    const status = segStatuses[i % 5];
    const cid = id('co');
    const company: Company = {
      id: cid, segment, siren: i % 4 === 3 ? null : siren(i + (segment === 'fleet' ? 50 : 0)),
      legal_name: name.toUpperCase(), display_name: name, legal_form: i % 2 ? 'SARL' : 'SAS',
      naf: segment === 'repairer' ? '45.20A' : ['49.41A', '43.22A', '43.21A', '49.32Z', '77.11A'][i % 5],
      headcount_range: ['1-2', '3-5', '6-9', '10-19'][i % 4], founded_on: `20${(10 + i).toString().slice(-2)}-03-01`,
      admin_state: 'A', is_network: i % 6 === 4, opposition_prospection: i % 3 === 1,
      status_id: status.id, priority: ((i % 3) + 1) as 1 | 2 | 3, owner_id: i % 2 ? DEMO_MEMBER_ID : DEMO_ADMIN_ID,
      score: null, is_demo: true, archived_at: null, created_at: iso(30 - i), updated_at: iso(i),
    };
    s.companies.push(company);
    const eid = id('et');
    const diffusible = i % 7 !== 5;
    s.establishments.push({
      id: eid, company_id: cid, siret: company.siren ? `${company.siren}00012` : null, trade_name: name,
      address: diffusible ? `${10 + i} rue de l’Exemple` : null, postal_code: cp, city, department: '78',
      lat: lat + (i % 3) * 0.002, lon: lon + (i % 2) * 0.002, diffusible, is_head_office: true,
      phone: i % 3 === 0 ? `01 00 00 00 ${(10 + i).toString().padStart(2, '0')}` : null,
      email: i % 4 === 0 ? `contact@exemple-${i}.test` : null,
      website: i % 5 === 0 ? `https://exemple-${i}.test` : null,
    });
    s.establishmentCategories.push({ establishment_id: eid, category_id: segCats[i % segCats.length].id, confidence: 'deduit', source: 'demo' });
    // Provenance : chaque champ renseigné porte sa source et son niveau.
    const prov = (entity_type: Provenance['entity_type'], entity_id: string, field: string, value: string | null, level: Provenance['level']) => {
      if (value === null) return;
      s.provenance.push({ id: id('pv'), entity_type, entity_id, field, value, source: 'demo', source_url: null, level, collected_at: iso(20), manual_lock: false });
    };
    prov('company', cid, 'legal_name', company.legal_name, 'verifie');
    prov('company', cid, 'siren', company.siren, 'verifie');
    prov('company', cid, 'naf', company.naf, 'declare');
    prov('company', cid, 'display_name', company.display_name, 'declare');
    prov('company', cid, 'legal_form', company.legal_form, 'verifie');
    prov('company', cid, 'headcount_range', company.headcount_range, 'declare');
    const est = s.establishments[s.establishments.length - 1];
    prov('establishment', eid, 'address', est.address, 'verifie');
    prov('establishment', eid, 'postal_code', est.postal_code, 'verifie');
    prov('establishment', eid, 'city', est.city, 'verifie');
    prov('establishment', eid, 'phone', est.phone, 'declare');
    prov('establishment', eid, 'email', est.email, 'deduit');
    prov('establishment', eid, 'website', est.website, 'declare');

    s.statusHistory.push({ id: id('sh'), company_id: cid, old_status_id: null, new_status_id: status.id, author_id: company.owner_id, changed_at: iso(25 - i) });
    if (i % 2 === 0) {
      s.contacts.push({ id: id('ct'), company_id: cid, full_name: `Contact Fictif ${i + 1}`, role_title: segment === 'repairer' ? 'Gérant' : 'Responsable flotte',
        email: `contact${i + 1}@exemple.test`, phone: null, opposition: false, source: 'demo', created_at: iso(15) });
      s.interactions.push({ id: id('in'), company_id: cid, kind: 'note', occurred_at: iso(10 - (i % 5)), author_id: company.owner_id,
        content: 'Note de démonstration : premier repérage, à rappeler en semaine.' });
    }
    if (i % 3 === 0) {
      s.interactions.push({ id: id('in'), company_id: cid, kind: 'appel', occurred_at: iso(3), author_id: DEMO_ADMIN_ID, content: 'Appel fictif : messagerie, rappeler.' });
      s.tasks.push({ id: id('tk'), company_id: cid, title: 'Rappeler le gérant', due_on: day((i % 4) - 1), assigned_to: company.owner_id, done_at: null });
    }
    if (segment === 'fleet') {
      s.fleet.push({ company_id: cid, vehicles_count: i % 2 ? 4 + i : null, vehicle_types: 'Utilitaires légers', needs: null,
        fleet_manager: null, fleet_probability: (['faible', 'moyenne', 'forte'] as const)[i % 3] });
    }
  };
  repairerNames.forEach((nm, i) => add('repairer', nm, i));
  fleetNames.forEach((nm, i) => add('fleet', nm, i));
  return s;
}
