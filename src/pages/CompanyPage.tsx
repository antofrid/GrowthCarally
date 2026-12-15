import { RECIPIENT_STATE_LABELS } from '../lib/campaigns';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LevelBadge, OppositionBadge } from '../components/Badges';
import { EditableField } from '../components/EditableField';
import { useStore } from '../data/context';
import type { CompanyDetail, EditableCompanyField, EditableEstablishmentField, InteractionKind } from '../data/types';
import { findProvenance } from '../lib/provenance';
import { headcountBand, HEADCOUNT_BAND_LABELS, rulesFor, scoreRow, scoreTier } from '../lib/scoring';
import { useAsync } from '../lib/useAsync';
import { activitySummary } from '../lib/carally';
import { SEGMENT_LABELS, telHref } from './ProspectsPage';

const KIND_LABELS: Record<InteractionKind, string> = {
  note: 'Note', appel: 'Appel', rencontre: 'Rencontre', rdv: 'Rendez-vous', email_envoye: 'E-mail envoyé',
  email_recu: 'E-mail reçu', sms_manuel: 'SMS (manuel)', document: 'Document', invitation: 'Invitation',
  objection: 'Objection', relance_prevue: 'Relance prévue', inscription_detectee: 'Inscription détectée',
  activation_detectee: 'Activation détectée',
};
const MANUAL_KINDS: InteractionKind[] = ['note', 'appel', 'rencontre', 'rdv', 'sms_manuel', 'document', 'objection'];

const fmt = (iso: string) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

