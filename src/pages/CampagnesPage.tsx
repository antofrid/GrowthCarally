import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useApp, useStore } from '../data/context';
import { campaignMode, type CampaignMode, type EmailTemplate, type Segment, type Suppression, type SuppressionKind, type SuppressionReason } from '../data/types';
import { CAMPAIGN_STATUS_LABELS, checkTemplate, TEMPLATE_VARIABLES } from '../lib/campaigns';
import { useAsync } from '../lib/useAsync';
import { SEGMENT_LABELS } from './ProspectsPage';

type Tab = 'campagnes' | 'modeles' | 'exclusions';
const TABS: [Tab, string][] = [['campagnes', 'Campagnes'], ['modeles', 'Modèles'], ['exclusions', 'Exclusions']];

export function SimulationBanner({ manual = false, mode }: { manual?: boolean; mode?: CampaignMode }) {
  if (mode === 'auto') return (
    <p className="notice" role="note">
      <strong>Envoi automatique</strong> : chaque message que vous validez part dans la file d’envoi. Brevo l’envoie depuis
      contact@carally.fr toutes les 30 minutes, en semaine de 9 h à 18 h, seulement si l’envoi est allumé dans
      <Link to="/parametres"> Paramètres</Link>. Un message en file peut encore être retiré.
    </p>
  );
  if (manual || mode === 'manuel') return (
    <p className="notice" role="note">
      <strong>Envoi manuel</strong> : rien ne part tout seul. Pour chaque message, touchez « Mail » ou « WhatsApp » : le texte s’ouvre
      déjà rempli, vous l’envoyez vous-même, puis vous touchez « J’ai envoyé ». Les relances reviennent ensuite dans « À valider ».
    </p>
  );
  return (
    <p className="notice" role="note">
      <strong>Mode simulation</strong> : aucun e-mail n’est envoyé. Chaque message validé est seulement enregistré ici pour vérifier
      les textes, les séquences et les règles d’arrêt.
    </p>
  );
}

export function CampagnesPage() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find(([k]) => k === params.get('onglet'))?.[0] ?? 'campagnes') as Tab;
  return (
    <div className="stack">
      <div className="page-head">
        <h1>Campagnes</h1>
        <div className="toggle" role="tablist">
          {TABS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setParams({ onglet: k })}>{label}</button>
          ))}
        </div>
      </div>
      {tab !== 'campagnes' && <SimulationBanner />}
      {tab === 'campagnes' && <CampaignList />}
      {tab === 'modeles' && <Templates />}
      {tab === 'exclusions' && <Exclusions />}
    </div>
  );
}

