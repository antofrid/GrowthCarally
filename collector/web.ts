// Enrichissement des coordonnées par lecture ciblée des sites web des entreprises (S00 §5.4, D-22).
// - Site connu (OSM, import) : lu tel quel. Sinon : quelques noms de domaine plausibles sont essayés
//   (nom-de-l-entreprise.fr / .com) et retenus seulement si la page cite le SIREN de l'entreprise
//   (« déclaré ») ou son nom ET son code postal (« déduit », à vérifier).
// - Au plus 3 pages par site (accueil, contact, mentions légales), 1 requête/s par site, robots.txt respecté,
//   pages ≤ 1,5 Mo, HTML jamais stocké : seuls téléphone, e-mail, site, l'URL source et la date sont gardés.
// - Seuls les champs vides sont complétés : rien n'écrase une valeur existante.
import { lookup } from 'node:dns/promises';
import type { Fields, FieldValue, Stats } from './types.ts';
import { norm, sleep } from './util.ts';

export const WEB_UA = 'Mozilla/5.0 (compatible; growth-collector/0.3; prospection B2B, lecture page contact)';
const BOT_TOKEN = 'growth-collector';
const MAX_BYTES = 1_500_000;
const PAGE_TIMEOUT_MS = 10_000;
const SAME_HOST_DELAY_MS = 1_000;

/** Établissement à enrichir (lu dans le CRM ou, en essai à blanc, dans une collecte en mémoire). */
export interface WebTarget {
  key: string;                 // siret:… | osm:…
  siret: string | null;
  siren: string | null;
  osmRef: string | null;
  segment: 'repairer' | 'fleet';
  names: string[];             // enseigne, nom commercial, raison sociale (du plus précis au plus général)
  postalCode: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
}

export type SiteMethod = 'connu' | 'siren' | 'nom+cp';

export interface WebResult {
  target: WebTarget;
  site: string | null;
  method: SiteMethod | null;
  fields: Fields;              // uniquement les champs nouveaux (phone, email, website)
  pages: string[];
}

// --------------------------------------------------------------------------- fonctions pures (testées)

const LEGAL = new Set(['sarl', 'sas', 'sasu', 'eurl', 'sa', 'snc', 'sci', 'ei', 'eirl', 'scop', 'selarl', 'et', 'cie', 'fils', 'freres']);
const WEAK = new Set(['le', 'la', 'les', 'de', 'du', 'des', 'l', 'd', 'a', 'au', 'aux', 'en', 'sur', 'mr', 'mme', 'm']);
const GENERIC = new Set(['garage', 'garages', 'auto', 'autos', 'automobile', 'automobiles', 'carrosserie', 'services', 'service', 'centre', 'pneus', 'pneu', 'mecanique', 'reparation']);

function nameTokens(name: string): string[] {
  return norm(name.replace(/\(.*?\)/g, ' ')).split(' ').filter((t) => t && !LEGAL.has(t) && !WEAK.has(t));
}

/** Noms de domaine plausibles (au plus 8), du plus probable au moins probable. */
export function candidateDomains(names: string[], segment: 'repairer' | 'fleet' = 'fleet'): string[] {
  const out: string[] = [];
  const add = (label: string) => {
    if (label.length < 4 || label.length > 40 || /^-|-$/.test(label)) return;
    for (const tld of ['fr', 'com']) {
      const d = `${label}.${tld}`;
      if (!out.includes(d)) out.push(d);
    }
  };
  for (const n of names) {
    const t = nameTokens(n);
    if (!t.length || t.length > 5) continue;
    const specific = t.filter((x) => !GENERIC.has(x));
    if (!specific.length) continue;                       // « GARAGE AUTO » seul : trop vague
    add(t.join('-'));
    add(t.join(''));
    if (specific.length < t.length && specific.join('').length >= 5) add(specific.join('-'));
    // Réparateur nommé sans mot du métier (« SARL DUPONT ») : variantes « garage-dupont », « dupont-auto ».
    if (segment === 'repairer' && specific.length === t.length && specific.length <= 2) {
      add(`garage-${specific.join('-')}`); add(`${specific.join('-')}-auto`);
    }
    if (out.length >= 8) break;
  }
  return out.slice(0, 8);
}

