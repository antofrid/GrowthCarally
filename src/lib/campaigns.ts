// S05 — Campagnes e-mail : règles pures partagées par le mode démo, l'écran et les tests.
// Les mêmes règles sont appliquées côté base (supabase/migrations/20261218000001_s05_campagnes.sql).
import type {
  Campaign, CampaignRecipient, CampaignStatus, CommercialStatus, Company, Contact, Establishment, EmailTemplate,
  RecipientState, SkipReason, Suppression,
} from '../data/types';

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  brouillon: 'Brouillon', active: 'Active', en_pause: 'En pause (arrêt immédiat)', terminee: 'Terminée',
};
export const RECIPIENT_STATE_LABELS: Record<RecipientState, string> = {
  actif: 'En séquence', termine: 'Séquence terminée', repondu: 'A répondu', arrete: 'Arrêté',
};
export const SKIP_LABELS: Record<SkipReason, string> = {
  deja: 'déjà dans la campagne', sans_email: 'sans e-mail ni portable', archive: 'archivée',
  statut: 'statut qui arrête les campagnes', exclusion: 'liste d’exclusion', autre_segment: 'autre segment',
};

/** Variables disponibles dans les modèles : {{nom}}. */
export const TEMPLATE_VARIABLES: Record<string, string> = {
  entreprise: 'Nom de l’entreprise (enseigne, sinon raison sociale)',
  ville: 'Ville de l’établissement principal',
  salutation: '« Bonjour Prénom Nom, » si un contact est connu, sinon « Bonjour, »',
  expediteur: 'Nom de l’expéditeur (campagne)',
  lien_inscription: 'Lien d’inscription CarAlly (campagne)',
};

const PERSONAL_DOMAINS = new Set(['gmail.com', 'hotmail.com', 'hotmail.fr', 'outlook.com', 'outlook.fr', 'live.fr', 'yahoo.fr', 'yahoo.com',
  'orange.fr', 'wanadoo.fr', 'free.fr', 'sfr.fr', 'laposte.net', 'icloud.com', 'neuf.fr', 'bbox.fr', 'aol.com', 'gmx.fr']);

