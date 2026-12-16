// Import CSV (Excel : « Enregistrer sous… CSV »). Les lignes passent par l'aperçu avant import.
import type { NewResult, PayloadField, Segment } from '../data/types';
import { normalize } from './filters';

export const MAX_IMPORT_ROWS = 5000;

/** Analyse un CSV (séparateur « ; », « , » ou tabulation détecté sur l'en-tête ; guillemets gérés). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = [';', ',', '\t'].map((s) => [s, firstLine.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

export type ImportField = 'legal_name' | 'display_name' | 'siren' | 'siret' | 'address' | 'postal_code' | 'city' | 'phone' | 'email' | 'website' | 'naf';

export const IMPORT_FIELDS: Record<ImportField, string> = {
  legal_name: 'Raison sociale / nom *', display_name: 'Nom commercial', siren: 'SIREN', siret: 'SIRET', naf: 'Code NAF',
  address: 'Adresse', postal_code: 'Code postal', city: 'Ville', phone: 'Téléphone', email: 'E-mail', website: 'Site internet',
};

const HINTS: [ImportField, RegExp][] = [
  ['siret', /^siret/], ['siren', /^siren/], ['display_name', /(nom commercial|enseigne)/],
  ['legal_name', /(raison sociale|^nom|^entreprise|^societe|^denomination)/], ['naf', /(naf|ape)/],
  ['postal_code', /(code postal|^cp$|postal)/], ['city', /(ville|commune|localite)/], ['address', /adresse/],
  ['phone', /(tel|phone|portable|mobile)/], ['email', /(mail|courriel)/], ['website', /(site|web|url)/],
];

/** Propose une correspondance colonne → champ d'après les en-têtes. */
export function guessMapping(headers: string[]): (ImportField | '')[] {
  const used = new Set<ImportField>();
  return headers.map((h) => {
    const n = normalize(h).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    const hit = HINTS.find(([f, re]) => !used.has(f) && re.test(n));
    if (hit) used.add(hit[0]);
    return hit ? hit[0] : '';
  });
}

export interface BuildResult { rows: NewResult[]; warnings: string[] }

/** Transforme les lignes en fiches d'aperçu (source « import », niveau « déclaré » ; rien n'est inventé). */
export function buildImportRows(data: string[][], mapping: (ImportField | '')[], segment: Segment, fileName: string, at = new Date().toISOString()): BuildResult {
  const warnings: string[] = [];
  const rows: NewResult[] = [];
  const seen = new Set<string>();
  const url = `import:${fileName}`;
  data.slice(0, MAX_IMPORT_ROWS).forEach((line, i) => {
    const get = (f: ImportField) => {
      const idx = mapping.indexOf(f);
      const v = idx >= 0 ? (line[idx] ?? '').trim() : '';
      return v || null;
    };
    const n = i + 2; // numéro de ligne dans le fichier (en-tête = 1)
    const name = get('legal_name');
    if (!name) { warnings.push(`Ligne ${n} : nom absent, ignorée.`); return; }
    let siren = get('siren')?.replace(/\s/g, '') ?? null;
    let siret = get('siret')?.replace(/\s/g, '') ?? null;
    if (siret && !/^\d{14}$/.test(siret)) { warnings.push(`Ligne ${n} : SIRET invalide ignoré.`); siret = null; }
    if (siren && !/^\d{9}$/.test(siren)) { warnings.push(`Ligne ${n} : SIREN invalide ignoré.`); siren = null; }
    if (!siren && siret) siren = siret.slice(0, 9);
    let email = get('email');
    if (email && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) { warnings.push(`Ligne ${n} : e-mail invalide ignoré.`); email = null; }
    let website = get('website');
    if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;
    const cp = get('postal_code');
    const F = (v: string | null): PayloadField => ({ v, src: 'import', lvl: v ? 'declare' : 'inconnu', url, at });
    const key = siret ? `siret:${siret}` : siren ? `siren:${siren}` : `import:${normalize(name)}|${cp ?? ''}`;
    if (seen.has(key)) { warnings.push(`Ligne ${n} : doublon dans le fichier, ignorée.`); return; }
    seen.add(key);
    const company: Record<string, PayloadField> = { legal_name: F(name) };
    if (siren) company.siren = F(siren);
    if (get('display_name')) company.display_name = F(get('display_name'));
    if (get('naf')) company.naf = F(get('naf'));
    const est: Record<string, PayloadField> = {};
    if (siret) est.siret = F(siret);
    for (const f of ['address', 'city', 'phone'] as const) if (get(f)) est[f] = F(get(f));
    if (cp) { est.postal_code = F(cp); est.department = F(cp.slice(0, 2)); }
    if (email) est.email = F(email);
    if (website) est.website = F(website);
    rows.push({ match_key: key, segment, display_name: get('display_name') ?? name, city: get('city'), payload: { company: { fields: company }, establishment: { fields: est } } });
  });
  const outside = rows.filter((r) => { const cp = r.payload.establishment.fields.postal_code?.v; return cp && !['78', '92'].includes(cp.slice(0, 2)); }).length;
  if (outside) warnings.push(`${outside} fiche(s) hors Yvelines et Hauts-de-Seine (pilote limité au 78 et au 92) : vérifiez avant import.`);
  if (data.length > MAX_IMPORT_ROWS) warnings.push(`Seules les ${MAX_IMPORT_ROWS} premières lignes sont prises en compte.`);
  return { rows, warnings };
}