/** Texte brut d'une page HTML (scripts et styles retirés, entités courantes décodées). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&#64;|&commat;/gi, '@').replace(/&#43;/g, '+')
    .replace(/&eacute;/gi, 'é').replace(/&egrave;/gi, 'è').replace(/&agrave;/gi, 'à')
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/[ \t ]+/g, ' ');
}

export interface Link { href: string; text: string }

export function extractLinks(html: string): Link[] {
  const out: Link[] = [];
  const re = /<a\b[^>]*?href\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (let m; (m = re.exec(html)) && out.length < 500;) out.push({ href: m[1].trim(), text: htmlToText(m[2]).trim() });
  return out;
}

/** Numéro français normalisé « +33 1 23 45 67 89 », ou null s'il n'est pas plausible. */
export function normalizePhone(raw: string): string | null {
  let d = raw.replace(/[^\d+]/g, '');
  if (d.startsWith('+33')) d = '0' + d.slice(3).replace(/^0/, '');
  else if (d.startsWith('0033')) d = '0' + d.slice(4).replace(/^0/, '');
  if (!/^0[1-9]\d{8}$/.test(d)) return null;
  if (/^0(\d)\1{8}$/.test(d) || /^0123456789$/.test(d)) return null;   // numéros factices
  return `+33 ${d[1]} ${d.slice(2, 4)} ${d.slice(4, 6)} ${d.slice(6, 8)} ${d.slice(8, 10)}`;
}

const PHONE_RE = /(?:\+33[\s.\-]?(?:\(0\)[\s.\-]?)?|0033[\s.\-]?|\b0)[1-9](?:[\s.\-]?\d{2}){4}\b/g;

/** Téléphones : liens tel: d'abord, puis numéros du texte ; classés par fréquence. */
export function extractPhones(html: string, text: string): string[] {
  const count = new Map<string, number>();
  const bump = (p: string | null, w: number) => { if (p) count.set(p, (count.get(p) ?? 0) + w); };
  for (const m of html.matchAll(/href\s*=\s*["']tel:([^"']+)["']/gi)) bump(normalizePhone(decodeURIComponent(m[1])), 3);
  for (const m of text.matchAll(PHONE_RE)) bump(normalizePhone(m[0]), 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p);
}

