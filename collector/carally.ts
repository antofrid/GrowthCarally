// S04 — Synchro CarAlly en LECTURE SEULE (GitHub Actions).
// Lit la vue growth.growth_export de CarAlly avec le rôle growth_reader (psql, transaction
// en lecture seule, délai court), puis transmet les lignes à apply_carally_sync (Growth).
// Aucune écriture côté CarAlly n'est possible : le rôle n'a que SELECT sur cette vue.
import { spawn } from 'node:child_process';
import { env, exit } from 'node:process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const PAGE = 500;           // lignes par requête (PROJECT §14)
export const MAX_PAGES = 20;       // 10 000 comptes par passage au plus
export const OVERLAP_MIN = 15;     // relecture des 15 dernières minutes (transactions validées en retard)
export const BREAKER = 3;          // échecs consécutifs avant arrêt des passages planifiés

export interface ExportRow {
  carally_id: string; siret: string; department: string | null; signed_up_at: string;
  verification_status: string | null; verified_at: string | null; suspended: boolean;
  can_request: boolean; can_repair: boolean; requests_count: number; first_request_at: string | null;
  quotes_count: number; first_quote_at: string | null; bookings_count: number; first_booking_at: string | null;
  last_activity_at: string | null; changed_at: string;
}

const COLS: (keyof ExportRow)[] = ['carally_id', 'siret', 'department', 'signed_up_at', 'verification_status', 'verified_at',
  'suspended', 'can_request', 'can_repair', 'requests_count', 'first_request_at', 'quotes_count', 'first_quote_at',
  'bookings_count', 'first_booking_at', 'last_activity_at', 'changed_at'];

/** Requête paginée par curseur (changed_at, carally_id). Les valeurs passent par des variables psql (:'x'), jamais concaténées. */
export const PAGE_SQL = `select coalesce(json_agg(t), '[]'::json) from (
  select ${COLS.join(', ')} from growth.growth_export
  where (changed_at, carally_id) > (:'cur_at'::timestamptz, :'cur_id'::uuid)
  order by changed_at, carally_id limit ${PAGE}) t`;

/** Ne garde que les colonnes attendues (au cas où la vue gagnerait une colonne). */
export function sanitize(rows: unknown): ExportRow[] {
  if (!Array.isArray(rows)) throw new Error('Réponse CarAlly inattendue');
  return rows.filter((r) => r && typeof r === 'object' && /^[0-9]{14}$/.test(String((r as ExportRow).siret)))
    .map((r) => Object.fromEntries(COLS.map((k) => [k, (r as ExportRow)[k] ?? null])) as unknown as ExportRow);
}

export function startCursor(last: string | null, full: boolean): { at: string; id: string } {
  const zero = '00000000-0000-0000-0000-000000000000';
  if (full || !last) return { at: '1970-01-01T00:00:00Z', id: zero };
  return { at: new Date(new Date(last).getTime() - OVERLAP_MIN * 60_000).toISOString(), id: zero };
}

/** Une page via psql. La requête passe par l'entrée standard (les variables :'x' ne sont pas interprétées avec -c). */
export function readPage(dbUrl: string, cur: { at: string; id: string }): Promise<ExportRow[]> {
  return new Promise((resolve, reject) => {
    const p = spawn('psql', [dbUrl, '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-v', `cur_at=${cur.at}`, '-v', `cur_id=${cur.id}`], {
      env: { ...env, PGOPTIONS: '-c default_transaction_read_only=on -c statement_timeout=10000', PGCONNECT_TIMEOUT: '10', PGAPPNAME: 'carally-growth-sync' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = ''; let err = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('Délai dépassé (30 s) en lisant CarAlly')); }, 30_000);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`psql (code ${code}) : ${err.trim().slice(0, 500)}`));
      try { resolve(sanitize(JSON.parse(out.trim() || '[]'))); } catch (e) { reject(e as Error); }
    });
    p.stdin.end(PAGE_SQL + ';\n');
  });
}

export async function readAll(read: (cur: { at: string; id: string }) => Promise<ExportRow[]>, start: { at: string; id: string }) {
  const rows: ExportRow[] = [];
  let cur = start;
  for (let p = 0; p < MAX_PAGES; p++) {
    const page = await read(cur);
    rows.push(...page);
    if (page.length < PAGE) return { rows, complete: true };
    const last = page[page.length - 1];
    cur = { at: last.changed_at, id: last.carally_id };
  }
  return { rows, complete: false };
}

export function maxCursor(prev: string | null, rows: ExportRow[]): string | null {
  let m = prev ? new Date(prev).getTime() : -Infinity;
  for (const r of rows) m = Math.max(m, new Date(r.changed_at).getTime());
  return Number.isFinite(m) ? new Date(m).toISOString() : null;
}

function check<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

