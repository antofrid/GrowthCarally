import { SKIP_LABELS, SKIP_REASONS } from '../lib/campaigns';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { OppositionBadge } from '../components/Badges';
import { useStore } from '../data/context';
import type { BulkPatch, ProspectFilters, ProspectRow, ProspectSort, SavedView, Segment, ViewState } from '../data/types';
import { downloadCsv, toCsv } from '../lib/csv';
import { rulesFor, scoreRow, scoreTier, type ScoreResult } from '../lib/scoring';
import { useAsync } from '../lib/useAsync';
/** Lien d'appel (tel:) à partir d'un numéro affiché. */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

export const SEGMENT_LABELS: Record<Segment, string> = { repairer: 'Réparateurs', fleet: 'Professionnels' };

const SORT_LABELS: Record<ProspectSort, string> = { score: 'Score (décroissant)', name: 'Nom', city: 'Ville', updated: 'Modifiés récemment' };
const EMPTY_VIEW: ViewState = { search: '', statusId: '', categoryId: '', city: '', opposition: 'all', contact: 'all', includeArchived: false, minScore: null, sort: 'score' };
type ScoredRow = ProspectRow & { s: ScoreResult };

export function sortRows(rows: ScoredRow[], sort: ProspectSort): ScoredRow[] {
  const name = (r: ScoredRow) => r.company.display_name || r.company.legal_name;
  const cmp: Record<ProspectSort, (a: ScoredRow, b: ScoredRow) => number> = {
    score: (a, b) => b.s.score - a.s.score || name(a).localeCompare(name(b), 'fr'),
    name: (a, b) => name(a).localeCompare(name(b), 'fr'),
    city: (a, b) => (a.establishment?.city ?? '~').localeCompare(b.establishment?.city ?? '~', 'fr') || name(a).localeCompare(name(b), 'fr'),
    updated: (a, b) => b.company.updated_at.localeCompare(a.company.updated_at),
  };
  return [...rows].sort(cmp[sort]);
}

