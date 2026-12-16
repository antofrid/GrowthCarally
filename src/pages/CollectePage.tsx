import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { OppositionBadge } from '../components/Badges';
import { useStore } from '../data/context';
import type { CollectionJob, CollectionResult, ResultFilters, Segment } from '../data/types';
import { buildImportRows, guessMapping, IMPORT_FIELDS, parseCsv, type ImportField } from '../lib/csvImport';
import { normalize } from '../lib/filters';
import { LEVEL_LABELS, SOURCE_LABELS } from '../lib/provenance';
import { useAsync } from '../lib/useAsync';
import { SEGMENT_LABELS } from './ProspectsPage';

const STATE_LABELS: Record<CollectionJob['state'], string> = {
  en_attente: 'En attente', en_cours: 'En cours', annulee: 'Annulée', terminee: 'Terminée', erreur: 'Erreur',
};
const STATUS_LABELS: Record<CollectionResult['status'], string> = { a_valider: 'À valider', importe: 'Importée', ignore: 'Ignorée', erreur: 'Erreur' };
const MATCH_LABELS: Record<string, string> = { siret: 'SIRET', 'nom+proximite': 'nom + proximité', position: 'position seule (à vérifier)' };
const FIELD_LABELS: Record<string, string> = {
  legal_name: 'Raison sociale', display_name: 'Nom commercial', phone: 'Téléphone', email: 'E-mail', website: 'Site', address: 'Adresse',
  postal_code: 'Code postal', city: 'Ville', trade_name: 'Nom commercial', naf: 'NAF', siren: 'SIREN', headcount_range: 'Effectif',
};
const SITE_LABELS: Record<string, string> = { connu: 'déjà connu, lu', siren: 'trouvé (SIREN cité sur le site)', 'nom+cp': 'trouvé par nom + code postal (à vérifier)' };
const PAGE_ROWS = 300;
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