/** Décode une adresse protégée par Cloudflare (attribut data-cfemail). */
export function decodeCfEmail(hex: string): string {
  const key = parseInt(hex.slice(0, 2), 16);
  let s = '';
  for (let i = 2; i + 1 < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return s;
}

const EMAIL_RE = /[a-z0-9][a-z0-9._%+\-]{0,63}@[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?(?:\.[a-z0-9\-]{1,63})*\.[a-z]{2,12}/gi;
const BAD_EMAIL = /\.(png|jpe?g|gif|webp|svg|css|js)$|@(example|exemple|domain|domaine|email|test|sentry|wixpress|sentry-next)\.|^(votre|your|nom|name|prenom|email|e-mail|mail|user|exemple|example|xxx)@|noreply|no-reply|ne-pas-repondre|webmaster@|privacy|rgpd@|dpo@|^[0-9a-f]{20,}@/i;
export const FREE_MAIL = /@(gmail|googlemail|orange|wanadoo|free|sfr|neuf|hotmail|outlook|live|yahoo|laposte|aol|icloud|me|bbox|numericable)\.[a-z.]+$/i;

export function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
}

/**
 * E-mails retenus : adresse du même domaine que le site, ou messagerie grand public (gmail, orange…).
 * Une adresse d'un autre domaine n'est retenue que dans un lien mailto: hors mentions légales (évite l'hébergeur, l'agence web).
 */
export function extractEmails(html: string, text: string, siteHost: string, legalPage: boolean): string[] {
  const found: { e: string; w: number }[] = [];
  const push = (raw: string, w: number, mailto: boolean) => {
    const e = raw.trim().toLowerCase().replace(/^mailto:/, '').split('?')[0];
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e) || BAD_EMAIL.test(e)) return;
    const dom = e.split('@')[1].replace(/^www\./, '');
    const same = !!siteHost && (dom === siteHost || siteHost.endsWith('.' + dom) || dom.endsWith('.' + siteHost));
    if (!same && !FREE_MAIL.test(e) && (!mailto || legalPage)) return;
    found.push({ e, w: w + (same ? 2 : 0) });
  };
  for (const m of html.matchAll(/href\s*=\s*["']mailto:([^"']+)["']/gi)) push(decodeURIComponent(m[1]), 3, true);
  for (const m of html.matchAll(/data-cfemail\s*=\s*["']([0-9a-f]+)["']/gi)) push(decodeCfEmail(m[1]), 3, true);
  for (const m of text.matchAll(EMAIL_RE)) push(m[0], 1, false);
  const score = new Map<string, number>();
  for (const f of found) score.set(f.e, (score.get(f.e) ?? 0) + f.w);
  return [...score.entries()].sort((a, b) => b[1] - a[1]).map(([e]) => e);
}

/** Le texte cite-t-il ce SIREN (espaces ou points tolérés entre les chiffres) ? */
export function mentionsSiren(text: string, siren: string | null): boolean {
  if (!siren || !/^\d{9}$/.test(siren)) return false;
  const compact = text.replace(/(\d)[\s. \-]+(?=\d)/g, '$1');
  return new RegExp(`(^|\\D)${siren}(\\d{5})?(\\D|$)`).test(compact);
}

/** Nom (tous les mots distinctifs) ET code postal (ou nom de la commune) présents dans la page. */
export function mentionsNameAndPostcode(text: string, names: string[], postalCode: string | null, city: string | null = null): boolean {
  const page = ` ${norm(text)} `;
  const cp = !!postalCode && new RegExp(`(^|\\D)${postalCode}(\\D|$)`).test(text);
  const c = norm(city);
  if (!cp && !(c.length >= 4 && page.includes(` ${c} `))) return false;
  return names.some((n) => {
    const specific = nameTokens(n).filter((t) => !GENERIC.has(t) && t.length >= 3);
    return specific.length > 0 && specific.join('').length >= 4 && specific.every((t) => page.includes(` ${t} `));
  });
}

/** Règles robots.txt applicables (groupe « growth-collector » sinon « * ») : vrai si le chemin est autorisé. */
export function robotsAllows(robots: string, path: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; p: string }[] }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const k = m[1].toLowerCase(); const v = m[2].trim();
    if (k === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(v.toLowerCase()); lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (cur && (k === 'allow' || k === 'disallow') && v) cur.rules.push({ allow: k === 'allow', p: v });
    }
  }
  const g = groups.find((x) => x.agents.some((a) => a !== '*' && BOT_TOKEN.startsWith(a))) ?? groups.find((x) => x.agents.includes('*'));
  if (!g) return true;
  let best: { allow: boolean; len: number } | null = null;
  for (const r of g.rules) {
    const re = new RegExp('^' + r.p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (re.test(path) && (!best || r.p.length > best.len || (r.p.length === best.len && r.allow))) best = { allow: r.allow, len: r.p.length };
  }
  return best ? best.allow : true;
}