/** Données fictives pour l'essai à blanc (SIRET 000…, inexistants). */
export const FIXTURE: ExportRow[] = [
  { carally_id: '00000000-0000-4000-8000-000000000001', siret: '00012345600011', department: '78', signed_up_at: '2026-12-01T09:00:00Z',
    verification_status: 'verified', verified_at: '2026-12-02T09:00:00Z', suspended: false, can_request: false, can_repair: true,
    requests_count: 0, first_request_at: null, quotes_count: 2, first_quote_at: '2026-12-05T09:00:00Z', bookings_count: 0,
    first_booking_at: null, last_activity_at: '2026-12-06T09:00:00Z', changed_at: '2026-12-06T09:00:00Z' },
];

async function main() {
  const mode = env.SYNC_MODE === 'write' ? 'write' : 'dry';
  const full = env.SYNC_FULL === 'true';
  const manual = env.GITHUB_EVENT_NAME === 'workflow_dispatch';
  if (mode === 'dry') {
    const { rows } = await readAll(async (c) => (c.at.startsWith('1970') ? FIXTURE : []), startCursor(null, true));
    console.log(`::notice title=Synchro CarAlly (essai à blanc)::${rows.length} ligne(s) fictive(s) lue(s), aucune connexion à CarAlly, aucune écriture.`);
    return;
  }
  const dbUrl = env.CARALLY_DB_URL;
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Secrets SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY absents');
  const sb: SupabaseClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  if (!dbUrl) {
    console.log('::notice title=Synchro CarAlly::Secret CARALLY_DB_URL absent : rien à faire (voir docs/PROGRESS.md, actions manuelles S04).');
    return;
  }
  if (!/^postgres(ql)?:\/\/growth_reader\./.test(dbUrl)) throw new Error('CARALLY_DB_URL doit utiliser le rôle growth_reader (lecture seule).');

  const settings = check<{ value: { enabled?: boolean } }[]>(await sb.from('settings').select('value').eq('key', 'carally_sync'));
  if (settings[0]?.value?.enabled === false && !manual) { console.log('::notice title=Synchro CarAlly::Désactivée dans Paramètres.'); return; }

  const recent = check<{ status: string; cursor_after: string | null }[]>(
    await sb.from('sync_runs').select('status, cursor_after').eq('kind', 'carally').neq('status', 'ignore').order('started_at', { ascending: false }).limit(BREAKER));
  if (!manual && recent.length === BREAKER && recent.every((r) => r.status === 'erreur')) {
    await sb.from('sync_runs').insert({ mode, status: 'ignore', finished_at: new Date().toISOString(),
      error: `Disjoncteur : ${BREAKER} échecs consécutifs. Relancer à la main (Actions → Synchro CarAlly).` });
    console.log('::warning title=Synchro CarAlly::Disjoncteur ouvert, passage ignoré.');
    return;
  }
  const lastOk = check<{ cursor_after: string | null }[]>(
    await sb.from('sync_runs').select('cursor_after').eq('kind', 'carally').eq('status', 'ok').order('started_at', { ascending: false }).limit(1));
  const start = startCursor(lastOk[0]?.cursor_after ?? null, full);
  const runRow = check<{ id: string }[]>(await sb.from('sync_runs').insert({ mode, cursor_before: start.at }).select('id'));
  const runId = runRow[0].id;
  try {
    const { rows, complete } = await readAll((c) => readPage(dbUrl, c), start);
    const totals: Record<string, number> = {};
    for (let i = 0; i < rows.length; i += PAGE) {
      const r = check<Record<string, number>>(await sb.rpc('apply_carally_sync', { p_rows: rows.slice(i, i + PAGE) }));
      for (const [k, v] of Object.entries(r)) totals[k] = (totals[k] ?? 0) + v;
    }
    const maxAt = maxCursor(lastOk[0]?.cursor_after ?? null, rows);
    check(await sb.from('sync_runs').update({ status: 'ok', finished_at: new Date().toISOString(), rows_read: rows.length,
      cursor_after: maxAt, stats: { ...totals, complet: complete, complete_pass: full } }).eq('id', runId));
    console.log(`::notice title=Synchro CarAlly::${rows.length} compte(s) lu(s) ; ${JSON.stringify(totals)}${complete ? '' : ' (passage partiel, suite au prochain)'}`);
  } catch (e) {
    // Message sans l'URL (mot de passe) : psql peut la citer.
    const msg = String((e as Error).message ?? e).replaceAll(dbUrl, '[CARALLY_DB_URL]').replace(/postgres(ql)?:\/\/\S+/g, '[url]').slice(0, 900);
    await sb.from('sync_runs').update({ status: 'erreur', finished_at: new Date().toISOString(), error: msg }).eq('id', runId);
    throw new Error(msg);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.log(`::error title=Synchro CarAlly::${(e as Error).message}`); exit(1); });
}