export function CollectePage() {
  const store = useStore();
  const jobs = useAsync(() => store.listJobs(), [store]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sources, setSources] = useState({ sirene: true, osm: true });
  const [segments, setSegments] = useState({ repairer: true, fleet: true });
  const [webSegments, setWebSegments] = useState({ repairer: true, fleet: false });
  const current = jobId ?? jobs.data?.find((j) => j.state === 'terminee')?.id ?? null;

  async function run(f: () => Promise<string | void>) {
    setErr(null); setMsg(null);
    try { const m = await f(); if (m) setMsg(m); } catch (e) { setErr((e as Error).message); }
  }

  async function request() {
    await run(async () => {
      const src = Object.entries(sources).filter(([, v]) => v).map(([k]) => k);
      const seg = (Object.entries(segments).filter(([, v]) => v).map(([k]) => k)) as Segment[];
      if (!src.length || !seg.length) throw new Error('Choisissez au moins une source et un type de prospects.');
      await store.requestCollection({ sources: src, segments: seg });
      await jobs.reload();
      return 'Collecte demandée : elle sera exécutée au prochain passage planifié (7 h ou 13 h), puis l’aperçu apparaîtra ici.';
    });
  }

  async function requestWeb() {
    await run(async () => {
      const seg = (Object.entries(webSegments).filter(([, v]) => v).map(([k]) => k)) as Segment[];
      if (!seg.length) throw new Error('Choisissez au moins un type de prospects.');
      await store.requestCollection({ sources: ['site'], segments: seg });
      await jobs.reload();
      return 'Enrichissement demandé : il sera exécuté au prochain passage planifié (7 h ou 13 h, environ 30 min), puis l’aperçu apparaîtra ici.';
    });
  }

  return (
    <section>
      <header className="page-head">
        <h1>Collecte</h1>
        <div className="spacer" />
        <button onClick={() => void jobs.reload()}>Actualiser</button>
      </header>
      {msg && <p className="notice">{msg}</p>}
      {err && <p className="error">{err}</p>}

      <div className="grid">
        <div className="card stack">
          <h2>Nouvelle collecte · Yvelines (78) et Hauts-de-Seine (92)</h2>
          <p className="muted small">
            Exécutée dans GitHub Actions au prochain passage (7 h et 13 h), en quelques minutes. Les résultats arrivent dans un aperçu :
            rien n’entre dans les prospects sans votre validation.
          </p>
          <div className="row">
            <label className="check"><input type="checkbox" checked={sources.sirene} onChange={(e) => setSources({ ...sources, sirene: e.target.checked })} /> SIRENE (entreprises)</label>
            <label className="check"><input type="checkbox" checked={sources.osm} onChange={(e) => setSources({ ...sources, osm: e.target.checked })} /> OpenStreetMap (coordonnées)</label>
          </div>
          <div className="row">
            <label className="check"><input type="checkbox" checked={segments.repairer} onChange={(e) => setSegments({ ...segments, repairer: e.target.checked })} /> Réparateurs</label>
            <label className="check"><input type="checkbox" checked={segments.fleet} onChange={(e) => setSegments({ ...segments, fleet: e.target.checked })} /> Professionnels</label>
          </div>
          <div className="actions"><button className="primary" onClick={() => void request()}>Demander une collecte</button></div>
        </div>
        <div className="card stack">
          <h2>Compléter les coordonnées (sites web)</h2>
          <p className="muted small">
            Pour les prospects déjà importés à qui il manque un téléphone, un e-mail ou un site : lecture de leur site s’il est connu,
            sinon recherche d’un site à leur nom, retenu seulement s’il cite leur SIREN (ou leur nom et code postal, « à vérifier »).
            Au plus 3 pages par site, robots.txt respecté. Seuls les champs vides sont complétés, après votre validation.
          </p>
          <div className="row">
            <label className="check"><input type="checkbox" checked={webSegments.repairer} onChange={(e) => setWebSegments({ ...webSegments, repairer: e.target.checked })} /> Réparateurs</label>
            <label className="check"><input type="checkbox" checked={webSegments.fleet} onChange={(e) => setWebSegments({ ...webSegments, fleet: e.target.checked })} /> Professionnels</label>
          </div>
          <div className="actions"><button className="primary" onClick={() => void requestWeb()}>Demander l’enrichissement</button></div>
        </div>
        <CsvImportCard onCreated={async (id, m) => { await jobs.reload(); setJobId(id); setMsg(m); }} />
        <ProposalsCard />
      </div>

      <h2>Collectes et imports</h2>
      {jobs.error && <p className="error">{jobs.error}</p>}
      <div className="table-wrap stack-sm">
        <table>
          <thead><tr><th>Date</th><th>Type</th><th>État</th><th>Fiches</th><th className="hide-sm">Détail</th><th /></tr></thead>
          <tbody>
            {jobs.data?.map((j) => {
              const c = j.counters as { total?: number; excluded?: number; opposition?: number; pct?: { phone?: string; email?: string }; site?: { cibles?: number } };
              const isWeb = (j.params.sources ?? []).includes('site');
              return (
                <tr key={j.id} className={j.id === current ? 'selected' : ''}>
                  <td data-label="Date">{fmt(j.finished_at ?? j.created_at)}</td>
                  <td>{j.kind === 'import_csv' ? `Import CSV${j.label ? ` · ${j.label}` : ''}` : isWeb ? 'Enrichissement sites web' : `Collecte ${(j.params.sources ?? []).map((s) => SOURCE_LABELS[s as 'sirene'] ?? s).join(' + ')}`}</td>
                  <td><span className="pill">{STATE_LABELS[j.state]}</span>{j.error && <div className="error small">{j.error}</div>}</td>
                  <td data-label="Fiches">{c.total ?? '—'}</td>
                  <td className="small hide-sm">
                    {isWeb && c.site && `${c.site.cibles ?? 0} ciblés · téléphone ${c.pct?.phone ?? '–'} · e-mail ${c.pct?.email ?? '–'}`}
                    {c.excluded !== undefined && `${c.excluded} hors cible · ${c.opposition ?? 0} opposition · téléphone ${c.pct?.phone ?? '–'}`}
                  </td>
                  <td>
                    {j.state === 'terminee' && <button onClick={() => setJobId(j.id)}>Voir l’aperçu</button>}
                    {j.state === 'en_attente' && <button onClick={() => void run(async () => { await store.cancelJob(j.id); await jobs.reload(); })}>Annuler</button>}
                  </td>
                </tr>
              );
            })}
            {!jobs.data?.length && <tr><td colSpan={6} className="muted">Aucune collecte pour l’instant.</td></tr>}
          </tbody>
        </table>
      </div>

      {current && <ResultsView key={current} jobId={current} />}

      <p className="muted small attribution">
        Sources : API Recherche d’entreprises (INSEE/DINUM, Licence Ouverte 2.0) · © contributeurs OpenStreetMap (ODbL) · sites web des entreprises (coordonnées publiées par elles-mêmes).
      </p>
    </section>
  );
}

