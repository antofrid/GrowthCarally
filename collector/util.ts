// Outils communs : normalisation, distance, similarité de noms, accès HTTP poli.

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Minuscules, sans accents, ponctuation → espaces. */
export function norm(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Valeur masquée par la source (non diffusible) ou vide → null. */
export function clean(s: unknown): string | null {
  if (s === null || s === undefined) return null;
  const t = String(s).trim();
  if (!t || /\[ND\]/i.test(t) || /^non[- ]diffusible$/i.test(t)) return null;
  return t;
}

const GENERIC = new Set([
  'garage', 'garages', 'sarl', 'sas', 'sasu', 'eurl', 'sa', 'snc', 'ei', 'auto', 'autos', 'automobile', 'automobiles',
  'carrosserie', 'le', 'la', 'les', 'de', 'du', 'des', 'et', 'l', 'd', 'services', 'service', 'centre', 'mr', 'mme',
]);

function tokens(s: string): string[] {
  const all = norm(s).split(' ').filter((t) => t.length > 1);
  const specific = all.filter((t) => !GENERIC.has(t));
  return specific.length ? specific : all;
}

/** Similarité de noms (0 à 1) : recouvrement de mots significatifs. */
export function nameSimilarity(a: string, b: string): number {
  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  if (!ta.size || !tb.size) return 0;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common++;
  return common / Math.min(ta.size, tb.size);
}

/** Distance en mètres (haversine). */
export function distanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const UA = 'growth-collector/0.2 (collecte B2B, usage raisonnable)';

/** GET/POST JSON avec nouvelles tentatives (429/5xx) et délai croissant. */
export async function fetchJson(url: string, init: RequestInit = {}, tries = 4): Promise<unknown> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { ...init, headers: { 'User-Agent': UA, Accept: 'application/json', ...(init.headers ?? {}) } });
      if (res.ok) return await res.json();
      last = new Error(`HTTP ${res.status} sur ${new URL(url).host}`);
      if (res.status !== 429 && res.status < 500) throw last;
    } catch (e) {
      last = e;
      if (e instanceof Error && /^HTTP 4(?!29)/.test(e.message)) throw e;
    }
    await sleep(1000 * 2 ** i);
  }
  throw last;
}

/** Limiteur de débit simple : au plus un appel toutes les `ms` millisecondes. */
export function rateLimiter(ms: number) {
  let next = 0;
  return async () => {
    const now = Date.now();
    const wait = Math.max(0, next - now);
    next = Math.max(now, next) + ms;
    if (wait) await sleep(wait);
  };
}