export function ProspectsPage() {
  const store = useStore();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const segment = (params.get('segment') === 'fleet' ? 'fleet' : 'repairer') as Segment;
  const [v, setV] = useState<ViewState>(EMPTY_VIEW);
  const set = (patch: Partial<ViewState>) => setV((old) => ({ ...old, ...patch }));
  const [viewId, setViewId] = useState('');
  const [creating, setCreating] = useState(false);
  const [limit, setLimit] = useState(500);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const filters: ProspectFilters = {
    segment, search: v.search, statusId: v.statusId || undefined, categoryId: v.categoryId || undefined, city: v.city,
    opposition: v.opposition, contact: v.contact, includeArchived: v.includeArchived,
  };
  const refs = useAsync(async () => {
    const [statuses, categories, users, settings, campaigns] = await Promise.all([store.listStatuses(segment), store.listCategories(segment), store.listUsers(), store.getSettings(), store.listCampaigns().catch(() => [])]);
    return { statuses, categories, users, settings, campaigns: campaigns.filter((c) => c.segment === segment && c.status !== 'terminee') };
  }, [store, segment]);
  const views = useAsync(() => store.listViews(segment), [store, segment]);
  const rows = useAsync(() => store.listProspects(filters), [store, JSON.stringify(filters)]);

  const statusById = useMemo(() => new Map(refs.data?.statuses.map((s) => [s.id, s.label])), [refs.data]);
  const catById = useMemo(() => new Map(refs.data?.categories.map((c) => [c.id, c.label])), [refs.data]);
  const userById = useMemo(() => new Map(refs.data?.users.map((u) => [u.user_id, u.display_name])), [refs.data]);
  const rules = useMemo(() => (refs.data ? rulesFor(refs.data.settings.scoring_rules, segment, refs.data.categories) : []), [refs.data, segment]);

  const shown = useMemo(() => {
    if (!rows.data) return [];
    const today = new Date();
    const scored = rows.data.map((r) => ({ ...r, s: scoreRow(r, rules, today) }));
    const min = v.minScore;
    return sortRows(min === null || min === undefined ? scored : scored.filter((r) => r.s.score >= min), v.sort ?? 'score');
  }, [rows.data, rules, v.minScore, v.sort]);

  // La sélection ne garde que les fiches encore affichées par les filtres.
  useEffect(() => {
    setSelected((old) => {
      if (!old.size) return old;
      const ids = new Set(shown.map((r) => r.company.id));
      const next = new Set([...old].filter((id) => ids.has(id)));
      return next.size === old.size ? old : next;
    });
  }, [shown]);

  function switchSegment(s: Segment) {
    setParams({ segment: s }); setV(EMPTY_VIEW); setViewId(''); setSelected(new Set()); setMsg(null);
  }

  function applyView(id: string) {
    setViewId(id); setMsg(null);
    const view = views.data?.find((x) => x.id === id);
    setV(view ? { ...EMPTY_VIEW, ...view.filters } : EMPTY_VIEW);
  }

  async function saveView(existing: SavedView | undefined) {
    const name = existing ? existing.name : window.prompt('Nom de la vue (ex. « Garages à appeler »)')?.trim();
    if (!name) return;
    try {
      const id = await store.saveView({ id: existing?.id, name, segment, filters: v });
      await views.reload(); setViewId(id);
      setMsg({ ok: true, text: existing ? `Vue « ${name} » mise à jour.` : `Vue « ${name} » enregistrée.` });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  }

  async function deleteView(view: SavedView) {
    if (!window.confirm(`Supprimer la vue « ${view.name} » ? Les prospects ne sont pas modifiés.`)) return;
    try { await store.deleteView(view.id); await views.reload(); setViewId(''); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  }

  async function addToCampaign(campaignId: string) {
    const ids = [...selected];
    const name = refs.data?.campaigns.find((c) => c.id === campaignId)?.name ?? '';
    setBusy(`Ajout à « ${name} »…`); setMsg(null);
    try {
      const r = await store.addRecipients(campaignId, ids);
      const skipped = SKIP_REASONS.filter((k) => r.skipped[k]).map((k) => `${r.skipped[k]} ${SKIP_LABELS[k]}`).join(', ');
      setMsg({ ok: true, text: `${r.added} fiche(s) ajoutée(s) à « ${name} »${skipped ? ` ; écartées : ${skipped}` : ''}.` });
      setSelected(new Set());
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(null); }
  }

  async function bulk(patch: BulkPatch, label: string) {
    const ids = [...selected];
    if (!ids.length) return;
    if (!window.confirm(`${label} pour ${ids.length} prospect(s) ?`)) return;
    setMsg(null); setBusy(`${label}…`);
    try {
      const n = await store.bulkUpdate(ids, patch, (d, t) => setBusy(`${label} : ${d} / ${t}`));
      setSelected(new Set()); await rows.reload();
      setMsg({ ok: true, text: `${label} : ${n} prospect(s) modifié(s).` });
    } catch (e) {
      setMsg({ ok: false, text: `${(e as Error).message}. Une partie a pu être modifiée : rechargez la liste avant de relancer.` });
      await rows.reload();
    } finally { setBusy(null); }
  }

  function exportCsv() {
    const list = selected.size ? shown.filter((r) => selected.has(r.company.id)) : shown;
    if (!list.length) return;
    const csv = toCsv(
      ['Raison sociale', 'Nom commercial', 'SIREN', 'Score', 'Détail du score', 'Catégorie', 'Statut', 'Code postal', 'Ville', 'Téléphone', 'E-mail', 'Site', 'Opposition prospection'],
      list.map(({ company: c, establishment: e, categoryIds, s }) => [
        c.legal_name, c.display_name, c.siren, String(s.score), s.lines.map((l) => `${l.label} (${l.points > 0 ? '+' : ''}${l.points})`).join(' ; '),
        categoryIds.map((id) => catById.get(id)).join(', '), statusById.get(c.status_id ?? ''),
        e?.postal_code, e?.city, e?.phone, e?.email, e?.website, c.opposition_prospection ? 'oui' : 'non',
      ]),
    );
    downloadCsv(`prospects-${segment}-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }

  const currentView = views.data?.find((x) => x.id === viewId);
  const allSelected = shown.length > 0 && selected.size === shown.length;
  const toggle = (id: string) => setSelected((old) => { const n = new Set(old); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <section>
      <header className="page-head">
        <h1>Prospects</h1>
        <div className="toggle" role="tablist" aria-label="Type de prospects">
          {(['repairer', 'fleet'] as const).map((s) => (
            <button key={s} role="tab" aria-selected={segment === s} className={segment === s ? 'on' : ''} onClick={() => switchSegment(s)}>{SEGMENT_LABELS[s]}</button>
          ))}
        </div>
        <div className="spacer" />
        <button onClick={exportCsv} disabled={!shown.length}>{selected.size ? `Exporter la sélection (${selected.size})` : 'Exporter (CSV)'}</button>
        <button className="primary" onClick={() => setCreating(true)}>Nouveau prospect</button>
      </header>

      <div className="views-bar">
        <select value={viewId} onChange={(e) => applyView(e.target.value)} aria-label="Vue enregistrée">
          <option value="">Vue : aucune (tous les filtres à zéro)</option>
          {views.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        {currentView && <button onClick={() => void saveView(currentView)}>Mettre à jour la vue</button>}
        <button onClick={() => void saveView(undefined)}>{currentView ? 'Enregistrer sous…' : 'Enregistrer la vue'}</button>
        {currentView && <button className="link" onClick={() => void deleteView(currentView)}>Supprimer la vue</button>}
      </div>

      <div className="filters">
        <input type="search" placeholder="Rechercher (nom, SIREN, ville)…" value={v.search} onChange={(e) => set({ search: e.target.value })} aria-label="Rechercher" />
        <select value={v.statusId} onChange={(e) => set({ statusId: e.target.value })} aria-label="Statut">
          <option value="">Tous les statuts</option>
          {refs.data?.statuses.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <select value={v.categoryId} onChange={(e) => set({ categoryId: e.target.value })} aria-label="Catégorie">
          <option value="">Toutes les catégories</option>
          {refs.data?.categories.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <input placeholder="Ville ou code postal" value={v.city} onChange={(e) => set({ city: e.target.value })} aria-label="Ville ou code postal" />
        <select value={v.opposition} onChange={(e) => set({ opposition: e.target.value as ProspectFilters['opposition'] })} aria-label="Opposition">
          <option value="all">Opposition : tous</option>
          <option value="only">Avec opposition</option>
          <option value="hide">Sans opposition</option>
        </select>
        <select value={v.contact} onChange={(e) => set({ contact: e.target.value as ProspectFilters['contact'] })} aria-label="Coordonnées">
          <option value="all">Coordonnées : toutes</option>
          <option value="phone">Avec téléphone</option>
          <option value="email">Avec e-mail</option>
          <option value="none">Sans téléphone ni e-mail</option>
        </select>
        <input type="number" inputMode="numeric" className="narrow" placeholder="Score min." value={v.minScore ?? ''} aria-label="Score minimum"
          onChange={(e) => set({ minScore: e.target.value === '' ? null : Number(e.target.value) })} />
        <select value={v.sort} onChange={(e) => set({ sort: e.target.value as ProspectSort })} aria-label="Tri">
          {(Object.keys(SORT_LABELS) as ProspectSort[]).map((k) => <option key={k} value={k}>Tri : {SORT_LABELS[k]}</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={v.includeArchived} onChange={(e) => set({ includeArchived: e.target.checked })} /> Archivés</label>
      </div>

      {rows.error && <p className="error">{rows.error}</p>}
      {msg && <p className={msg.ok ? 'ok' : 'error'} role="status">{msg.text}</p>}
      <p className="muted">
        {rows.loading ? 'Chargement…' : `${shown.length} prospect(s)`}
        {' · '}<Link to="/parametres">Règles du score</Link>
      </p>

      {selected.size > 0 && refs.data && (
        <div className="bulk-bar" role="region" aria-label="Actions groupées">
          <strong>{selected.size} sélectionné(s)</strong>
          <select value="" disabled={!!busy} aria-label="Changer le statut"
            onChange={(e) => { const id = e.target.value; if (id) void bulk({ status_id: id }, `Statut « ${statusById.get(id)} »`); }}>
            <option value="">Changer le statut…</option>
            {refs.data.statuses.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <select value="" disabled={!!busy} aria-label="Attribuer le suivi"
            onChange={(e) => { const id = e.target.value; if (id) void bulk({ owner_id: id === '-' ? null : id }, id === '-' ? 'Retirer le suivi' : `Suivi par ${userById.get(id)}`); }}>
            <option value="">Attribuer le suivi…</option>
            {refs.data.users.filter((u) => u.active).map((u) => <option key={u.user_id} value={u.user_id}>{u.display_name}</option>)}
            <option value="-">Personne</option>
          </select>
          <select value="" disabled={!!busy} aria-label="Ajouter à une campagne"
            onChange={(e) => { const id = e.target.value; if (id) void addToCampaign(id); }}>
            <option value="">Ajouter à une campagne…</option>
            {refs.data.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            {!refs.data.campaigns.length && <option value="" disabled>Aucune campagne (menu Campagnes)</option>}
          </select>
          {v.includeArchived
            ? <button disabled={!!busy} onClick={() => void bulk({ archived: false }, 'Désarchiver')}>Désarchiver</button>
            : <button disabled={!!busy} onClick={() => void bulk({ archived: true }, 'Archiver')}>Archiver</button>}
          <button className="link" disabled={!!busy} onClick={() => setSelected(new Set())}>Tout désélectionner</button>
          {busy && <span className="muted small">{busy}</span>}
        </div>
      )}

      <div className="table-wrap">
        <table className="prospect-table">
          <thead><tr>
            <th className="sel"><input type="checkbox" checked={allSelected} aria-label={`Tout sélectionner (${shown.length})`}
              onChange={() => setSelected(allSelected ? new Set() : new Set(shown.map((r) => r.company.id)))} /></th>
            <th>Entreprise</th><th>Score</th><th className="hide-sm">Catégorie</th><th>Ville</th><th>Statut</th><th className="hide-sm">Suivi par</th><th className="hide-sm">Coordonnées</th>
          </tr></thead>
          <tbody>
            {shown.slice(0, limit).map(({ company: c, establishment: e, categoryIds, s }) => (
              <tr key={c.id} className={[c.archived_at ? 'archived' : '', selected.has(c.id) ? 'selected' : ''].join(' ')}>
                <td className="sel"><input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} aria-label={`Sélectionner ${c.display_name || c.legal_name}`} /></td>
                <td className="c-name">
                  <Link to={`/prospects/${c.id}`}>{c.display_name || c.legal_name}</Link>
                  {c.opposition_prospection && <> <OppositionBadge /></>}
                  {c.is_demo && <span className="badge demo">fictif</span>}
                  <div className="muted small">{c.siren ? `SIREN ${c.siren}` : 'SIREN inconnu'}</div>
                  {(e?.phone || e?.email) && (
                    <div className="small only-sm contact-links">
                      {e.phone && <a href={telHref(e.phone)}>☎ {e.phone}</a>}
                      {e.email && <a href={`mailto:${e.email}`}>@ {e.email}</a>}
                    </div>
                  )}
                </td>
                <td className="c-score"><span className={`score score-${scoreTier(s.score)}`} title={s.lines.map((l) => `${l.label} : ${l.points > 0 ? '+' : ''}${l.points}`).join('\n') || 'Aucune règle'}>{s.score}</span></td>
                <td className="hide-sm">{categoryIds.map((id) => catById.get(id)).filter(Boolean).join(', ') || '—'}</td>
                <td className="c-city">{e?.city ? `${e.city} (${e.postal_code ?? '?'})` : '—'}</td>
                <td className="c-status"><span className="pill">{statusById.get(c.status_id ?? '') ?? '—'}</span></td>
                <td className="hide-sm">{userById.get(c.owner_id ?? '') ?? '—'}</td>
                <td className="small hide-sm">{[e?.phone && '☎', e?.email && '@', e?.website && 'web'].filter(Boolean).join(' · ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length > limit && <button onClick={() => setLimit(limit + 500)}>Afficher 500 de plus</button>}

      {creating && refs.data && (
        <NewProspectDialog
          segment={segment}
          statuses={refs.data.statuses}
          categories={refs.data.categories}
          onClose={() => setCreating(false)}
          onCreate={async (input) => { const id = await store.createCompany(input); navigate(`/prospects/${id}`); }}
        />
      )}
    </section>
  );
}

function NewProspectDialog(props: {
  segment: Segment;
  statuses: { id: string; label: string }[];
  categories: { id: string; label: string; active: boolean }[];
  onClose(): void;
  onCreate(input: Parameters<ReturnType<typeof useStore>['createCompany']>[0]): Promise<void>;
}) {
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => (String(f.get(k) ?? '').trim() || undefined);
    try {
      await props.onCreate({
        segment: props.segment, legal_name: v('legal_name')!, display_name: v('display_name'), siren: v('siren')?.replace(/\s/g, ''),
        status_id: v('status_id'), categoryId: v('categoryId'), city: v('city'), postal_code: v('postal_code'),
      });
    } catch (x) { setErr((x as Error).message); }
  }
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Nouveau prospect">
      <form className="card" onSubmit={submit}>
        <h2>Nouveau prospect · {SEGMENT_LABELS[props.segment]}</h2>
        <p className="muted small">Saisie manuelle : chaque champ est enregistré avec la source « Saisie manuelle » et verrouillé.</p>
        <label>Raison sociale *<input name="legal_name" required /></label>
        <label>Nom commercial<input name="display_name" /></label>
        <label>SIREN<input name="siren" inputMode="numeric" pattern="[0-9 ]{9,11}" /></label>
        <div className="row">
          <label>Code postal<input name="postal_code" inputMode="numeric" /></label>
          <label>Ville<input name="city" /></label>
        </div>
        <div className="row">
          <label>Catégorie<select name="categoryId"><option value="">—</option>{props.categories.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
          <label>Statut<select name="status_id" defaultValue={props.statuses[0]?.id}>{props.statuses.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        </div>
        {err && <p className="error">{err}</p>}
        <div className="actions"><button type="button" onClick={props.onClose}>Annuler</button><button className="primary">Créer</button></div>
      </form>
    </div>
  );
}
