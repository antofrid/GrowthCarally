// API Recherche d'entreprises (DINUM, Licence Ouverte 2.0) : établissements ouverts des départements collectés.
import { SIRENE_INTERVAL_MS, SIRENE_PER_PAGE } from './config.ts';
import { classify } from './classify.ts';
import type { CollectedRecord, Fields, FieldValue, SireneQuery, Stats } from './types.ts';
import { clean, fetchJson, rateLimiter } from './util.ts';

const BASE = 'https://recherche-entreprises.api.gouv.fr/search';

type Json = Record<string, unknown>;

/** Cherche récursivement un indicateur d'opposition (nom de champ variable selon la version de l'API). */
export function findOpposition(obj: unknown, path = '', found: string[] = []): string[] {
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj as Json)) {
      const p = path ? `${path}.${k}` : k;
      if (/opposition/i.test(k) && (v === true || v === 'true' || v === 'O')) found.push(p.replace(/\.\d+\./g, '.*.'));
      else if (v && typeof v === 'object' && !/dirigeants|finances/.test(k)) findOpposition(v, p, found);
    }
  }
  return found;
}

const looksLikeDate = (s: string | null) => !!s && /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(s);

/** Transforme un résultat de l'API en fiches (une par établissement ouvert du département de la requête). */
export function mapSireneResult(r: Json, query: SireneQuery, at: string): CollectedRecord[] {
  const siren = clean(r.siren);
  if (!siren || !/^\d{9}$/.test(siren)) return [];
  const url = `https://annuaire-entreprises.data.gouv.fr/entreprise/${siren}`;
  const F = (v: unknown): FieldValue => ({ v: clean(v), src: 'sirene', lvl: clean(v) === null ? 'inconnu' : 'verifie', url, at });
  const oppositionPaths = findOpposition(r);
  const legal = clean(r.nom_raison_sociale) ?? clean(r.nom_complet);
  if (!legal) return [];
  const naf = clean(r.activite_principale);

  const company: Fields = {
    siren: F(siren),
    legal_name: F(legal),
    legal_form: F(r.nature_juridique),
    naf: F(naf),
    headcount_range: F(r.tranche_effectif_salarie === 'NN' ? null : r.tranche_effectif_salarie),
    company_category: F(r.categorie_entreprise),
    founded_on: F(r.date_creation),
    admin_state: F(r.etat_administratif),
    establishments_count: F(r.nombre_etablissements_ouverts),
    opposition_prospection: F(oppositionPaths.length ? 'true' : 'false'),
  };
  const display = clean(r.nom_complet);
  if (display && display !== legal) company.display_name = F(display);

  const matching = Array.isArray(r.matching_etablissements) ? (r.matching_etablissements as Json[]) : [];
  const out: CollectedRecord[] = [];
  for (const m of matching) {
    const siret = clean(m.siret);
    const cp = clean(m.code_postal);
    if (!siret || !/^\d{14}$/.test(siret)) continue;
    if (!cp?.startsWith(query.department)) continue;             // règle 10
    if (clean(m.etat_administratif) !== 'A') continue;      // S00 : filtrer sur l'établissement
    const tradeRaw = clean(m.nom_commercial);
    const trade = looksLikeDate(tradeRaw) ? null : tradeRaw;
    const signs = Array.isArray(m.liste_enseignes) ? (m.liste_enseignes as unknown[]).map(clean).filter(Boolean) as string[] : [];
    const address = clean(m.adresse);
    const lat = Number(m.latitude); const lon = Number(m.longitude);
    const est: Fields = {
      siret: F(siret),
      trade_name: F(trade),
      sign_name: F(signs[0] ?? null),
      address: F(address),
      postal_code: F(cp),
      city_insee: F(m.commune),
      city: F(m.libelle_commune),
      department: F(query.department),
      lat: F(Number.isFinite(lat) && lat ? lat : null),
      lon: F(Number.isFinite(lon) && lon ? lon : null),
      admin_state: F('A'),
      is_head_office: F(m.est_siege === true ? 'true' : 'false'),
      diffusible: F(address ? 'true' : 'false'),
    };
    const cls = classify(query.segment, [legal, display, trade, ...signs], naf, {
      openEstablishments: Number(r.nombre_etablissements_ouverts) || null, fromKeyword: !!query.q,
    });
    if (cls.isNetwork) company.is_network = { v: 'true', src: 'sirene', lvl: 'deduit', url, at };
    out.push({
      segment: query.segment,
      matchKey: `siret:${siret}`,
      displayName: trade ?? signs[0] ?? legal,
      city: clean(m.libelle_commune),
      sources: ['sirene'],
      company: { fields: { ...company } },
      establishment: { fields: est },
      categories: cls.categories,
      excludedReason: cls.excludedReason,
      queries: [query.id],
      lat: Number.isFinite(lat) && lat ? lat : null,
      lon: Number.isFinite(lon) && lon ? lon : null,
    });
  }
  return out;
}

export function buildSireneUrl(q: SireneQuery, page: number): string {
  const p = new URLSearchParams({ departement: q.department, etat_administratif: 'A', per_page: String(SIRENE_PER_PAGE), page: String(page) });
  if (q.naf) p.set('activite_principale', q.naf);
  if (q.q) p.set('q', q.q);
  if (q.headcount?.length) p.set('tranche_effectif_salarie', q.headcount.join(','));
  return `${BASE}?${p}`;
}

/** Exécute les requêtes ; une même entreprise trouvée deux fois est fusionnée par SIRET. */
export async function collectSirene(queries: SireneQuery[], stats: Stats, maxPagesOverride?: number): Promise<Map<string, CollectedRecord>> {
  const wait = rateLimiter(SIRENE_INTERVAL_MS);
  const bySiret = new Map<string, CollectedRecord>();
  const at = new Date().toISOString();
  const oppositionSeen = new Map<string, number>();
  for (const q of queries) {
    const maxPages = Math.min(q.maxPages, maxPagesOverride ?? Infinity);
    for (let page = 1; page <= maxPages; page++) {
      await wait();
      const data = (await fetchJson(buildSireneUrl(q, page))) as Json;
      stats.apiCalls.sirene = (stats.apiCalls.sirene ?? 0) + 1;
      if (page === 1) stats.queryTotals[q.id] = Number(data.total_results) || 0;
      const results = Array.isArray(data.results) ? (data.results as Json[]) : [];
      for (const r of results) {
        for (const p of findOpposition(r)) oppositionSeen.set(p, (oppositionSeen.get(p) ?? 0) + 1);
        for (const rec of mapSireneResult(r, q, at)) {
          const ex = bySiret.get(rec.matchKey);
          if (ex) {
            if (!ex.queries.includes(q.id)) ex.queries.push(q.id);
            // Un mot-clé ne doit pas exclure une fiche trouvée aussi par son code NAF.
            if (!q.q && ex.excludedReason?.includes('mot-clé')) ex.excludedReason = rec.excludedReason;
          } else bySiret.set(rec.matchKey, rec);
        }
      }
      if (page >= (Number(data.total_pages) || 0)) break;
    }
  }
  stats.notes.push(`Champs d'opposition rencontrés : ${[...oppositionSeen].map(([k, n]) => `${k} (${n})`).join(', ') || 'aucun'}`);
  return bySiret;
}