const EMAIL_RE = /^[^\s@<>()",;]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
export const cleanEmail = (e: string | null | undefined) => {
  const v = (e ?? '').trim().toLowerCase();
  return EMAIL_RE.test(v) ? v : null;
};
export const emailDomain = (e: string) => e.slice(e.lastIndexOf('@') + 1);
export const isPersonalEmail = (e: string) => PERSONAL_DOMAINS.has(emailDomain(e));

/** Portable français → format international sans « + » (336…, 337…), sinon null (même règle que public.fr_mobile). */
export function frMobile(phone: string | null | undefined): string | null {
  const d = (phone ?? '').replace(/\D/g, '');
  if (/^0[67]\d{8}$/.test(d)) return `33${d.slice(1)}`;
  if (/^33[67]\d{8}$/.test(d)) return d;
  if (/^0033[67]\d{8}$/.test(d)) return d.slice(2);
  return null;
}
export const formatMobile = (p: string) => `+33 ${p.slice(2, 3)} ${p.slice(3).replace(/(\d{2})(?=\d)/g, '$1 ')}`;

/** Coordonnées retenues : e-mail du contact sans opposition (le plus ancien), sinon du siège ou d'un autre établissement ;
 * portable (WhatsApp) selon le même ordre. Null s'il n'y a ni l'un ni l'autre. */
export function pickEmail(contacts: Contact[], establishments: Establishment[]): { email: string | null; phone: string | null; contact_id: string | null; contact_name: string | null } | null {
  const okContacts = [...contacts].filter((x) => !x.opposition).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const ests = [...establishments].sort((a, b) => Number(b.is_head_office) - Number(a.is_head_office));
  const c = okContacts.find((x) => cleanEmail(x.email));
  const e = ests.find((x) => cleanEmail(x.email));
  const email = c ? cleanEmail(c.email) : e ? cleanEmail(e.email) : null;
  const phone = okContacts.map((x) => frMobile(x.phone)).find(Boolean) ?? ests.map((x) => frMobile(x.phone)).find(Boolean) ?? null;
  if (!email && !phone) return null;
  return { email, phone, contact_id: c?.id ?? null, contact_name: c?.full_name ?? null };
}

/** Gras façon WhatsApp (*texte*) dans les modèles : gardé pour WhatsApp, retiré pour un e-mail en texte brut. */
export const stripBold = (text: string) => text.replace(/\*([^*\n]+)\*/g, '$1');

/** Liens préremplis pour l'envoi manuel (l'utilisateur envoie lui-même). */
export const mailtoUrl = (to: string, subject: string, body: string) =>
  `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(stripBold(subject))}&body=${encodeURIComponent(stripBold(body))}`;
export const whatsappUrl = (phone: string, text: string) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;

/** Exclusion qui touche cette adresse ou cette entreprise (adresse, domaine, SIREN). */
export function findSuppression(list: Suppression[], email: string | null, siren: string | null): Suppression | undefined {
  const dom = email ? emailDomain(email) : null;
  return list.find((s) => (s.kind === 'email' && s.value === email) || (s.kind === 'domaine' && s.value === dom) || (s.kind === 'siren' && !!siren && s.value === siren));
}

/** Motif qui empêche (ou arrête) l'envoi à une fiche, ou null si elle reste éligible. */
export function blockReason(company: Company, status: CommercialStatus | undefined, suppressed: Suppression | undefined): string | null {
  if (company.archived_at) return 'Fiche archivée';
  if (status?.stops_campaigns) return `Statut : ${status.label}`;
  if (suppressed) return `Exclusion (${suppressed.kind === 'email' ? 'adresse' : suppressed.kind}) : ${suppressed.reason}`;
  return null;
}

export interface RenderVars {
  entreprise: string;
  ville: string;
  salutation: string;
  expediteur: string;
  lien_inscription: string;
}

/** Nom affiché d'une fiche : enseigne de l'établissement, sinon nom d'usage, sinon raison sociale. */
export const companyLabel = (company: Pick<Company, 'display_name' | 'legal_name'>, establishment?: Pick<Establishment, 'trade_name'> | null) =>
  (establishment?.trade_name || company.display_name || company.legal_name).trim();

export function buildVars(r: Pick<CampaignRecipient, 'company_name' | 'city' | 'contact_name'>, campaign: Pick<Campaign, 'sender_name' | 'signup_url'>): RenderVars {
  const name = (r.contact_name ?? '').trim();
  return {
    entreprise: (r.company_name ?? '').trim(),
    ville: r.city ?? '',
    salutation: name ? `Bonjour ${name},` : 'Bonjour,',
    expediteur: campaign.sender_name,
    lien_inscription: campaign.signup_url,
  };
}

/** Variables inconnues ou vides d'un texte : bloquent la validation de l'envoi. */
export function checkTemplate(text: string, vars?: Partial<RenderVars>): { unknown: string[]; empty: string[] } {
  const names = [...text.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/gi)].map((m) => m[1].toLowerCase());
  const unknown = [...new Set(names.filter((n) => !(n in TEMPLATE_VARIABLES)))];
  const empty = vars ? [...new Set(names.filter((n) => n in TEMPLATE_VARIABLES && !String(vars[n as keyof RenderVars] ?? '').trim()))] : [];
  return { unknown, empty };
}

export function renderText(text: string, vars: RenderVars): string {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (all, n: string) => {
    const k = n.toLowerCase() as keyof RenderVars;
    return k in vars ? vars[k] : all;
  });
}

/** Pied de message ajouté d'office (non modifiable, D-39) : moyen simple de ne plus recevoir de messages.
 *  L'expéditeur est identifié par la signature du modèle. */
