// S04 — Règles de rapprochement et d'effets de la synchro CarAlly.
// Copie fidèle de apply_carally_sync / carally_apply_effects (migration s04) pour le mode démo,
// et libellés pour l'écran. La base reste la référence en mode réel.
import type { CarallyAccount, CarallyMatchStatus, CommercialStatus, Company, Establishment } from '../data/types';

export const MATCH_LABELS: Record<CarallyMatchStatus, string> = {
  auto: 'Rapproché (SIRET)',
  valide: 'Rapproché (validé)',
  a_verifier: 'À vérifier (même SIREN)',
  sans_fiche: 'Sans fiche Growth',
  rejete: 'Rapprochement rejeté',
};

export function isLinked(a: Pick<CarallyAccount, 'match_status' | 'company_id'>) {
  return !!a.company_id && (a.match_status === 'auto' || a.match_status === 'valide');
}

/** Actif = a déjà utilisé CarAlly (réparateur : devis ou réservation ; professionnel : demande ou réservation). */
export function isActive(a: Pick<CarallyAccount, 'requests_count' | 'quotes_count' | 'bookings_count'>, segment: 'repairer' | 'fleet') {
  return segment === 'repairer' ? a.quotes_count > 0 || a.bookings_count > 0 : a.requests_count > 0 || a.bookings_count > 0;
}

/** Rapprochement automatique : SIRET exact → auto ; même SIREN → à vérifier ; sinon sans fiche. Fiches démo exclues en réel. */
export function matchAccount(siret: string, companies: Company[], establishments: Establishment[], includeDemo = false) {
  const ok = (c: Company | undefined) => !!c && (includeDemo || !c.is_demo);
  const est = establishments.find((e) => e.siret === siret && ok(companies.find((c) => c.id === e.company_id)));
  if (est) return { company_id: est.company_id, match_method: 'siret' as const, match_status: 'auto' as const };
  const comp = companies.find((c) => c.siren === siret.slice(0, 9) && ok(c));
  if (comp) return { company_id: comp.id, match_method: 'siren' as const, match_status: 'a_verifier' as const };
  return { company_id: null, match_method: null, match_status: 'sans_fiche' as const };
}

/**
 * Statut cible après inscription / activation, ou null s'il ne faut pas y toucher.
 * Jamais de rétrogradation ; « Ne plus contacter » n'est jamais modifié ; « Pas intéressé » peut évoluer.
 */
export function targetStatus(step: 'inscription' | 'activation', current: CommercialStatus | null, statuses: CommercialStatus[], segment: 'repairer' | 'fleet') {
  const limit = step === 'inscription' ? 5 : 6;
  if (current && current.sort_order >= limit && current.label !== 'Pas intéressé') return null;
  const labels = step === 'inscription' ? ['Inscrit sur CarAlly'] : ['Actif sur CarAlly', 'Client actif'];
  return statuses.filter((s) => s.segment === segment && s.active && labels.includes(s.label)).sort((a, b) => a.sort_order - b.sort_order)[0] ?? null;
}

export function activitySummary(a: Pick<CarallyAccount, 'requests_count' | 'quotes_count' | 'bookings_count'>) {
  const parts: string[] = [];
  if (a.requests_count) parts.push(`${a.requests_count} demande${a.requests_count > 1 ? 's' : ''}`);
  if (a.quotes_count) parts.push(`${a.quotes_count} devis`);
  if (a.bookings_count) parts.push(`${a.bookings_count} réservation${a.bookings_count > 1 ? 's' : ''}`);
  return parts.join(' · ') || 'Aucune activité';
}