/** Liens internes « contact » et « mentions légales » de la page d'accueil. */
export function pickSubpages(links: Link[], base: string): { contact: string | null; legal: string | null } {
  let contact: string | null = null; let legal: string | null = null;
  const host = hostOf(base);
  for (const l of links) {
    let u: URL;
    try { u = new URL(l.href, base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || hostOf(u.href) !== host) continue;
    u.hash = '';
    const hay = norm(`${l.text} ${u.pathname}`);
    if (!legal && /mentions? legales?|legal notice|informations? legales?|\bimpressum\b|\bcgu\b|mentions/.test(hay)) legal = u.href;
    else if (!contact && /\bcontact|nous (trouver|joindre|contacter)|acces|coordonnees/.test(hay)) contact = u.href;
  }
  return { contact, legal };
}

/** Sites tiers qui ne sont pas le site de l'entreprise (réseaux sociaux, annuaires, constructeurs de sites). */
const NOT_OWN_SITE = /(^|\.)(facebook|instagram|linkedin|twitter|x|youtube|tiktok|pagesjaunes|google|goo|yelp|tripadvisor|societe|pappers|infogreffe|verif|sirene|annuaire-entreprises|wa|linktr|linktree|allogarage|vroomly|idgarages|ad|autobutler|mappy|waze|apple|bing|sedo|afternic|dan|godaddy|hugedomains|parkingcrew|bodis)\.[a-z.]+$/i;

export function isOwnSite(url: string): boolean {
  const h = hostOf(url);
  return !!h && !NOT_OWN_SITE.test(h);
}

// --------------------------------------------------------------------------- accès réseau

export function bump(stats: Stats, k: string, n = 1) { stats.counts = stats.counts ?? {}; stats.counts[k] = (stats.counts[k] ?? 0) + n; }

interface Page { url: string; html: string; text: string }

async function readLimited(res: Response): Promise<string | null> {
  const type = res.headers.get('content-type') ?? '';
  if (type && !/html|text\/plain/i.test(type)) return null;
  if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) return null;
  if (!res.body) return await res.text();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > MAX_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const buf = Buffer.concat(chunks);
  const utf = buf.toString('utf8');
  return /charset=["']?(iso-8859-1|windows-1252)/i.test(type + utf.slice(0, 2000)) ? buf.toString('latin1') : utf;
}

/** Lecteur d'un site : robots.txt lu une fois, 1 requête/s, compteurs dans stats. */
class SiteReader {
  private robots: string | null | undefined;
  private last = 0;
  private origin: string;
  private stats: Stats;
  constructor(origin: string, stats: Stats) { this.origin = origin; this.stats = stats; }

  private async get(url: string): Promise<{ res: Response; body: string | null } | null> {
    const wait = this.last + SAME_HOST_DELAY_MS - Date.now();
    if (wait > 0) await sleep(wait);
    this.last = Date.now();
    this.stats.apiCalls.site = (this.stats.apiCalls.site ?? 0) + 1;
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
        headers: { 'User-Agent': WEB_UA, Accept: 'text/html,text/plain;q=0.9', 'Accept-Language': 'fr-FR,fr;q=0.9' } });
      if (!res.ok) { await res.body?.cancel(); return { res, body: null }; }
      return { res, body: await readLimited(res) };
    } catch { return null; }
  }

  async page(url: string): Promise<Page | null> {
    if (this.robots === undefined) {
      const r = await this.get(new URL('/robots.txt', this.origin).href);
      this.robots = r?.res.ok && r.body ? r.body : null;
    }
    const path = new URL(url).pathname + new URL(url).search;
    if (this.robots && !robotsAllows(this.robots, path)) { bump(this.stats, 'robots_refus'); return null; }
    const r = await this.get(url);
    if (!r?.body) return null;
    if (r.res.url && hostOf(r.res.url) !== hostOf(this.origin)) this.origin = new URL(r.res.url).origin;
    return { url: r.res.url || url, html: r.body, text: htmlToText(r.body) };
  }

  get base() { return this.origin; }
}

async function resolves(domain: string): Promise<boolean> {
  try {
    await Promise.race([lookup(domain), sleep(4000).then(() => { throw new Error('dns'); })]);
    return true;
  } catch { return false; }
}

