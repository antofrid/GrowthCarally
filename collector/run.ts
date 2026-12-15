// Point d'entrée de la collecte (GitHub Actions : node collector/run.ts).
// COLLECT_MODE=dry (défaut) : collecte et compteurs uniquement, aucune écriture.
// COLLECT_MODE=write : traite la plus ancienne tâche « en_attente » (ou en crée une si lancée à la main),
//   écrit l'aperçu dans collection_results. L'import dans le CRM reste une action humaine (écran Collecte).
import { appendFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SIRENE_QUERIES } from './config.ts';
import { collectSirene } from './sirene.ts';
import { fetchOverpass, mergeOsm } from './osm.ts';
import { summarize, type Summary } from './summary.ts';
import { markSample } from './sample.ts';
import type { CollectedRecord, Segment, Stats } from './types.ts';
import { siteJob } from './site.ts';

const env = process.env;
const MODE = env.COLLECT_MODE === 'write' ? 'write' : 'dry';
const EVENT = env.GITHUB_EVENT_NAME ?? 'local';

export interface JobParams { sources?: string[]; segments?: Segment[]; maxPages?: number }

function envSegments(): Segment[] | undefined {
  const s = (env.COLLECT_SEGMENTS ?? '').split(',').filter((x): x is Segment => x === 'repairer' || x === 'fleet');
  return s.length ? s : undefined;
}

export function check<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export async function log(sb: SupabaseClient | null, jobId: string | null, level: 'info' | 'avertissement' | 'erreur', message: string) {
  console.log(`[${level}] ${message}`);
  if (sb && jobId) await sb.from('job_logs').insert({ job_id: jobId, level, message: message.slice(0, 500) });
}

async function pickJob(sb: SupabaseClient): Promise<{ id: string; params: JobParams } | null> {
  const pending = check<{ id: string; params: JobParams }[]>(await sb.from('collection_jobs')
    .select('id,params').eq('kind', 'collecte').eq('state', 'en_attente').order('created_at').limit(1));
  if (pending[0]) return pending[0];
  if (EVENT !== 'workflow_dispatch' && EVENT !== 'push') return null;
  const created = check<{ id: string; params: JobParams }[]>(await sb.from('collection_jobs').insert({
    kind: 'collecte', label: EVENT === 'push' ? 'Lancée à la mise en production' : 'Lancée depuis GitHub', state: 'en_attente',
    params: { sources: (env.COLLECT_SOURCES || 'sirene,osm').split(','), segments: envSegments() ?? ['repairer', 'fleet'] },
  }).select('id,params'));
  return created[0] ?? null;
}

async function existingKeys(sb: SupabaseClient) {
  const sirets = new Set<string>(); const osm = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const rows = check<{ siret: string | null; osm_ref: string | null }[]>(
      await sb.from('establishments').select('siret,osm_ref').range(from, from + 999));
    for (const r of rows) { if (r.siret) sirets.add(r.siret); if (r.osm_ref) osm.add(r.osm_ref); }
    if (rows.length < 1000) break;
  }
  return { sirets, osm };
}

export async function bumpUsage(sb: SupabaseClient, stats: Stats) {
  const day = new Date().toISOString().slice(0, 10);
  for (const [source, n] of Object.entries(stats.apiCalls)) {
    const cur = check<{ calls: number }[]>(await sb.from('api_usage').select('calls').eq('source', source).eq('day', day));
    check(await sb.from('api_usage').upsert({ source, day, calls: (cur[0]?.calls ?? 0) + n }));
  }
}