function ResultsView({ jobId }: { jobId: string }) {
  const store = useStore();
  const [filters, setFilters] = useState<ResultFilters>({ status: 'a_valider', hideExcluded: false });
  const [search, setSearch] = useState('');
  const [sampleOnly, setSampleOnly] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(PAGE_ROWS);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const results = useAsync(() => store.listResults(jobId, filters), [store, jobId, JSON.stringify(filters)]);
  const shown = useMemo(() => {
    const q = normalize(search);
    return (results.data ?? []).filter((r) => (!sampleOnly || r.payload.verify)
      && (!q || normalize(`${r.display_name} ${r.city ?? ''} ${r.match_key}`).includes(q)));
  }, [results.data, search, sampleOnly]);

  // Après un rechargement, ne garder sélectionnées que les fiches encore importables.
  useEffect(() => {
    const ok = new Set((results.data ?? []).filter((r) => r.status === 'a_valider' || r.status === 'erreur').map((r) => r.id));
    setSelected((s) => { const n = new Set([...s].filter((id) => ok.has(id))); return n.size === s.size ? s : n; });
  }, [results.data]);

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const selectAll = () => setSelected(new Set(shown.filter((r) => !r.excluded_reason && (r.status === 'a_valider' || r.status === 'erreur')).map((r) => r.id)));

  async function act(kind: 'import' | 'ignore') {
    const ids = [...selected];
    if (!ids.length) return;
    setBusy(true); setErr(null); setMsg(null);
    try {
      if (kind === 'import') {
        const r = await store.importResults(ids, (d, t) => setProgress(`Import en cours : ${d} / ${t} — gardez l’écran allumé`));
        setMsg(`${r.importes} fiche(s) importée(s) dont ${r.nouvelles} nouvelle(s) ; ${r.propositions} proposition(s) sur des champs verrouillés ; ${r.erreurs} erreur(s).`);
      } else {
        await store.ignoreResults(ids);
        setMsg(`${ids.length} fiche(s) ignorée(s).`);
      }
      setSelected(new Set());
      await results.reload();
    } catch (e) {
      setErr((e as Error).message);
      // Les lots déjà importés ne sont plus « à valider » : on les retire de la sélection.
      await results.reload();
    } finally { setBusy(false); setProgress(null); }
  }

  return (
    <div className="results">
      <h2>Aperçu avant import</h2>
      <div className="filters">
        <input type="search" placeholder="Rechercher (nom, ville, SIRET)…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Rechercher dans l’aperçu" />
        <select value={filters.status ?? ''} onChange={(e) => setFilters({ ...filters, status: (e.target.value || undefined) as ResultFilters['status'] })} aria-label="Statut de l’aperçu">
          <option value="">Tous les statuts</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={filters.segment ?? ''} onChange={(e) => setFilters({ ...filters, segment: (e.target.value || undefined) as Segment })} aria-label="Type">
          <option value="">Réparateurs et professionnels</option>
          <option value="repairer">{SEGMENT_LABELS.repairer}</option>
          <option value="fleet">{SEGMENT_LABELS.fleet}</option>
        </select>
        <label className="check"><input type="checkbox" checked={sampleOnly} onChange={(e) => setSampleOnly(e.target.checked)} /> Échantillon à vérifier</label>
        <label className="check"><input type="checkbox" checked={!!filters.hideExcluded} onChange={(e) => setFilters({ ...filters, hideExcluded: e.target.checked })} /> Masquer les hors cible</label>
      </div>
      <div className="page-head">
        <span className="muted">{results.loading ? 'Chargement…' : `${shown.length} fiche(s) · ${selected.size} sélectionnée(s)`}</span>
        <div className="spacer" />
        <button onClick={selectAll} disabled={busy}>Tout sélectionner (hors cible exclus)</button>
        <button onClick={() => setSelected(new Set())} disabled={busy || !selected.size}>Désélectionner</button>
        <button onClick={() => void act('ignore')} disabled={busy || !selected.size}>Ignorer</button>
        <button className="primary" onClick={() => void act('import')} disabled={busy || !selected.size}>{busy ? 'Traitement…' : 'Importer la sélection'}</button>
      </div>
      {progress && <p className="notice">{progress}</p>}
      {msg && <p className="notice">{msg}</p>}
      {(err || results.error) && <p className="error">{err ?? results.error}</p>}
      <div className="table-wrap stack-sm">
        <table>
          <thead><tr><th /><th>Fiche</th><th>Ville</th><th className="hide-sm">Catégorie (déduite)</th><th className="hide-sm">Sources</th><th>Contacts</th><th>État</th></tr></thead>
          <tbody>
            {shown.slice(0, limit).map((r) => {
              const cf = r.payload.company.fields; const ef = r.payload.establishment.fields;
              const canSelect = r.status === 'a_valider' || r.status === 'erreur';
              return (
                <tr key={r.id} className={r.excluded_reason ? 'archived' : ''}>
                  <td><input type="checkbox" aria-label={`Sélectionner ${r.display_name}`} checked={selected.has(r.id)} disabled={!canSelect} onChange={() => toggle(r.id)} /></td>
                  <td>
                    {r.display_name}
                    {cf.opposition_prospection?.v === 'true' && <> <OppositionBadge /></>}
                    {cf.is_network?.v === 'true' && <span className="badge">réseau</span>}
                    {r.excluded_reason && <span className="badge warn" title={r.excluded_reason}>hors cible ?</span>}
                    {r.payload.verify && <span className="badge verify" title="Échantillon à vérifier">à vérifier : {r.payload.verify}</span>}
                    <div className="muted small">
                      {cf.siren?.v ? `SIREN ${cf.siren.v}` : ef.siret?.v ? `SIRET ${ef.siret.v}` : 'SIREN inconnu'}{cf.naf?.v ? ` · NAF ${cf.naf.v}` : ''}
                      {r.excluded_reason ? ` · ${r.excluded_reason}` : ''}
                    </div>
                  </td>
                  <td data-label="Ville">{r.city ?? '—'}{ef.postal_code?.v ? ` (${ef.postal_code.v})` : ''}</td>
                  <td className="small hide-sm">{(r.payload.categories ?? []).map((c) => c.label).join(', ') || '—'}</td>
                  <td className="small hide-sm">
                    {r.sources.map((s) => SOURCE_LABELS[s] ?? s).join(' + ')}
                    {r.payload.osm_match && <div className="muted">rapprochement : {MATCH_LABELS[r.payload.osm_match]}</div>}
                    {r.payload.site?.methode && <div className="muted">site {SITE_LABELS[r.payload.site.methode]}</div>}
                  </td>
                  <td className="small" data-label="Contacts">
                    {[ef.phone?.v && `☎ ${ef.phone.v}`, ef.email?.v && `@ ${ef.email.v}`].filter(Boolean).join(' · ')}
                    {(ef.website?.v || r.payload.site?.url) && <> {ef.phone?.v || ef.email?.v ? ' · ' : ''}<a href={r.payload.site?.url ?? ef.website?.v ?? undefined} target="_blank" rel="noopener noreferrer">{ef.website?.v ? 'site (nouveau)' : 'site'} ↗</a></>}
                    {!ef.phone?.v && !ef.email?.v && !ef.website?.v && !r.payload.site?.url && '—'}
                  </td>
                  <td className="small">
                    <span className="pill">{STATUS_LABELS[r.status]}</span> {r.status === 'a_valider' && (r.action === 'nouveau' ? 'nouvelle' : 'mise à jour')}
                    {r.company_id && <> · <Link to={`/prospects/${r.company_id}`}>fiche</Link></>}
                    {r.message && <div className={r.status === 'erreur' ? 'error' : 'muted'}>{r.message}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {shown.length > limit && <button onClick={() => setLimit(limit + PAGE_ROWS)}>Afficher {Math.min(PAGE_ROWS, shown.length - limit)} de plus</button>}
    </div>
  );
}

function CsvImportCard({ onCreated }: { onCreated(jobId: string, message: string): Promise<void> }) {
  const store = useStore();
  const [file, setFile] = useState<{ name: string; data: string[][] } | null>(null);
  const [mapping, setMapping] = useState<(ImportField | '')[]>([]);
  const [segment, setSegment] = useState<Segment>('repairer');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    setErr(null);
    const f = e.target.files?.[0];
    if (!f) return;
    if (!/\.(csv|txt|tsv)$/i.test(f.name)) { setErr('Format attendu : CSV (dans Excel : Fichier › Enregistrer sous › CSV).'); return; }
    if (f.size > 5_000_000) { setErr('Fichier trop volumineux (5 Mo maximum).'); return; }
    const data = parseCsv(await f.text());
    if (data.length < 2) { setErr('Le fichier doit contenir un en-tête et au moins une ligne.'); return; }
    setFile({ name: f.name, data });
    setMapping(guessMapping(data[0]));
  }

  const built = useMemo(() => (file ? buildImportRows(file.data.slice(1), mapping, segment, file.name) : null), [file, mapping, segment]);

  async function create() {
    if (!file || !built) return;
    if (!mapping.includes('legal_name')) { setErr('Associez une colonne au champ « Raison sociale / nom ».'); return; }
    setBusy(true); setErr(null);
    try {
      const id = await store.createImportJob(file.name.slice(0, 80), built.rows);
      await onCreated(id, `${built.rows.length} fiche(s) prêtes dans l’aperçu. Vérifiez puis importez.`);
      setFile(null);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="card stack">
      <h2>Importer un fichier CSV</h2>
      <p className="muted small">Colonnes reconnues : nom, SIREN/SIRET, adresse, code postal, ville, téléphone, e-mail, site. Les valeurs sont marquées « Import · déclaré ».</p>
      <input type="file" accept=".csv,.txt,.tsv,text/csv" onChange={(e) => void onFile(e)} aria-label="Fichier CSV" />
      {file && (
        <>
          <label>Type de prospects
            <select value={segment} onChange={(e) => setSegment(e.target.value as Segment)}>
              <option value="repairer">{SEGMENT_LABELS.repairer}</option><option value="fleet">{SEGMENT_LABELS.fleet}</option>
            </select>
          </label>
          <div className="mapping">
            {file.data[0].map((h, i) => (
              <label key={i} className="small">{h || `Colonne ${i + 1}`}
                <select value={mapping[i] ?? ''} onChange={(e) => setMapping(mapping.map((m, j) => (j === i ? (e.target.value as ImportField | '') : m)))}>
                  <option value="">— ignorer —</option>
                  {Object.entries(IMPORT_FIELDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
            ))}
          </div>
          {built && <p className="small">{built.rows.length} fiche(s) valides sur {file.data.length - 1} ligne(s).</p>}
          {built?.warnings.length ? <details className="small"><summary>{built.warnings.length} avertissement(s)</summary><ul>{built.warnings.slice(0, 50).map((w, i) => <li key={i}>{w}</li>)}</ul></details> : null}
          <div className="actions"><button onClick={() => setFile(null)}>Annuler</button><button className="primary" disabled={busy || !built?.rows.length} onClick={() => void create()}>Créer l’aperçu</button></div>
        </>
      )}
      {err && <p className="error">{err}</p>}
    </div>
  );
}

function ProposalsCard() {
  const store = useStore();
  const props = useAsync(() => store.listProposals(), [store]);
  const [err, setErr] = useState<string | null>(null);
  async function decide(id: string, accept: boolean) {
    setErr(null);
    try { await store.decideProposal(id, accept); await props.reload(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <div className="card stack">
      <h2>Propositions sur champs corrigés</h2>
      <p className="muted small">Une collecte ne remplace jamais une correction manuelle : la nouvelle valeur attend votre décision.</p>
      {props.data?.length === 0 && <p className="muted">Aucune proposition en attente.</p>}
      <ul className="ref-list">
        {props.data?.slice(0, 50).map((p) => (
          <li key={p.id}>
            <span>
              {p.company_id ? <Link to={`/prospects/${p.company_id}`}>{p.company_name ?? 'Fiche'}</Link> : 'Fiche'} · {FIELD_LABELS[p.field] ?? p.field} :
              {' '}<s>{p.current_value ?? '∅'}</s> → <strong>{p.value ?? '∅'}</strong>
              <small className="muted"> ({SOURCE_LABELS[p.source]} · {LEVEL_LABELS[p.level]})</small>
            </span>
            <button onClick={() => void decide(p.id, true)}>Accepter</button>
            <button onClick={() => void decide(p.id, false)}>Refuser</button>
          </li>
        ))}
      </ul>
      {(err || props.error) && <p className="error">{err ?? props.error}</p>}
    </div>
  );
}