export function CompanyPage() {
  const { id = '' } = useParams();
  const store = useStore();
  const detail = useAsync(() => store.getCompany(id), [store, id]);
  const refs = useAsync(async () => {
    const [statuses, categories, users, settings] = await Promise.all([store.listStatuses(), store.listCategories(), store.listUsers(), store.getSettings()]);
    return { statuses, categories, users, settings };
  }, [store]);
  const carally = useAsync(() => store.getCarallyAccountForCompany(id), [store, id]);
  const campaigns = useAsync(async () => {
    const [recipients, messages] = await Promise.all([store.listRecipientsForCompany(id), store.listMessages({ companyId: id })]);
    return { recipients, messages };
  }, [store, id]);
  const [err, setErr] = useState<string | null>(null);

  const run = (fn: () => Promise<void>) => fn().then(() => detail.reload()).catch((e: Error) => setErr(e.message));

  if (detail.loading && !detail.data) return <p>Chargement…</p>;
  if (detail.error) return <p className="error">{detail.error}</p>;
  if (!detail.data) return <p>Prospect introuvable. <Link to="/prospects">Retour</Link></p>;
  const d = detail.data;
  const c = d.company;
  const segStatuses = refs.data?.statuses.filter((s) => s.segment === c.segment) ?? [];
  const statusLabel = (sid: string | null) => refs.data?.statuses.find((s) => s.id === sid)?.label ?? '—';
  const userName = (uid: string | null) => refs.data?.users.find((u) => u.user_id === uid)?.display_name ?? '—';

  const head = d.establishments.find((e) => e.is_head_office) ?? d.establishments[0] ?? null;
  const score = refs.data
    ? scoreRow({ company: c, establishment: head, categoryIds: d.categories.map((x) => x.category_id) }, rulesFor(refs.data.settings.scoring_rules, c.segment, refs.data.categories))
    : null;

  const companyField = (label: string, field: EditableCompanyField) => (
    <EditableField key={field} label={label} value={c[field]} provenance={findProvenance(d.provenance, c.id, field)}
      onSave={(v) => run(() => store.editCompanyField(c.id, field, v))} />
  );

  return (
    <section>
      <p><Link to={`/prospects?segment=${c.segment}`}>← Prospects · {SEGMENT_LABELS[c.segment]}</Link></p>
      <header className="page-head">
        <h1>{c.display_name || c.legal_name}</h1>
        {c.opposition_prospection && <OppositionBadge />}
        {c.is_demo && <span className="badge demo">fictif</span>}
        {c.archived_at && <span className="badge">Archivé</span>}
        {carally.data && (
          <Link to="/carally" className={`badge ${carally.data.match_status === 'a_verifier' ? 'verify' : 'level-verifie'}`}
            title={`${activitySummary(carally.data)} · SIRET ${carally.data.siret}`}>
            {carally.data.match_status === 'a_verifier' ? 'CarAlly : rapprochement à vérifier' : `Inscrit sur CarAlly le ${new Date(carally.data.signed_up_at).toLocaleDateString('fr-FR')}`}
          </Link>
        )}
        <div className="spacer" />
        <label className="inline">Statut
          <select value={c.status_id ?? ''} onChange={(e) => void run(() => store.setStatus(c.id, e.target.value || null))}>
            <option value="">—</option>
            {segStatuses.filter((s) => s.active || s.id === c.status_id).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>
        <label className="inline">Suivi par
          <select value={c.owner_id ?? ''} onChange={(e) => void run(() => store.setOwner(c.id, e.target.value || null))}>
            <option value="">—</option>
            {refs.data?.users.map((u) => <option key={u.user_id} value={u.user_id}>{u.display_name}</option>)}
          </select>
        </label>
        <button onClick={() => void run(() => store.setArchived(c.id, !c.archived_at))}>{c.archived_at ? 'Désarchiver' : 'Archiver'}</button>
      </header>
      {err && <p className="error" role="alert">{err}</p>}
      {c.opposition_prospection && (
        <p className="notice">Opposition à la prospection commerciale déclarée (SIRENE). Prospect conservé et utilisable (décision V-03) : vérifier la base légale avant tout envoi.</p>
      )}

      <div className="grid">
        <div className="card">
          <h2>Entreprise</h2>
          {companyField('Raison sociale', 'legal_name')}
          {companyField('Nom commercial', 'display_name')}
          {companyField('SIREN', 'siren')}
          {companyField('Code NAF', 'naf')}
          {companyField('Forme juridique', 'legal_form')}
          {companyField('Effectif', 'headcount_range')}
          {c.headcount_range && <div className="muted small">Tranche : {HEADCOUNT_BAND_LABELS[headcountBand(c.headcount_range)]}</div>}
        </div>
        {score && (
          <div className="card">
            <h2>Score <span className={`score score-${scoreTier(score.score)}`}>{score.score}</span></h2>
            {score.lines.length ? (
              <ul className="score-lines">{score.lines.map((l) => <li key={l.ruleId}><span>{l.label}</span><strong>{l.points > 0 ? '+' : ''}{l.points}</strong></li>)}</ul>
            ) : <p className="muted small">Aucune règle vérifiée.</p>}
            <p className="muted small">Calculé avec les règles actuelles (<Link to="/parametres">Paramètres</Link>) à partir des champs de la fiche et de leur source.</p>
          </div>
        )}
        <Establishments d={d} categories={refs.data?.categories ?? []} onSave={(eid, f, v) => run(() => store.editEstablishmentField(eid, f, v))} />
        <Contacts d={d} onAdd={(input) => run(() => store.addContact(input))} />
        {c.segment === 'fleet' && <Fleet d={d} onSave={(f) => run(() => store.saveFleetInfo(f))} />}
        <Tasks d={d} users={refs.data?.users ?? []} onAdd={(t) => run(() => store.addTask(t))} onToggle={(tid, done) => run(() => store.setTaskDone(tid, done))} />
        {!!campaigns.data?.recipients.length && (
          <div className="card">
            <h2>Campagnes</h2>
            <ul className="score-lines">
              {campaigns.data.recipients.map((r) => (
                <li key={r.id}>
                  <span><Link to={`/campagnes/${r.campaign_id}`}>{r.campaign_name}</Link> · <code>{r.email}</code>
                    {r.stop_reason && <div className="muted small">{r.stop_reason}</div>}</span>
                  <strong>{RECIPIENT_STATE_LABELS[r.state]}</strong>
                </li>
              ))}
            </ul>
            {campaigns.data.messages.length > 0 && (
              <details><summary>{campaigns.data.messages.length} message(s) enregistré(s){campaigns.data.messages.every((m) => m.mode === 'simulation') ? ' en simulation (non envoyés)' : ''}</summary>
                {campaigns.data.messages.map((m) => <div key={m.id}><div className="muted small">{fmt(m.sent_at)} · {m.subject}</div><pre className="email-body">{m.body}</pre></div>)}
              </details>
            )}
          </div>
        )}
        <div className="card wide">
          <h2>Historique</h2>
          <InteractionForm onAdd={(kind, content) => run(() => store.addInteraction({ company_id: c.id, kind, content, occurred_at: new Date().toISOString() }))} />
          <ul className="timeline">
            {[
              ...d.interactions.map((i) => ({ at: i.occurred_at, key: i.id, node: <><strong>{KIND_LABELS[i.kind]}</strong> · {userName(i.author_id)}<div>{i.content}</div></> })),
              ...d.statusHistory.map((h) => ({ at: h.changed_at, key: h.id, node: <><strong>Statut</strong> · {userName(h.author_id)}<div>{h.old_status_id ? `${statusLabel(h.old_status_id)} → ` : ''}{statusLabel(h.new_status_id)}</div></> })),
            ].sort((a, b) => b.at.localeCompare(a.at)).map((x) => <li key={x.key}><time>{fmt(x.at)}</time>{x.node}</li>)}
          </ul>
        </div>
      </div>
    </section>
  );
}

function Establishments({ d, categories, onSave }: { d: CompanyDetail; categories: { id: string; label: string }[]; onSave(eid: string, f: EditableEstablishmentField, v: string | null): Promise<void> }) {
  return (
    <div className="card">
      <h2>Établissement{d.establishments.length > 1 ? 's' : ''}</h2>
      {d.establishments.map((e) => {
        const cats = d.categories.filter((x) => x.establishment_id === e.id);
        const href = (f: EditableEstablishmentField) => {
          const v = e[f];
          if (!v) return undefined;
          if (f === 'phone') return telHref(v);
          if (f === 'email') return `mailto:${v}`;
          if (f === 'website') return /^https?:\/\//i.test(v) ? v : `https://${v}`;
          return undefined;
        };
        // Recherche manuelle dans le navigateur de l'utilisateur (aucune collecte automatique sur un moteur de recherche).
        const searchUrl = `https://www.google.com/search?q=${encodeURIComponent([e.trade_name || d.company.display_name || d.company.legal_name, e.postal_code, e.city].filter(Boolean).join(' '))}`;
        const field = (label: string, f: EditableEstablishmentField) => (
          <EditableField key={f} label={label} value={e[f]} href={href(f)} provenance={findProvenance(d.provenance, e.id, f)} onSave={(v) => onSave(e.id, f, v)}
            hidden={!e.diffusible && f === 'address' ? 'Non diffusible (masqué par la source)' : undefined} />
        );
        return (
          <div key={e.id} className="est">
            <div className="muted small">{e.siret ? `SIRET ${e.siret}` : 'SIRET inconnu'}{e.is_head_office ? ' · siège' : ''}{!e.diffusible ? ' · non diffusible' : ''}</div>
            <div className="small">Catégorie : {cats.length ? cats.map((x) => <span key={x.category_id}>{categories.find((k) => k.id === x.category_id)?.label} <LevelBadge level={x.confidence} /> </span>) : '—'}</div>
            {field('Adresse', 'address')}{field('Code postal', 'postal_code')}{field('Ville', 'city')}
            {field('Téléphone', 'phone')}{field('E-mail', 'email')}{field('Site web', 'website')}
            {(!e.phone || !e.email) && (
              <p className="small"><a href={searchUrl} target="_blank" rel="noopener noreferrer">Rechercher ses coordonnées sur le web ↗</a>
                <span className="muted"> (puis « Corriger » pour les saisir)</span></p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Contacts({ d, onAdd }: { d: CompanyDetail; onAdd(c: Parameters<ReturnType<typeof useStore>['addContact']>[0]): Promise<void> }) {
  const [open, setOpen] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? '').trim() || null;
    await onAdd({ company_id: d.company.id, full_name: v('full_name'), role_title: v('role_title'), email: v('email'), phone: v('phone'), opposition: f.get('opposition') === 'on', source: 'manuel' });
    setOpen(false);
  }
  return (
    <div className="card">
      <h2>Contacts</h2>
      {d.contacts.length === 0 && <p className="muted">Aucun contact.</p>}
      <ul className="plain">
        {d.contacts.map((c) => (
          <li key={c.id}><strong>{c.full_name ?? 'Sans nom'}</strong>{c.role_title && ` · ${c.role_title}`}{c.opposition && <> <span className="badge warn">Opposé</span></>}
            <div className="small">{[c.email, c.phone].filter(Boolean).join(' · ') || '—'} <span className="muted">({c.source === 'demo' ? 'fictif' : c.source})</span></div></li>
        ))}
      </ul>
      {open ? (
        <form onSubmit={submit} className="stack">
          <input name="full_name" placeholder="Nom" aria-label="Nom" />
          <input name="role_title" placeholder="Fonction" aria-label="Fonction" />
          <input name="email" type="email" placeholder="E-mail" aria-label="E-mail" />
          <input name="phone" placeholder="Téléphone" aria-label="Téléphone" />
          <label className="check"><input type="checkbox" name="opposition" /> S’oppose à être contacté</label>
          <div className="actions"><button type="button" onClick={() => setOpen(false)}>Annuler</button><button className="primary">Ajouter</button></div>
        </form>
      ) : <button onClick={() => setOpen(true)}>Ajouter un contact</button>}
    </div>
  );
}

function Fleet({ d, onSave }: { d: CompanyDetail; onSave(f: NonNullable<CompanyDetail['fleet']>): Promise<void> }) {
  const f = d.fleet ?? { company_id: d.company.id, vehicles_count: null, vehicle_types: null, needs: null, fleet_manager: null, fleet_probability: null };
  const [draft, setDraft] = useState(f);
  return (
    <div className="card">
      <h2>Flotte</h2>
      <p className="muted small">Probabilité de flotte : estimation, jamais une donnée vérifiée.</p>
      <label>Nombre de véhicules<input type="number" min={0} value={draft.vehicles_count ?? ''} onChange={(e) => setDraft({ ...draft, vehicles_count: e.target.value ? Number(e.target.value) : null })} /></label>
      <label>Types de véhicules<input value={draft.vehicle_types ?? ''} onChange={(e) => setDraft({ ...draft, vehicle_types: e.target.value || null })} /></label>
      <label>Responsable flotte<input value={draft.fleet_manager ?? ''} onChange={(e) => setDraft({ ...draft, fleet_manager: e.target.value || null })} /></label>
      <label>Besoins<input value={draft.needs ?? ''} onChange={(e) => setDraft({ ...draft, needs: e.target.value || null })} /></label>
      <label>Probabilité (estimée)
        <select value={draft.fleet_probability ?? ''} onChange={(e) => setDraft({ ...draft, fleet_probability: (e.target.value || null) as typeof f.fleet_probability })}>
          <option value="">Inconnue</option><option value="faible">Faible</option><option value="moyenne">Moyenne</option><option value="forte">Forte</option>
        </select>
      </label>
      <div className="actions"><button className="primary" onClick={() => void onSave(draft)}>Enregistrer</button></div>
    </div>
  );
}

function Tasks({ d, users, onAdd, onToggle }: {
  d: CompanyDetail; users: { user_id: string; display_name: string }[];
  onAdd(t: Parameters<ReturnType<typeof useStore>['addTask']>[0]): Promise<void>; onToggle(id: string, done: boolean): Promise<void>;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const sorted = useMemo(() => [...d.tasks].sort((a, b) => Number(!!a.done_at) - Number(!!b.done_at) || (a.due_on ?? '').localeCompare(b.due_on ?? '')), [d.tasks]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const title = String(f.get('title') ?? '').trim();
    if (!title) return;
    await onAdd({ company_id: d.company.id, title, due_on: String(f.get('due_on') || '') || null, assigned_to: String(f.get('assigned_to') || '') || null });
    form.reset();
  }
  return (
    <div className="card">
      <h2>Tâches et relances</h2>
      <ul className="plain">
        {sorted.map((t) => (
          <li key={t.id} className={t.done_at ? 'done' : t.due_on && t.due_on < today ? 'late' : ''}>
            <label className="check"><input type="checkbox" checked={!!t.done_at} onChange={(e) => void onToggle(t.id, e.target.checked)} /> {t.title}</label>
            <span className="small muted"> {t.due_on ? new Date(t.due_on).toLocaleDateString('fr-FR') : 'sans échéance'} · {users.find((u) => u.user_id === t.assigned_to)?.display_name ?? '—'}</span>
          </li>
        ))}
      </ul>
      <form onSubmit={submit} className="stack">
        <input name="title" placeholder="Nouvelle tâche (ex. rappeler)" aria-label="Nouvelle tâche" />
        <div className="row">
          <input name="due_on" type="date" aria-label="Échéance" />
          <select name="assigned_to" aria-label="Assignée à"><option value="">—</option>{users.map((u) => <option key={u.user_id} value={u.user_id}>{u.display_name}</option>)}</select>
          <button>Ajouter</button>
        </div>
      </form>
    </div>
  );
}

function InteractionForm({ onAdd }: { onAdd(kind: InteractionKind, content: string): Promise<void> }) {
  const [kind, setKind] = useState<InteractionKind>('note');
  const [content, setContent] = useState('');
  return (
    <form className="interaction-form" onSubmit={(e) => { e.preventDefault(); if (content.trim()) void onAdd(kind, content.trim()).then(() => setContent('')); }}>
      <select value={kind} onChange={(e) => setKind(e.target.value as InteractionKind)} aria-label="Type d’échange">
        {MANUAL_KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
      </select>
      <textarea value={content} maxLength={4000} onChange={(e) => setContent(e.target.value)} placeholder="Ajouter une note ou un compte rendu…" aria-label="Contenu" rows={2} />
      <button className="primary">Ajouter</button>
    </form>
  );
}