export async function collect(params: JobParams, stats: Stats): Promise<CollectedRecord[]> {
  const sources = params.sources ?? ['sirene', 'osm'];
  const segments = params.segments ?? ['repairer', 'fleet'];
  const maxPages = Number(env.COLLECT_MAX_PAGES) || params.maxPages || undefined;
  const queries = SIRENE_QUERIES.filter((q) => segments.includes(q.segment));
  const sirene = sources.includes('sirene') ? await collectSirene(queries, stats, maxPages) : new Map();
  let osmOnly: CollectedRecord[] = [];
  if (sources.includes('osm') && segments.includes('repairer')) {
    try {
      const elements = await fetchOverpass(stats);
      const m = mergeOsm(sirene, elements, new Date().toISOString());
      osmOnly = m.osmOnly;
      stats.notes.push(`OSM : ${elements.length} objets ; rapprochés par SIRET ${m.bySiret}, par proximité+nom ${m.byProximity}, par position seule ${m.byPosition} ; OSM seul ${m.osmOnly.length}`);
    } catch (e) {
      stats.notes.push(`OSM non collecté : ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return [...sirene.values(), ...osmOnly];
}

function report(summary: Summary, stats: Stats) {
  const lines = [
    `Mode ${MODE} · ${summary.total} fiches (réparateurs ${summary.bySegment.repairer ?? 0}, professionnels ${summary.bySegment.fleet ?? 0})`,
    `Hors cible probable ${summary.excluded} · opposition ${summary.opposition} · réseaux ${summary.network}`,
    `Réparateurs avec téléphone ${summary.pct.phone} · e-mail ${summary.pct.email} · site ${summary.pct.website} · OSM ${summary.pct.osm}`,
    `Appels API : ${Object.entries(stats.apiCalls).map(([k, v]) => `${k} ${v}`).join(', ')}`,
    `Totaux API : ${Object.entries(stats.queryTotals).map(([k, v]) => `${k}=${v}`).join(', ')}`,
    `Catégories : ${Object.entries(summary.categories).map(([k, v]) => `${k} ${v}`).join(', ')}`,
    ...stats.notes,
  ];
  // Annotations GitHub : compteurs agrégés uniquement, jamais de donnée nominative.
  for (const l of lines) console.log(`::notice title=Collecte::${l.replace(/\r?\n/g, ' ')}`);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `## Collecte\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`);
}

async function main() {
  const stats: Stats = { apiCalls: {}, queryTotals: {}, notes: [] };
  const started = Date.now();
  let sb: SupabaseClient | null = null;
  if (MODE === 'write') {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Secrets SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY absents');
    sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    // Juste après une fusion, la migration peut être en cours de déploiement : attendre jusqu'à 5 min.
    for (let i = 0; ; i++) {
      const r = await sb.from('collection_jobs').select('id').limit(1);
      if (!r.error) break;
      if (i >= 10) throw new Error(`Tables de collecte indisponibles : ${r.error.message}`);
      console.log(`Tables de collecte pas encore prêtes (${r.error.message}), nouvel essai dans 30 s`);
      await new Promise((res) => setTimeout(res, 30000));
    }
    check(await sb.rpc('purge_collection'));   // aussi : activité régulière (évite la pause du projet Free)
  }
  const job = sb ? await pickJob(sb)
    : { id: null as string | null, params: { sources: env.COLLECT_SOURCES ? env.COLLECT_SOURCES.split(',') : undefined, segments: envSegments() } as JobParams };
  if (!job) { console.log('Aucune tâche de collecte en attente.'); return; }
  if (sb && job.id) check(await sb.from('collection_jobs').update({ state: 'en_cours', started_at: new Date().toISOString(), error: null }).eq('id', job.id));

  try {
    if (job.params.sources?.includes('site')) {
      await siteJob(sb, job, stats, started, MODE);
      return;
    }
    const records = await collect(job.params, stats);
    const sampled = markSample(records);
    stats.notes.push(`Échantillon à vérifier : ${sampled} fiches (filtre « Échantillon à vérifier » de l'écran Collecte)`);
    const summary = summarize(records);
    if (sb && job.id) {
      const keys = await existingKeys(sb);
      const rows = records.map((r) => {
        const siret = r.establishment.fields.siret?.v;
        const known = (siret && keys.sirets.has(siret)) || (r.establishment.osm_ref && keys.osm.has(r.establishment.osm_ref));
        return {
          job_id: job.id, match_key: r.matchKey, segment: r.segment, display_name: r.displayName.slice(0, 200), city: r.city,
          sources: r.sources, action: known ? 'mise_a_jour' : 'nouveau', excluded_reason: r.excludedReason,
          payload: { company: r.company, establishment: r.establishment, categories: r.categories, queries: r.queries, osm_match: r.osmMatch ?? null, verify: r.verify ?? null },
        };
      });
      for (let i = 0; i < rows.length; i += 200) {
        check(await sb.from('collection_results').upsert(rows.slice(i, i + 200), { onConflict: 'job_id,match_key' }));
      }
      summary.updates = rows.filter((r) => r.action === 'mise_a_jour').length;
      await bumpUsage(sb, stats);
      for (const n of stats.notes) await log(sb, job.id, n.startsWith('OSM non') ? 'avertissement' : 'info', n);
      check(await sb.from('collection_jobs').update({
        state: 'terminee', finished_at: new Date().toISOString(),
        counters: { ...summary, apiCalls: stats.apiCalls, queryTotals: stats.queryTotals, seconds: Math.round((Date.now() - started) / 1000) },
      }).eq('id', job.id));
    }
    report(summary, stats);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await log(sb, job.id, 'erreur', msg);
    if (sb && job.id) await sb.from('collection_jobs').update({ state: 'erreur', error: msg.slice(0, 500), finished_at: new Date().toISOString() }).eq('id', job.id);
    console.log(`::error title=Collecte::${msg.replace(/\r?\n/g, ' ')}`);
    process.exitCode = 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.log(`::error title=Collecte::${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
