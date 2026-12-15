// Tâche « Enrichissement sites web » : lit les établissements du CRM auxquels il manque une coordonnée,
// cherche/lit leur site (web.ts) et écrit les champs trouvés dans l'aperçu (collection_results, action « mise_a_jour »).
// L'import reste une action humaine : il passe par import_collection_results (verrou manuel respecté).
// Essai à blanc (sans secrets) : les cibles viennent d'une collecte SIRENE + OSM en mémoire.
import { appendFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { bumpUsage, check, collect, log, type JobParams } from './run.ts';
import type { CollectedRecord, FieldValue, Segment, Stats } from './types.ts';
import { enrichSites, FREE_MAIL, type WebResult, type WebTarget } from './web.ts';

const env = process.env;
const ALLOWED_SRC = new Set(['sirene', 'osm', 'site', 'import', 'carally']);

const val = (f: FieldValue | undefined) => f?.v ?? null;

export function targetsFromRecords(records: CollectedRecord[]): WebTarget[] {
  const out: WebTarget[] = [];
  for (const r of records) {
    if (r.excludedReason) continue;
    const e = r.establishment.fields; const c = r.company.fields;
    const siret = val(e.siret);
    const osmRef = r.establishment.osm_ref ?? null;
    if (!siret && !osmRef) continue;
    out.push({
      key: siret ? `siret:${siret}` : `osm:${osmRef}`, siret, osmRef, siren: val(c.siren), segment: r.segment,
      names: [val(e.sign_name), val(e.trade_name), val(c.display_name), val(c.legal_name), r.displayName].filter((x): x is string => !!x)
        .filter((x, i, a) => a.indexOf(x) === i),
      postalCode: val(e.postal_code), city: val(e.city), phone: val(e.phone), email: val(e.email), website: val(e.website),
    });
  }
  return out;
}

interface EstRow {
  id: string; siret: string | null; osm_ref: string | null; trade_name: string | null; sign_name: string | null;
  postal_code: string | null; city: string | null; phone: string | null; email: string | null; website: string | null;
  admin_state: string | null;
  companies: { siren: string | null; legal_name: string | null; display_name: string | null; segment: Segment; archived_at: string | null };
}

async function loadTargets(sb: SupabaseClient, segments: Segment[]) {
  const rows: EstRow[] = [];
  for (let from = 0; ; from += 1000) {
    const part = check<EstRow[]>((await sb.from('establishments')
      .select('id,siret,osm_ref,trade_name,sign_name,postal_code,city,phone,email,website,admin_state,companies!inner(siren,legal_name,display_name,segment,archived_at)')
      .order('id').range(from, from + 999)) as unknown as { data: EstRow[] | null; error: { message: string } | null });
    rows.push(...part);
    if (part.length < 1000) break;
  }
  const keep = rows.filter((r) => (r.siret || r.osm_ref) && r.admin_state !== 'F' && !r.companies.archived_at
    && segments.includes(r.companies.segment) && (!r.phone || !r.email || !r.website));
  // Provenance actuelle du SIRET, recopiée telle quelle dans l'aperçu (sert seulement à retrouver l'établissement).
  const prov = new Map<string, FieldValue>();
  const ids = keep.filter((r) => r.siret).map((r) => r.id);
  for (let i = 0; i < ids.length; i += 200) {
    const p = check<{ entity_id: string; value: string; source: string; source_url: string | null; level: FieldValue['lvl']; collected_at: string; manual_lock: boolean }[]>(
      await sb.from('field_provenance').select('entity_id,value,source,source_url,level,collected_at,manual_lock')
        .eq('entity_type', 'establishment').eq('field', 'siret').in('entity_id', ids.slice(i, i + 200)));
    for (const x of p) {
      const src = ALLOWED_SRC.has(x.source) ? x.source : x.manual_lock ? 'sirene' : null;   // verrouillé : rien n'est réécrit
      if (src) prov.set(x.entity_id, { v: x.value, src: src as FieldValue['src'], lvl: x.level, url: x.source_url ?? undefined, at: x.collected_at });
    }
  }
  const targets: WebTarget[] = keep.map((r) => ({
    key: r.siret ? `siret:${r.siret}` : `osm:${r.osm_ref}`, siret: r.siret, osmRef: r.osm_ref, siren: r.companies.siren,
    segment: r.companies.segment,
    names: [r.sign_name, r.trade_name, r.companies.display_name, r.companies.legal_name].filter((x): x is string => !!x).filter((x, i, a) => a.indexOf(x) === i),
    postalCode: r.postal_code, city: r.city, phone: r.phone, email: r.email, website: r.website,
  }));
  const siretField = new Map(keep.map((r) => [r.siret ? `siret:${r.siret}` : `osm:${r.osm_ref}`,
    r.siret ? prov.get(r.id) ?? { v: r.siret, src: 'sirene' as const, lvl: 'verifie' as const } : undefined]));
  return { targets, siretField };
}

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)} %` : '–');

export function siteSummary(targets: WebTarget[], results: WebResult[], stats: Stats, skipped: number) {
  const rep = targets.filter((t) => t.segment === 'repairer');
  const res = new Map(results.map((r) => [r.target.key, r]));
  const after = (t: WebTarget, f: 'phone' | 'email' | 'website') => !!t[f] || !!res.get(t.key)?.fields[f];
  const withNew = results.filter((r) => Object.keys(r.fields).length);
  const by = (m: string) => results.filter((r) => r.method === m).length;
  return {
    total: withNew.length,
    site: {
      cibles: targets.length,
      lus_connus: by('connu'), trouves_siren: by('siren'), trouves_nom_cp: by('nom+cp'),
      nouveaux: {
        telephone: withNew.filter((r) => r.fields.phone).length,
        email: withNew.filter((r) => r.fields.email).length,
        email_perso: withNew.filter((r) => r.fields.email?.v && FREE_MAIL.test(r.fields.email.v)).length,
        site: withNew.filter((r) => r.fields.website).length,
      },
      pages: stats.apiCalls.site ?? 0, dns: stats.apiCalls.dns ?? 0,
      robots_refus: stats.counts?.robots_refus ?? 0, domaines_rejetes: stats.counts?.domaine_rejete ?? 0, non_traites: skipped,
    },
    // Couverture des réparateurs ciblés (fiches à qui il manquait au moins une coordonnée), avant → après import.
    pct: {
      phone: `${pct(rep.filter((t) => t.phone).length, rep.length)} → ${pct(rep.filter((t) => after(t, 'phone')).length, rep.length)}`,
      email: `${pct(rep.filter((t) => t.email).length, rep.length)} → ${pct(rep.filter((t) => after(t, 'email')).length, rep.length)}`,
      website: `${pct(rep.filter((t) => t.website).length, rep.length)} → ${pct(rep.filter((t) => after(t, 'website')).length, rep.length)}`,
    },
  };
}

export async function siteJob(sb: SupabaseClient | null, job: { id: string | null; params: JobParams }, stats: Stats, started: number, mode: string) {
  const segments = job.params.segments ?? ['repairer'];
  let targets: WebTarget[]; let siretField = new Map<string, FieldValue | undefined>();
  if (sb) ({ targets, siretField } = await loadTargets(sb, segments));
  else targets = targetsFromRecords(await collect({ sources: ['sirene', 'osm'], segments }, stats));
  const max = Number(env.COLLECT_SITE_MAX) || targets.length;
  targets = targets.slice(0, max);

  const budgetMs = (Number(env.COLLECT_SITE_MINUTES) || 40) * 60_000;
  const { results, skipped } = await enrichSites(targets, stats, { budgetMs });
  const summary = siteSummary(targets, results, stats, skipped);

  if (sb && job.id) {
    const rows = results.filter((r) => Object.keys(r.fields).length).map((r) => {
      const t = r.target;
      const sf = siretField.get(t.key);
      return {
        job_id: job.id, match_key: t.key, segment: t.segment, display_name: (t.names[0] ?? t.key).slice(0, 200), city: t.city,
        sources: ['site'], action: 'mise_a_jour', excluded_reason: null,
        payload: {
          company: { fields: {} },
          establishment: { ...(t.osmRef ? { osm_ref: t.osmRef } : {}), fields: { ...(sf ? { siret: sf } : {}), ...r.fields } },
          categories: [], queries: [], site: { url: r.site, methode: r.method, pages: r.pages },
          verify: r.method === 'nom+cp' ? 'Site trouvé par nom + code postal (SIREN absent du site) : à vérifier' : null,
        },
      };
    });
    for (let i = 0; i < rows.length; i += 200) {
      check(await sb.from('collection_results').upsert(rows.slice(i, i + 200), { onConflict: 'job_id,match_key' }));
    }
    await bumpUsage(sb, stats);
    check(await sb.from('collection_jobs').update({
      state: 'terminee', finished_at: new Date().toISOString(),
      counters: { ...summary, apiCalls: stats.apiCalls, seconds: Math.round((Date.now() - started) / 1000) },
    }).eq('id', job.id));
    await log(sb, job.id, 'info', `Enrichissement : ${rows.length} fiches complétées sur ${targets.length} ciblées`);
  }

  const s = summary.site;
  const lines = [
    `Mode ${mode} · enrichissement sites web · ${s.cibles} établissements ciblés (${segments.join(', ')}) · ${summary.total} complétés`,
    `Sites lus : connus ${s.lus_connus} · trouvés par SIREN ${s.trouves_siren} · par nom + code postal ${s.trouves_nom_cp} · domaines rejetés ${s.domaines_rejetes}`,
    `Nouveaux : téléphone ${s.nouveaux.telephone} · e-mail ${s.nouveaux.email} (dont messagerie perso ${s.nouveaux.email_perso}) · site ${s.nouveaux.site}`,
    `Réparateurs ciblés, avant → après : téléphone ${summary.pct.phone} · e-mail ${summary.pct.email} · site ${summary.pct.website}`,
    `Requêtes : pages ${s.pages} · DNS ${s.dns} · refus robots.txt ${s.robots_refus} · non traités (temps) ${s.non_traites} · ${Math.round((Date.now() - started) / 1000)} s`,
    ...stats.notes,
  ];
  for (const l of lines) console.log(`::notice title=Enrichissement::${l.replace(/\r?\n/g, ' ')}`);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `## Enrichissement sites web\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`);
}
