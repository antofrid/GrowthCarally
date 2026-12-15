import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../data/context';
import type { CarallyAccount, CarallyMatchStatus, ProspectRow } from '../data/types';
import { activitySummary, isLinked, MATCH_LABELS } from '../lib/carally';
import { normalize } from '../lib/filters';
import { useAsync } from '../lib/useAsync';
import { SEGMENT_LABELS } from './ProspectsPage';

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '—');
const RUN_LABELS = { en_cours: 'En cours', ok: 'Réussie', erreur: 'Erreur', ignore: 'Ignorée (disjoncteur)' } as const;
type Filter = 'all' | CarallyMatchStatus | 'actifs';

export function CarallyPage() {
  const store = useStore();
  const accounts = useAsync(() => store.listCarallyAccounts(), [store]);
  const runs = useAsync(() => store.listSyncRuns(), [store]);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [linking, setLinking] = useState<string | null>(null);

  const list = accounts.data ?? [];
  const counts = useMemo(() => ({
    total: list.length,
    linked: list.filter(isLinked).length,
    check: list.filter((a) => a.match_status === 'a_verifier').length,
    none: list.filter((a) => a.match_status === 'sans_fiche').length,
    active: list.filter((a) => a.activation_applied_at || a.quotes_count + a.requests_count + a.bookings_count > 0).length,
  }), [list]);
  const shown = useMemo(() => {
    const q = normalize(search);
    return list.filter((a) => (filter === 'all' || (filter === 'actifs' ? a.quotes_count + a.requests_count + a.bookings_count > 0
        : filter === 'auto' ? isLinked(a) : a.match_status === filter))
      && (!q || normalize(`${a.siret} ${a.company_name ?? ''}`).includes(q)));
  }, [list, filter, search]);
  const lastRun = runs.data?.[0];

  async function act(f: () => Promise<string | void>) {
    setErr(null); setMsg(null);
    try { const m = await f(); if (m) setMsg(m); await Promise.all([accounts.reload(), runs.reload()]); } catch (e) { setErr((e as Error).message); }
  }
  const decide = (a: CarallyAccount, companyId: string | null, accept: boolean) => act(async () => {
    await store.decideCarallyMatch(a.carally_id, companyId, accept);
    setLinking(null);
    return accept ? 'Rapprochement validé : historique et statut de la fiche mis à jour.' : 'Rapprochement rejeté : il ne sera plus proposé.';
  });

  return (
    <div className="stack">
      <div className="page-head">
        <h1>CarAlly</h1>
        <div className="spacer" />
        {store.simulateCarallySync && (
          <button className="primary" onClick={() => void act(async () => {
            const s = await store.simulateCarallySync!();
            return `Synchro simulée : ${s.lignes} compte(s) fictif(s), ${s.inscriptions} inscription(s) et ${s.activations} activation(s) détectée(s).`;
          })}>Simuler une synchro</button>
        )}
      </div>
      <p className="muted small">
        Lecture seule de CarAlly (aucune modification possible), toutes les 2 h de 8 h à 20 h. Rapprochement par SIRET ;
        même SIREN seulement = à vérifier. Une fiche rapprochée passe une seule fois à « Inscrit », puis « Actif » à sa première activité.
      </p>

      <div className="card">
        <strong>Dernière synchro : </strong>
        {lastRun ? <>{RUN_LABELS[lastRun.status]} le {fmt(lastRun.finished_at ?? lastRun.started_at)} · {lastRun.rows_read} compte(s) lu(s)
          {lastRun.mode === 'dry' && ' · simulation'}</> : <span className="muted">aucune pour l’instant</span>}
        {lastRun?.error && <p className="error small">{lastRun.error}</p>}
      </div>

      <div className="filters" role="group" aria-label="Filtrer les comptes CarAlly">
        {([['all', `Tous (${counts.total})`], ['auto', `Rapprochés (${counts.linked})`], ['a_verifier', `À vérifier (${counts.check})`],
          ['sans_fiche', `Sans fiche (${counts.none})`], ['actifs', `Actifs (${counts.active})`]] as [Filter, string][]).map(([k, label]) => (
          <button key={k} className={filter === k ? 'primary' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
        ))}
        <input type="search" placeholder="SIRET ou nom de fiche…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Rechercher un compte" />
      </div>
      {msg && <p className="notice">{msg}</p>}
      {(err || accounts.error) && <p className="error">{err ?? accounts.error}</p>}

      <div className="table-wrap stack-sm">
        <table>
          <thead><tr><th>SIRET</th><th>Type</th><th>Inscrit le</th><th>Activité</th><th>Fiche Growth</th><th /></tr></thead>
          <tbody>
            {accounts.loading && !list.length && <tr><td colSpan={6} className="muted">Chargement…</td></tr>}
            {!accounts.loading && !shown.length && <tr><td colSpan={6} className="muted">Aucun compte{list.length ? ' pour ce filtre' : ' : la synchro n’a encore rien lu'}.</td></tr>}
            {shown.map((a) => (
              <tr key={a.carally_id}>
                <td data-label="SIRET"><code>{a.siret}</code>{a.suspended && <span className="badge warn">suspendu</span>}</td>
                <td data-label="Type">{SEGMENT_LABELS[a.segment]}{a.can_request && a.can_repair ? ' (+ demandes)' : ''}</td>
                <td data-label="Inscrit le">{day(a.signed_up_at)}</td>
                <td data-label="Activité">{activitySummary(a)}</td>
                <td data-label="Fiche Growth">
                  {a.company_id ? <Link to={`/prospects/${a.company_id}`}>{a.company_name ?? 'Fiche'}</Link> : <span className="muted">—</span>}
                  <div className="muted small">{MATCH_LABELS[a.match_status]}</div>
                </td>
                <td>
                  {a.match_status === 'a_verifier' && a.company_id && <>
                    <button className="primary" onClick={() => void decide(a, a.company_id, true)}>Valider</button>{' '}
                    <button onClick={() => void decide(a, null, false)}>Rejeter</button>{' '}
                  </>}
                  {!isLinked(a) && <button onClick={() => setLinking(linking === a.carally_id ? null : a.carally_id)}>Lier à une fiche…</button>}
                  {linking === a.carally_id && <LinkPicker segment={a.segment} onPick={(id) => void decide(a, id, true)} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <details>
        <summary>Historique des synchros</summary>
        <div className="table-wrap stack-sm">
          <table>
            <thead><tr><th>Date</th><th>État</th><th>Lus</th><th>Détail</th></tr></thead>
            <tbody>
              {(runs.data ?? []).map((r) => (
                <tr key={r.id}>
                  <td data-label="Date">{fmt(r.started_at)}</td>
                  <td data-label="État">{RUN_LABELS[r.status]}{r.mode === 'dry' ? ' (simulation)' : ''}</td>
                  <td data-label="Lus">{r.rows_read}</td>
                  <td data-label="Détail" className="small">{r.error ?? Object.entries(r.stats).filter(([, v]) => typeof v === 'number' && v > 0).map(([k, v]) => `${k.replace('_', ' ')} ${v}`).join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function LinkPicker({ segment, onPick }: { segment: CarallyAccount['segment']; onPick: (companyId: string) => void }) {
  const store = useStore();
  const [q, setQ] = useState('');
  const found = useAsync(async (): Promise<ProspectRow[]> => (q.trim().length < 2 ? [] : (await store.listProspects({ segment, search: q })).slice(0, 8)), [store, segment, q]);
  return (
    <div className="stack" style={{ marginTop: '.4rem' }}>
      <input type="search" autoFocus placeholder="Nom, SIREN ou ville de la fiche…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Chercher la fiche à lier" />
      {(found.data ?? []).map((r) => (
        <button key={r.company.id} onClick={() => onPick(r.company.id)}>
          {r.company.display_name || r.company.legal_name} <span className="muted small">{r.establishment?.city ?? ''} {r.company.siren ?? ''}</span>
        </button>
      ))}
    </div>
  );
}