export function footer(_campaign: Pick<Campaign, 'sender_name'>, unsubscribeUrl: string): string {
  return `Pour ne plus recevoir nos messages : ${unsubscribeUrl}`;
}

export const unsubscribeUrl = (origin: string, token: string) => `${origin.replace(/\/$/, '')}/desinscription?t=${encodeURIComponent(token)}`;

export interface RenderedEmail { subject: string; body: string; problems: string[] }

export function renderEmail(template: Pick<EmailTemplate, 'subject' | 'body'>, vars: RenderVars, campaign: Pick<Campaign, 'sender_name'> & { manual?: boolean; simulation?: boolean }, unsubUrl: string): RenderedEmail {
  const problems: string[] = [];
  for (const part of [template.subject, template.body]) {
    const { unknown, empty } = checkTemplate(part, vars);
    unknown.forEach((u) => problems.push(`Variable inconnue : {{${u}}}`));
    empty.forEach((u) => problems.push(`Variable vide pour ce destinataire : {{${u}}}`));
  }
  const subject = renderText(template.subject, vars).replace(/\s+/g, ' ').trim();
  if (!subject) problems.push('Objet vide');
  if (subject.length > 200) problems.push('Objet trop long (200 caractères au plus)');
  // Envoi manuel (D-40) et envoi automatique (D-45) : pas de pied de désinscription, choix d'Antonio ;
  // seule la simulation le garde.
  const text = renderText(template.body, vars).trim();
  const body = campaign.manual || campaign.simulation === false ? text : `${text}\n\n${footer(campaign, unsubUrl)}`;
  return { subject, body, problems: [...new Set(problems)] };
}

const DAY_MS = 86_400_000;

/** Après l'envoi de l'étape `step` : prochaine étape et date, ou fin de séquence. */
export function afterSend(steps: Campaign['steps'], step: number, sentAt: Date): Pick<CampaignRecipient, 'next_step' | 'next_due_at' | 'state'> {
  const next = steps[step + 1];
  if (!next) return { next_step: step + 1, next_due_at: null, state: 'termine' };
  const gap = Math.max(0, next.day - (steps[step]?.day ?? 0));
  return { next_step: step + 1, next_due_at: new Date(sentAt.getTime() + gap * DAY_MS).toISOString(), state: 'actif' };
}

export const isDue = (r: Pick<CampaignRecipient, 'state' | 'next_due_at'>, now = new Date()) =>
  r.state === 'actif' && !!r.next_due_at && new Date(r.next_due_at).getTime() <= now.getTime();

/** Début du jour courant à Paris (plafond quotidien). */
export function parisDayStart(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(now).reduce<Record<string, string>>((a, p) => ({ ...a, [p.type]: p.value }), {});
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = asUtc - Math.floor(now.getTime() / 1000) * 1000;
  return new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day) - offset);
}

/** Étapes valides : jours croissants à partir de J0, modèle renseigné. */
export function checkSteps(steps: Campaign['steps'], templates: EmailTemplate[]): string[] {
  const p: string[] = [];
  if (!steps.length) p.push('Ajoutez au moins une étape.');
  if (steps.length > 6) p.push('6 étapes au plus.');
  if (steps[0] && steps[0].day !== 0) p.push('La première étape doit être J0.');
  steps.forEach((s, i) => {
    if (!Number.isInteger(s.day) || s.day < 0 || s.day > 90) p.push(`Étape ${i + 1} : jour entre 0 et 90.`);
    if (i > 0 && s.day <= steps[i - 1].day) p.push(`Étape ${i + 1} : le jour doit être après l’étape précédente.`);
    if (!templates.some((t) => t.id === s.template_id)) p.push(`Étape ${i + 1} : choisissez un modèle.`);
  });
  return p;
}

export const SKIP_REASONS: SkipReason[] = ['deja', 'autre_segment', 'archive', 'statut', 'exclusion', 'sans_email'];