async function openHome(start: string, stats: Stats): Promise<{ reader: SiteReader; home: Page } | null> {
  const u = new URL(start);
  const reader = new SiteReader(u.origin, stats);
  const home = await reader.page(u.href);
  if (!home || !isOwnSite(home.url)) return null;
  return { reader, home };
}

/** Enrichit un établissement (au plus 3 pages lues + robots.txt). */
export async function enrichTarget(t: WebTarget, stats: Stats, at = new Date().toISOString()): Promise<WebResult> {
  const out: WebResult = { target: t, site: null, method: null, fields: {}, pages: [] };
  let opened: { reader: SiteReader; home: Page } | null = null;

  if (t.website && isOwnSite(t.website)) {
    try { opened = await openHome(/^https?:\/\//i.test(t.website) ? t.website : `https://${t.website}`, stats); } catch { /* URL invalide */ }
    if (opened) out.method = 'connu';
  } else if (!t.website) {
    for (const d of candidateDomains(t.names, t.segment)) {
      stats.apiCalls.dns = (stats.apiCalls.dns ?? 0) + 1;
      if (!(await resolves(d))) continue;
      opened = await openHome(`https://${d}/`, stats) ?? await openHome(`http://${d}/`, stats);
      if (opened) break;
    }
  }
  if (!opened) return out;

  const { reader, home } = opened;
  const pages: { p: Page; legal: boolean }[] = [{ p: home, legal: false }];
  const sub = pickSubpages(extractLinks(home.html), home.url);
  if (sub.contact) { const p = await reader.page(sub.contact); if (p) pages.push({ p, legal: false }); }
  if (sub.legal) { const p = await reader.page(sub.legal); if (p) pages.push({ p, legal: true }); }

  if (out.method !== 'connu') {
    const all = pages.map((x) => x.p.text).join('\n');
    if (mentionsSiren(all, t.siren)) out.method = 'siren';
    else if (mentionsNameAndPostcode(all, t.names, t.postalCode, t.city)) out.method = 'nom+cp';
    else { bump(stats, 'domaine_rejete'); return out; }   // domaine existant mais d'une autre entité : rien n'est retenu
  }

  const site = new URL(home.url).origin + '/';
  out.site = site;
  out.pages = pages.map((x) => x.p.url);
  const host = hostOf(site);
  const lvl = out.method === 'nom+cp' ? 'deduit' : 'declare';
  const F = (v: string, url: string): FieldValue => ({ v, src: 'site', lvl, url, at });

  if (!t.website) out.fields.website = F(site, pages.find((x) => mentionsSiren(x.p.text, t.siren))?.p.url ?? home.url);
  if (!t.phone) {
    for (const { p, legal } of pages) {
      if (legal) continue;                                      // mentions légales : souvent le numéro de l'hébergeur
      const ph = extractPhones(p.html, p.text)[0];
      if (ph) { out.fields.phone = F(ph, p.url); break; }
    }
  }
  if (!t.email) {
    for (const { p, legal } of [...pages.filter((x) => !x.legal), ...pages.filter((x) => x.legal)]) {
      const em = extractEmails(p.html, p.text, host, legal)[0];
      if (em) { out.fields.email = F(em, p.url); break; }
    }
  }
  return out;
}

/** Enrichit une liste d'établissements en parallèle (sites différents), avec un budget de temps. */
export async function enrichSites(targets: WebTarget[], stats: Stats, opts: { concurrency?: number; budgetMs?: number } = {}) {
  const concurrency = opts.concurrency ?? 12;
  const deadline = Date.now() + (opts.budgetMs ?? 40 * 60_000);
  const results: WebResult[] = [];
  let i = 0; let skipped = 0;
  async function worker() {
    for (;;) {
      if (Date.now() > deadline) { if (i < targets.length) { skipped = targets.length - i; i = targets.length; } return; }
      const t = targets[i++];
      if (!t) return;
      try { results.push(await enrichTarget(t, stats)); } catch { /* site injoignable : ignoré */ }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { results, skipped };
}
