import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { OppositionBadge } from '../components/Badges';
import { useStore } from '../data/context';
import type { ProspectFilters, Segment } from '../data/types';
import { downloadCsv, toCsv } from '../lib/csv';
import { useAsync } from '../lib/useAsync';

/** Lien d'appel (tel:) à partir d'un numéro affiché. */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

export const SEGMENT_LABELS: Record<Segment, string> = { repairer: 'Réparateurs', fleet: 'Professionnels' };

export function ProspectsPage() {
  const store = useStore();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const segment = (params.get('segment') === 'fleet' ? 'fleet' : 'repairer') as Segment;
  const [search, setSearch] = useState('');
  const [statusId, setStatusId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [city, setCity] = useState('');
  const [opposition, setOpposition] = useState<ProspectFilters['opposition']>('all');
  const [contact, setContact] = useState<ProspectFilters['contact']>('all');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const [limit, setLimit] = useState(500);

  const filters: ProspectFilters = { segment, search, statusId: statusId || undefined, categoryId: categoryId || undefined, city, opposition, contact, includeArchived };
  const refs = useAsync(async () => {
    const [statuses, categories, users] = await Promise.all([store.listStatuses(segment), store.listCategories(segment), store.listUsers()]);
    return { statuses, categories, users };
  }, [store, segment]);
  const rows = useAsync(() => store.listProspects(filters), [store, JSON.stringify(filters)]);

  const statusById = useMemo(() => new Map(refs.data?.statuses.map((s) => [s.id, s.label])), [refs.data]);
  const catById = useMemo(() => new Map(refs.data?.categories.map((c) => [c.id, c.label])), [refs.data]);
  const userById = useMemo(() => new Map(refs.data?.users.map((u) => [u.user_id, u.display_name])), [refs.data]);

  function switchSegment(s: Segment) {
    setParams({ segment: s }); setStatusId(''); setCategoryId('');
  }

  function exportCsv() {
    if (!rows.data) return;
    const csv = toCsv(
      ['Raison sociale', 'Nom commercial', 'SIREN', 'Catégorie', 'Statut', 'Code postal', 'Ville', 'Téléphone', 'E-mail', 'Site', 'Opposition prospection'],
      rows.data.map(({ company: c, establishment: e, categoryIds }) => [
        c.legal_name, c.display_name, c.siren, categoryIds.map((id) => catById.get(id)).join(', '), statusById.get(c.status_id ?? ''),
        e?.postal_code, e?.city, e?.phone, e?.email, e?.website, c.opposition_prospection ? 'oui' : 'non',
      ]),
    );
    downloadCsv(`prospects-${segment}-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }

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
        <button onClick={exportCsv} disabled={!rows.data?.length}>Exporter (CSV)</button>
        <button className="primary" onClick={() => setCreating(true)}>Nouveau prospect</button>
      </header>

      <div className="filters">
        <input type="search" placeholder="Rechercher (nom, SIREN, ville)…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Rechercher" />
        <select value={statusId} onChange={(e) => setStatusId(e.target.value)} aria-label="Statut">
          <option value="">Tous les statuts</option>
          {refs.data?.statuses.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Catégorie">
          <option value="">Toutes les catégories</option>
          {refs.data?.categories.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <input placeholder="Ville ou code postal" value={city} onChange={(e) => setCity(e.target.value)} aria-label="Ville ou code postal" />
        <select value={opposition} onChange={(e) => setOpposition(e.target.value as ProspectFilters['opposition'])} aria-label="Opposition">
          <option value="all">Opposition : tous</option>
          <option value="only">Avec opposition</option>
          <option value="hide">Sans opposition</option>
        </select>
        <select value={contact} onChange={(e) => setContact(e.target.value as ProspectFilters['contact'])} aria-label="Coordonnées">
          <option value="all">Coordonnées : toutes</option>
          <option value="phone">Avec téléphone</option>
          <option value="email">Avec e-mail</option>
          <option value="none">Sans téléphone ni e-mail</option>
        </select>
        <label className="check"><input type="checkbox" checked={includeArchived} onChange={(e) => setIncludeArchived(e.target.checked)} /> Archivés</label>
      </div>

      {rows.error && <p className="error">{rows.error}</p>}
      <p className="muted">{rows.loading ? 'Chargement…' : `${rows.data?.length ?? 0} prospect(s)`}</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Entreprise</th><th className="hide-sm">Catégorie</th><th>Ville</th><th>Statut</th><th className="hide-sm">Suivi par</th><th className="hide-sm">Coordonnées</th></tr></thead>
          <tbody>
            {rows.data?.slice(0, limit).map(({ company: c, establishment: e, categoryIds }) => (
              <tr key={c.id} className={c.archived_at ? 'archived' : ''}>
                <td>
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
                <td className="hide-sm">{categoryIds.map((id) => catById.get(id)).filter(Boolean).join(', ') || '—'}</td>
                <td>{e?.city ? `${e.city} (${e.postal_code ?? '?'})` : '—'}</td>
                <td><span className="pill">{statusById.get(c.status_id ?? '') ?? '—'}</span></td>
                <td className="hide-sm">{userById.get(c.owner_id ?? '') ?? '—'}</td>
                <td className="small hide-sm">{[e?.phone && '☎', e?.email && '@', e?.website && 'web'].filter(Boolean).join(' · ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(rows.data?.length ?? 0) > limit && <button onClick={() => setLimit(limit + 500)}>Afficher 500 de plus</button>}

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
