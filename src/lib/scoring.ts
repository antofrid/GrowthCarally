// Scoring par règles éditables (D-06, D-23). Calculé dans le navigateur à partir des données chargées :
// le score est toujours à jour des règles, et chaque point est expliqué (règle, points).
import type { Category, ProspectRow, Segment } from '../data/types';

/** Tranches d'effectif SIRENE regroupées (codes INSEE : 00, 01–03, 11–12, 21–22, 31+). */
export type HeadcountBand = 'zero' | 'micro' | 'small' | 'medium' | 'large' | 'unknown';
export const HEADCOUNT_BAND_LABELS: Record<HeadcountBand, string> = {
  zero: '0 salarié', micro: '1 à 9 salariés', small: '10 à 49 salariés', medium: '50 à 249 salariés', large: '250 salariés ou plus', unknown: 'Effectif inconnu',
};

export type ScoreCondition =
  | { kind: 'has'; field: 'phone' | 'email' | 'website' | 'siren' }
  | { kind: 'category'; categoryId: string }
  | { kind: 'headcount'; band: HeadcountBand }
  | { kind: 'network'; value: boolean }
  | { kind: 'opposition' }
  | { kind: 'age'; op: 'lt' | 'gte'; years: number }
  | { kind: 'postal'; prefixes: string[] };

export interface ScoreRule { id: string; label: string; points: number; active: boolean; condition: ScoreCondition }
export type ScoringRules = Record<Segment, ScoreRule[]>;
export interface ScoreLine { ruleId: string; label: string; points: number }
export interface ScoreResult { score: number; lines: ScoreLine[] }

export const HAS_LABELS: Record<'phone' | 'email' | 'website' | 'siren', string> = {
  phone: 'Téléphone connu', email: 'E-mail connu', website: 'Site web connu', siren: 'SIREN connu',
};

export function headcountBand(code: string | null | undefined): HeadcountBand {
  if (!code || code === 'NN') return 'unknown';
  if (code === '00') return 'zero';
  if (['01', '02', '03'].includes(code)) return 'micro';
  if (['11', '12'].includes(code)) return 'small';
  if (['21', '22'].includes(code)) return 'medium';
  if (/^\d\d$/.test(code) && Number(code) >= 31) return 'large';
  return 'unknown';
}

/** Âge en années révolues à la date `today` ; null si date de création inconnue. */
export function ageYears(foundedOn: string | null | undefined, today = new Date()): number | null {
  if (!foundedOn) return null;
  const d = new Date(foundedOn);
  if (Number.isNaN(d.getTime())) return null;
  let y = today.getFullYear() - d.getFullYear();
  if (today.getMonth() < d.getMonth() || (today.getMonth() === d.getMonth() && today.getDate() < d.getDate())) y--;
  return y;
}

export function matchesCondition(row: ProspectRow, c: ScoreCondition, today = new Date()): boolean {
  const { company: co, establishment: e } = row;
  switch (c.kind) {
    case 'has': return c.field === 'siren' ? Boolean(co.siren) : Boolean(e?.[c.field]);
    case 'category': return row.categoryIds.includes(c.categoryId);
    case 'headcount': return headcountBand(co.headcount_range) === c.band;
    // Réseau : uniquement quand la collecte l'a détecté ; « pas de réseau détecté » sinon.
    case 'network': return (co.is_network === true) === c.value;
    case 'opposition': return co.opposition_prospection;
    case 'age': {
      const a = ageYears(co.founded_on, today);
      return a !== null && (c.op === 'lt' ? a < c.years : a >= c.years);
    }
    case 'postal': return Boolean(e?.postal_code) && c.prefixes.some((p) => p && e!.postal_code!.startsWith(p));
  }
}

export function scoreRow(row: ProspectRow, rules: ScoreRule[], today = new Date()): ScoreResult {
  const lines: ScoreLine[] = [];
  for (const r of rules) {
    if (r.active && r.points !== 0 && matchesCondition(row, r.condition, today)) lines.push({ ruleId: r.id, label: r.label, points: r.points });
  }
  return { score: lines.reduce((s, l) => s + l.points, 0), lines };
}

/** Libellé automatique d'une condition (proposé à la création d'une règle). */
export function conditionLabel(c: ScoreCondition, categories: Category[]): string {
  switch (c.kind) {
    case 'has': return HAS_LABELS[c.field];
    case 'category': return `Catégorie : ${categories.find((x) => x.id === c.categoryId)?.label ?? 'supprimée'}`;
    case 'headcount': return HEADCOUNT_BAND_LABELS[c.band];
    case 'network': return c.value ? 'Réseau / enseigne détecté' : 'Pas de réseau détecté';
    case 'opposition': return 'Opposition à la prospection (SIRENE)';
    case 'age': return c.op === 'lt' ? `Créée il y a moins de ${c.years} an(s)` : `Créée il y a ${c.years} an(s) ou plus`;
    case 'postal': return `Code postal commençant par ${c.prefixes.join(', ')}`;
  }
}

let seq = 0;
export const newRuleId = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`;

/**
 * Règles proposées par défaut (modifiables dans Paramètres). Logique : on privilégie les fiches joignables
 * (téléphone, e-mail), puis les profils les plus proches de la cible CarAlly.
 */
export function defaultRules(segment: Segment, categories: Category[]): ScoreRule[] {
  const cat = (label: string) => categories.find((c) => c.segment === segment && c.label === label)?.id;
  const out: ScoreRule[] = [];
  const add = (id: string, points: number, condition: ScoreCondition, active = true) => {
    out.push({ id, label: conditionLabel(condition, categories), points, active, condition });
  };
  const addCat = (id: string, label: string, points: number) => { const cid = cat(label); if (cid) add(id, points, { kind: 'category', categoryId: cid }); };
  add('phone', 25, { kind: 'has', field: 'phone' });
  add('email', 20, { kind: 'has', field: 'email' });
  add('website', 5, { kind: 'has', field: 'website' });
  if (segment === 'repairer') {
    addCat('cat-meca', 'Garage mécanique généraliste', 20);
    addCat('cat-carro', 'Carrosserie', 15);
    addCat('cat-pneu', 'Pneumatiques', 5);
    add('independant', 15, { kind: 'network', value: false });
    add('micro', 10, { kind: 'headcount', band: 'micro' });
    add('recent', 10, { kind: 'age', op: 'lt', years: 3 });
  } else {
    addCat('cat-transport', 'Transport et logistique', 20);
    addCat('cat-btp', 'BTP', 15);
    addCat('cat-domicile', 'Services à domicile', 15);
    addCat('cat-taxi', 'Taxis / VTC', 10);
    addCat('cat-location', 'Location de véhicules', 10);
    add('small', 15, { kind: 'headcount', band: 'small' });
    add('medium', 20, { kind: 'headcount', band: 'medium' });
    add('micro', 5, { kind: 'headcount', band: 'micro' });
  }
  add('opposition', -10, { kind: 'opposition' });
  return out;
}

export function rulesFor(stored: Partial<ScoringRules> | null | undefined, segment: Segment, categories: Category[]): ScoreRule[] {
  return stored?.[segment] ?? defaultRules(segment, categories);
}

/** Niveau d'affichage : ≥ 60 fort, ≥ 30 moyen, sinon faible. */
export const scoreTier = (s: number) => (s >= 60 ? 'high' : s >= 30 ? 'mid' : 'low');