function CampaignList() {
  const store = useStore();
  const { user } = useApp();
  const navigate = useNavigate();
  const camps = useAsync(() => store.listCampaigns(), [store]);
  const [name, setName] = useState('');
  const [segment, setSegment] = useState<Segment>('repairer');
  const [mode, setMode] = useState<CampaignMode>('simulation');
  const [err, setErr] = useState<string | null>(null);

  async function create() {
    setErr(null);
    try {
      const templates = (await store.listTemplates()).filter((t) => t.active && (t.segment === segment || t.segment === null));
      // Séquence par défaut J0 / J7 / J15 avec les modèles de départ du segment, si présents.
      const pick = (tag: string) => templates.find((t) => t.name.includes(tag))?.id;
      const steps = [[0, 'J0'], [7, 'J7'], [15, 'J15']].map(([day, tag]) => ({ day: day as number, template_id: pick(tag as string) ?? templates[0]?.id ?? '' }))
        .filter((s) => s.template_id);
      const id = await store.saveCampaign({ name: name.trim(), segment, steps, manual: mode === 'manuel', auto: mode === 'auto' });
      navigate(`/campagnes/${id}`);
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <>
      <div className="card stack">
        <strong>Nouvelle campagne</strong>
        <div className="filters">
          <input placeholder="Nom (ex. Garages Versailles – janvier)" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nom de la campagne" />
          <select value={segment} onChange={(e) => setSegment(e.target.value as Segment)} aria-label="Segment">
            {(['repairer', 'fleet'] as Segment[]).map((s) => <option key={s} value={s}>{SEGMENT_LABELS[s]}</option>)}
          </select>
          <select value={mode} onChange={(e) => setMode(e.target.value as CampaignMode)} aria-label="Mode d’envoi">
            <option value="simulation">Simulation (aucun envoi)</option>
            <option value="manuel">Envoi manuel (depuis mon téléphone)</option>
            {user?.role === 'admin' && <option value="auto">Envoi automatique (Brevo)</option>}
          </select>
          <button className="primary" disabled={!name.trim()} onClick={() => void create()}>Créer</button>
        </div>
        <p className="muted small">Le mode ne peut plus être changé ensuite. En envoi manuel, chaque message est réel : c’est vous qui l’envoyez par Mail ou WhatsApp.
          En envoi automatique (administrateur), chaque message validé part par Brevo, si l’envoi est allumé dans Paramètres.</p>
        <p className="muted small">Séquence proposée : J0, J7, J15 (modifiable). Les destinataires s’ajoutent depuis Prospects : filtrer, sélectionner, « Ajouter à une campagne ».</p>
        {err && <p className="error">{err}</p>}
      </div>
      <div className="table-wrap stack-sm">
        <table>
          <thead><tr><th>Campagne</th><th>Segment</th><th>État</th><th>Étapes</th></tr></thead>
          <tbody>
            {camps.loading && !camps.data && <tr><td colSpan={4} className="muted">Chargement…</td></tr>}
            {camps.data?.length === 0 && <tr><td colSpan={4} className="muted">Aucune campagne pour l’instant.</td></tr>}
            {camps.data?.map((c) => (
              <tr key={c.id}>
                <td data-label="Campagne"><Link to={`/campagnes/${c.id}`}>{c.name}</Link>{{ simulation: <span className="badge demo">simulation</span>, manuel: <span className="badge level-verifie">envoi manuel</span>,
                  auto: <span className="badge level-verifie">envoi automatique</span> }[campaignMode(c)]}</td>
                <td data-label="Segment">{SEGMENT_LABELS[c.segment]}</td>
                <td data-label="État">{CAMPAIGN_STATUS_LABELS[c.status]}</td>
                <td data-label="Étapes">{c.steps.map((s) => `J${s.day}`).join(' · ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {camps.error && <p className="error">{camps.error}</p>}
    </>
  );
}

function Templates() {
  const store = useStore();
  const list = useAsync(() => store.listTemplates(), [store]);
  const [edit, setEdit] = useState<Partial<EmailTemplate> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const problems = edit ? [...checkTemplate(edit.subject ?? '').unknown, ...checkTemplate(edit.body ?? '').unknown] : [];

  async function save() {
    if (!edit) return;
    setErr(null);
    try {
      await store.saveTemplate({ ...edit, name: edit.name ?? '', subject: edit.subject ?? '', body: edit.body ?? '', segment: edit.segment ?? null });
      setEdit(null); setMsg('Modèle enregistré.'); await list.reload();
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <>
      <div className="page-head">
        <p className="muted small" style={{ margin: 0 }}>Modèles réutilisables (bibliothèque). Le pied de message (identité, origine des données, lien de désinscription) est ajouté d’office.</p>
        <div className="spacer" />
        <button className="primary" onClick={() => { setMsg(null); setEdit({ segment: null, name: '', subject: '', body: '{{salutation}}\n\n\n\nBien cordialement,\n{{expediteur}}', active: true }); }}>Nouveau modèle</button>
      </div>
      {msg && <p className="ok" role="status">{msg}</p>}
      {edit && (
        <div className="card stack">
          <div className="filters">
            <input placeholder="Nom du modèle" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} aria-label="Nom du modèle" />
            <select value={edit.segment ?? ''} onChange={(e) => setEdit({ ...edit, segment: (e.target.value || null) as Segment | null })} aria-label="Segment du modèle">
              <option value="">Les deux segments</option>
              {(['repairer', 'fleet'] as Segment[]).map((s) => <option key={s} value={s}>{SEGMENT_LABELS[s]}</option>)}
            </select>
            <label className="check"><input type="checkbox" checked={edit.active ?? true} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Actif</label>
          </div>
          <label>Objet<input value={edit.subject ?? ''} maxLength={200} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} /></label>
          <label>Message<textarea rows={12} value={edit.body ?? ''} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></label>
          <p className="muted small">Variables : {Object.entries(TEMPLATE_VARIABLES).map(([k, d]) => <span key={k} title={d}><code>{`{{${k}}}`}</code> </span>)}</p>
          {problems.length > 0 && <p className="error">Variables inconnues : {problems.map((p) => `{{${p}}}`).join(', ')}</p>}
          {err && <p className="error">{err}</p>}
          <div className="actions">
            <button className="primary" disabled={problems.length > 0} onClick={() => void save()}>Enregistrer</button>
            <button onClick={() => setEdit(null)}>Annuler</button>
          </div>
        </div>
      )}
      <div className="table-wrap stack-sm">
        <table>
          <thead><tr><th>Modèle</th><th>Segment</th><th>Objet</th><th /></tr></thead>
          <tbody>
            {list.data?.map((t) => (
              <tr key={t.id} className={t.active ? '' : 'archived'}>
                <td data-label="Modèle">{t.name}{!t.active && <span className="badge">inactif</span>}</td>
                <td data-label="Segment">{t.segment ? SEGMENT_LABELS[t.segment] : 'Les deux'}</td>
                <td data-label="Objet" className="small">{t.subject}</td>
                <td><button onClick={() => { setMsg(null); setEdit(t); window.scrollTo({ top: 0 }); }}>Modifier</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.error && <p className="error">{list.error}</p>}
    </>
  );
}

const KIND_LABELS: Record<SuppressionKind, string> = { email: 'Adresse e-mail', domaine: 'Domaine', siren: 'SIREN' };
export const REASON_LABELS: Record<SuppressionReason, string> = {
  desinscription: 'Désinscription', opposition: 'Opposition', invalide: 'Adresse invalide', demande_suppression: 'Demande de suppression', manuel: 'Ajout manuel',
};

function Exclusions() {
  const store = useStore();
  const { user } = useApp();
  const list = useAsync(() => store.listSuppressions(), [store]);
  const [form, setForm] = useState<Pick<Suppression, 'kind' | 'value' | 'reason' | 'note'>>({ kind: 'email', value: '', reason: 'manuel', note: '' });
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');

  async function add() {
    setErr(null);
    try { await store.addSuppression({ ...form, note: form.note?.trim() || null }); setForm({ ...form, value: '', note: '' }); await list.reload(); }
    catch (e) { setErr((e as Error).message); }
  }
  async function remove(s: Suppression) {
    if (!window.confirm(`Retirer « ${s.value} » de la liste d’exclusion ? Les campagnes pourront de nouveau l’inclure.`)) return;
    setErr(null);
    try { await store.removeSuppression(s.id); await list.reload(); } catch (e) { setErr((e as Error).message); }
  }
  const shown = (list.data ?? []).filter((s) => !q || s.value.includes(q.trim().toLowerCase()));

  return (
    <>
      <div className="card stack">
        <strong>Ajouter une exclusion</strong>
        <div className="filters">
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as SuppressionKind })} aria-label="Type d’exclusion">
            {Object.entries(KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <input placeholder={form.kind === 'email' ? 'nom@exemple.fr' : form.kind === 'domaine' ? 'exemple.fr' : '9 chiffres'} value={form.value}
            onChange={(e) => setForm({ ...form, value: e.target.value })} aria-label="Valeur à exclure" />
          <select value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value as SuppressionReason })} aria-label="Motif">
            {Object.entries(REASON_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <input placeholder="Note (facultatif)" value={form.note ?? ''} onChange={(e) => setForm({ ...form, note: e.target.value })} aria-label="Note" />
          <button className="primary" disabled={!form.value.trim()} onClick={() => void add()}>Exclure</button>
        </div>
        <p className="muted small">Une exclusion arrête aussitôt les séquences en cours et empêche tout ajout futur. Elle n’est jamais purgée automatiquement ; seul un administrateur peut la retirer.</p>
        {err && <p className="error">{err}</p>}
      </div>
      <div className="filters"><input type="search" placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher une exclusion" /></div>
      <div className="table-wrap stack-sm">
        <table>
          <thead><tr><th>Valeur</th><th>Type</th><th>Motif</th><th>Date</th><th /></tr></thead>
          <tbody>
            {list.data?.length === 0 && <tr><td colSpan={5} className="muted">Liste vide.</td></tr>}
            {shown.map((s) => (
              <tr key={s.id}>
                <td data-label="Valeur"><code>{s.value}</code>{s.note && <div className="muted small">{s.note}</div>}</td>
                <td data-label="Type">{KIND_LABELS[s.kind]}</td>
                <td data-label="Motif">{REASON_LABELS[s.reason]}</td>
                <td data-label="Date">{new Date(s.created_at).toLocaleDateString('fr-FR')}</td>
                <td>{user?.role === 'admin' && <button className="link" onClick={() => void remove(s)}>Retirer</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
