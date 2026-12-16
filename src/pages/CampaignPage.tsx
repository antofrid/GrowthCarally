import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useStore } from '../data/context';
import { campaignMode, DEFAULT_AUTO_SEND, type Campaign, type CampaignRecipient, type EmailMessage, type EmailTemplate, type RecipientState } from '../data/types';
import {
  buildVars, CAMPAIGN_STATUS_LABELS, checkSteps, formatMobile, isDue, isPersonalEmail, mailtoUrl, RECIPIENT_STATE_LABELS, renderEmail, unsubscribeUrl, whatsappUrl,
} from '../lib/campaigns';
import type { Channel } from '../data/types';
import { useAsync } from '../lib/useAsync';
import { SEGMENT_LABELS } from './ProspectsPage';
import { SimulationBanner } from './CampagnesPage';

type Filter = 'due' | RecipientState | 'all';
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

export function CampaignPage() {
  const { id = '' } = useParams();
  const store = useStore();
  const data = useAsync(async () => {
    const [campaign, templates, recipients, messages, settings, today] = await Promise.all([
      store.getCampaign(id), store.listTemplates(), store.listRecipients(id), store.listMessages({ campaignId: id }), store.getSettings(), store.countMessagesToday(),
    ]);
    return { campaign, templates, recipients, messages, settings, today };
  }, [store, id]);
  const [filter, setFilter] = useState<Filter>('due');
  const [current, setCurrent] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState(false);

  const d = data.data;
  const recipients = d?.recipients ?? [];
  const counts = useMemo(() => ({
    due: recipients.filter((r) => isDue(r)).length,
    actif: recipients.filter((r) => r.state === 'actif').length,
    termine: recipients.filter((r) => r.state === 'termine').length,
    repondu: recipients.filter((r) => r.state === 'repondu').length,
    arrete: recipients.filter((r) => r.state === 'arrete').length,
  }), [recipients]);
  const shown = recipients.filter((r) => filter === 'all' || (filter === 'due' ? isDue(r) : r.state === filter));

  if (data.loading && !d) return <p className="muted">Chargement…</p>;
  if (data.error) return <p className="error">{data.error}</p>;
  if (!d?.campaign) return <p>Campagne introuvable. <Link to="/campagnes">Retour</Link></p>;
  const c = d.campaign;
  const cap = c.daily_cap ?? d.settings.email_daily_cap ?? 20;

  async function act(f: () => Promise<string | void>) {
    setMsg(null);
    try { const m = await f(); if (m) setMsg({ ok: true, text: m }); await data.reload(); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  }
  const stepProblems = checkSteps(c.steps, d.templates);
  const mode = campaignMode(c);
  const auto = { ...DEFAULT_AUTO_SEND, ...d.settings.auto_send };

  return (
    <div className="stack">
      <p><Link to="/campagnes">← Campagnes</Link></p>
      <div className="page-head">
        <h1>{c.name}</h1>
        <span className="pill">{SEGMENT_LABELS[c.segment]}</span>
        <span className="pill">{CAMPAIGN_STATUS_LABELS[c.status]}</span>
        <div className="spacer" />
        {(c.status === 'brouillon' || c.status === 'en_pause') && (
          <button className="primary" disabled={stepProblems.length > 0} title={stepProblems.join(' ')}
            onClick={() => void act(async () => { await store.setCampaignStatus(c.id, 'active'); return `Campagne active${c.simulation ? ' (simulation)' : ''} : les messages dus apparaissent dans « À valider ».`; })}>
            {c.status === 'brouillon' ? (c.simulation ? 'Activer (simulation)' : 'Activer') : 'Reprendre'}
          </button>
        )}
        {c.status === 'active' && (
          <button onClick={() => void act(async () => { await store.setCampaignStatus(c.id, 'en_pause'); return `Campagne en pause : plus aucun message ne peut être validé${mode === 'auto' ? ' ni envoyé' : ''}.`; })}>
            Arrêt immédiat (pause)
          </button>
        )}
        {c.status !== 'terminee' && (
          <button className="link" onClick={() => { if (window.confirm('Terminer la campagne ? Elle ne pourra plus être relancée.')) void act(async () => { await store.setCampaignStatus(c.id, 'terminee'); }); }}>Terminer</button>
        )}
      </div>
      <SimulationBanner mode={mode} />
      {mode === 'auto' && (
        <p className={auto.enabled ? 'ok small' : 'error small'}>
          Envoi automatique {auto.enabled ? `allumé${auto.allowed_to.length ? ` (essai : seulement ${auto.allowed_to.join(', ')})` : ''}` : 'éteint : les messages validés attendent dans la file'}
          {' '}· <Link to="/parametres">Paramètres</Link> · en file : {d.messages.filter((m) => m.status === 'a_envoyer').length}
        </p>
      )}
      {msg && <p className={msg.ok ? 'ok' : 'error'} role="status">{msg.text}</p>}

      <div className="card stack">
        <div className="campaign-meta">
          <span><strong>Séquence :</strong> {c.steps.map((s) => `J${s.day} · ${d.templates.find((t) => t.id === s.template_id)?.name ?? '?'}`).join(' → ') || '—'}</span>
          <span><strong>Plafond :</strong> {cap} messages par jour</span>
          <span><strong>Expéditeur :</strong> {c.sender_name}</span>
        </div>
        {stepProblems.length > 0 && <p className="error small">{stepProblems.join(' ')}</p>}
        {c.status !== 'terminee' && <button onClick={() => setEditing(!editing)}>{editing ? 'Fermer les réglages' : 'Modifier les réglages et la séquence'}</button>}
        {editing && <CampaignSettings campaign={c} templates={d.templates} onSaved={() => { setEditing(false); void act(async () => 'Réglages enregistrés.'); }} />}
      </div>

      <div className="filters" role="group" aria-label="Filtrer les destinataires">
        {([['due', `À valider (${counts.due})`], ['actif', `En séquence (${counts.actif})`], ['termine', `Terminés (${counts.termine})`],
          ['repondu', `Ont répondu (${counts.repondu})`], ['arrete', `Arrêtés (${counts.arrete})`], ['all', `Tous (${recipients.length})`]] as [Filter, string][]).map(([k, label]) => (
          <button key={k} className={filter === k ? 'primary' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
        ))}
        {c.simulation && c.status !== 'terminee' && (
          <button title="Simulation : rapproche les relances de 7 jours" onClick={() => void act(async () => {
            const n = await store.simulateTime(c.id, 7);
            return `Simulation : ${n} destinataire(s) avancé(s) de 7 jours.`;
          })}>Simuler +7 jours</button>
        )}
      </div>
      {recipients.length === 0 && (
        <p className="muted">Aucun destinataire. Dans <Link to={`/prospects?segment=${c.segment}`}>Prospects</Link>, filtrez (par exemple « avec e-mail »), sélectionnez puis « Ajouter à une campagne ».</p>
      )}
      {c.status !== 'active' && counts.due > 0 && <p className="muted small">Activez la campagne pour valider les messages dus.</p>}

      <div className="table-wrap stack-sm">
        <table>
          <thead><tr><th>Entreprise</th><th>Coordonnées</th><th>Étape</th><th>État</th><th /></tr></thead>
          <tbody>
            {shown.length === 0 && recipients.length > 0 && <tr><td colSpan={5} className="muted">Aucun destinataire pour ce filtre.</td></tr>}
            {shown.map((r) => (
              <RecipientRow key={r.id} r={r} campaign={c} templates={d.templates} open={current === r.id}
                onToggle={() => setCurrent(current === r.id ? null : r.id)}
                onDone={(text, ok, next) => {
                  setMsg({ ok, text });
                  const idx = shown.findIndex((x) => x.id === r.id);
                  setCurrent(next ? shown.slice(idx + 1).find((x) => isDue(x))?.id ?? null : null);
                  void data.reload();
                }} />
            ))}
          </tbody>
        </table>
      </div>

      <details>
        <summary>Messages enregistrés ({d.messages.length})</summary>
        <div className="stack">
          {d.messages.map((m) => (
            <div key={m.id} className="card">
              <div className="small muted">{fmt(m.sent_at)} · étape {m.step + 1} · {m.channel === 'whatsapp' ? 'WhatsApp' : 'e-mail'} à <code>{m.to_email}</code> · {messageStatus(m)}
                {m.status === 'a_envoyer' && <> · <button className="link" onClick={() => void act(async () => (await store.cancelQueued(m.id)) ? 'Message retiré de la file : il ne partira pas.' : 'Déjà parti ou retiré.')}>Retirer de la file</button></>}
              </div>
              {m.last_error && m.status !== 'envoye' && <div className="small error">{m.last_error}</div>}
              <strong>{m.subject}</strong>
              <pre className="email-body">{m.body}</pre>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

function RecipientRow({ r, campaign, templates, open, onToggle, onDone }: {
  r: CampaignRecipient; campaign: Campaign; templates: EmailTemplate[]; open: boolean; onToggle: () => void;
  onDone: (text: string, ok: boolean, next: boolean) => void;
}) {
  const store = useStore();
  const due = isDue(r);
  const step = campaign.steps[r.next_step];
  return (
    <>
      <tr className={open ? 'selected' : ''}>
        <td data-label="Entreprise">
          <Link to={`/prospects/${r.company_id}`}>{r.company_name || 'Fiche'}</Link>
          {r.city && <span className="muted small"> · {r.city}</span>}
          {r.opposition && <span className="badge warn" title="Opposition à la prospection déclarée dans SIRENE (conservé, V-03)">Opposition</span>}
        </td>
        <td data-label="Coordonnées">
          {r.email && <div><code>{r.email}</code>{isPersonalEmail(r.email) && <span className="badge" title="Messagerie grand public">perso</span>}</div>}
          {r.phone && <div className="small">WhatsApp : {formatMobile(r.phone)}</div>}
        </td>
        <td data-label="Étape">{step ? `${r.next_step + 1}/${campaign.steps.length} (J${step.day})` : `${campaign.steps.length}/${campaign.steps.length}`}
          {r.state === 'actif' && r.next_due_at && !due && <div className="muted small">dû le {new Date(r.next_due_at).toLocaleDateString('fr-FR')}</div>}
        </td>
        <td data-label="État">{due ? <strong>À valider</strong> : RECIPIENT_STATE_LABELS[r.state]}{r.stop_reason && <div className="muted small">{r.stop_reason}</div>}</td>
        <td>
          {due && campaign.status === 'active' && <button className="primary" onClick={onToggle}>{open ? 'Fermer' : 'Prévisualiser'}</button>}{' '}
          {(r.state === 'actif' || r.state === 'termine') && (
            <button className="link" onClick={() => void store.stopRecipient(r.id, 'repondu', 'Réponse reçue (saisie manuelle)').then(() => onDone('Marqué « a répondu » : la séquence est arrêtée.', true, false), (e: Error) => onDone(e.message, false, false))}>A répondu</button>
          )}{' '}
          {r.state === 'actif' && (
            <button className="link" onClick={() => void store.stopRecipient(r.id, 'arrete', 'Arrêt manuel').then(() => onDone('Séquence arrêtée pour ce destinataire.', true, false), (e: Error) => onDone(e.message, false, false))}>Arrêter</button>
          )}
          {!r.last_sent_at && (
            <button className="link" onClick={() => void store.removeRecipient(r.id).then(() => onDone('Destinataire retiré.', true, false), (e: Error) => onDone(e.message, false, false))}>Retirer</button>
          )}
        </td>
      </tr>
      {open && due && step && (
        <tr><td colSpan={5}><Preview r={r} campaign={campaign} template={templates.find((t) => t.id === step.template_id)} onDone={onDone} /></td></tr>
      )}
    </>
  );
}

function Preview({ r, campaign, template, onDone }: { r: CampaignRecipient; campaign: Campaign; template?: EmailTemplate; onDone: (text: string, ok: boolean, next: boolean) => void }) {
  const store = useStore();
  const rendered = useMemo(() => (template
    ? renderEmail(template, buildVars(r, campaign), campaign, unsubscribeUrl(window.location.origin, r.unsubscribe_token))
    : null), [template, r, campaign]);
  const [subject, setSubject] = useState(rendered?.subject ?? '');
  const [body, setBody] = useState(rendered?.body ?? '');
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState<Channel | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { setSubject(rendered?.subject ?? ''); setBody(rendered?.body ?? ''); }, [rendered]);
  if (!template || !rendered) return <p className="error">Modèle introuvable pour cette étape.</p>;
  const leftover = /\{\{\s*[a-z_]+\s*\}\}/i.test(subject + body);

  async function validate(channel: Channel) {
    setBusy(true);
    try {
      const res = await store.recordSend(r.id, subject, body, channel);
      const ok = res.ok && res.queued ? `Validé : message pour ${r.company_name} mis en file d’envoi (Brevo).`
        : campaign.manual ? `Envoi enregistré pour ${r.company_name} (${channel === 'whatsapp' ? 'WhatsApp' : 'e-mail'}), noté dans l’historique de la fiche.`
        : `Validé (simulation) : message enregistré pour ${r.company_name}, rien n’a été envoyé.`;
      onDone(res.ok ? ok : `Non enregistré : ${res.reason}`, res.ok, res.ok);
    } catch (e) { onDone((e as Error).message, false, false); } finally { setBusy(false); }
  }
  // Envoi manuel (D-40) et automatique (D-45) : pas de lien de désinscription ; la simulation l'exige toujours.
  const linkOk = !campaign.simulation || body.includes(r.unsubscribe_token);
  const ready = !busy && !leftover && !!subject.trim() && linkOk;


  return (
    <div className="stack preview">
      <div className="small muted">À : {r.email ? <code>{r.email}</code> : null}{r.email && r.phone ? ' ou ' : ''}{r.phone ? `WhatsApp ${formatMobile(r.phone)}` : ''} · Signature : {campaign.sender_name} · Modèle : {template.name}</div>
      {rendered.problems.length > 0 && <p className="error small">{rendered.problems.join(' · ')} : corrigez le texte ci-dessous ou la fiche.</p>}
      <label>Objet<input value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} /></label>
      <label>Message (modifiable pour ce destinataire)<textarea rows={14} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      {!linkOk && <p className="error small">Le lien de désinscription doit rester dans le message.</p>}
      {campaign.manual ? (
        <div className="stack">
          <div className="actions send-actions">
            {r.email && <a className={`button primary${ready ? '' : ' disabled'}`} href={ready ? mailtoUrl(r.email, subject, body) : undefined}
              onClick={() => setOpened('email')}>Ouvrir dans Mail</a>}
            {r.phone && <a className={`button primary${ready ? '' : ' disabled'}`} href={ready ? whatsappUrl(r.phone, `${subject}\n\n${body}`) : undefined}
              target="_blank" rel="noreferrer" onClick={() => setOpened('whatsapp')}>Ouvrir dans WhatsApp</a>}
            <button disabled={!ready} onClick={() => void navigator.clipboard?.writeText(`${subject}\n\n${body}`).then(() => setCopied(true))}>{copied ? 'Texte copié' : 'Copier le texte'}</button>
          </div>
          <p className="muted small">Envoyez le message, puis revenez ici pour confirmer :</p>
          <div className="actions send-actions">
            {r.email && <button className={opened === 'email' ? 'primary' : ''} disabled={!ready} onClick={() => void validate('email')}>J’ai envoyé l’e-mail</button>}
            {r.phone && <button className={opened === 'whatsapp' ? 'primary' : ''} disabled={!ready} onClick={() => void validate('whatsapp')}>J’ai envoyé sur WhatsApp</button>}
          </div>
        </div>
      ) : (
        <div className="actions">
          <button className="primary" disabled={!ready} onClick={() => void validate(r.email ? 'email' : 'whatsapp')}>
            {campaign.simulation ? 'Valider (simulation, aucun envoi)' : 'Valider et mettre en file d’envoi'}
          </button>
        </div>
      )}
    </div>
  );
}

function messageStatus(m: EmailMessage): string {
  if (m.mode === 'simulation') return 'simulation (non envoyé)';
  if (m.mode === 'manuel') return 'envoyé par vous';
  const s = { a_envoyer: 'en file d’envoi', en_cours: 'envoi en cours', envoye: 'envoyé par Brevo', erreur: 'échec', annule: 'retiré, non envoyé', simule: '' }[m.status];
  return m.delivery_event ? `${s} · Brevo : ${m.delivery_event}` : s;
}

function CampaignSettings({ campaign, templates, onSaved }: { campaign: Campaign; templates: EmailTemplate[]; onSaved: () => void }) {
  const store = useStore();
  const usable = templates.filter((t) => t.active && (t.segment === null || t.segment === campaign.segment));
  const [c, setC] = useState(campaign);
  const [err, setErr] = useState<string | null>(null);
  const problems = checkSteps(c.steps, usable);
  const setStep = (i: number, patch: Partial<Campaign['steps'][number]>) => setC({ ...c, steps: c.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  async function save() {
    setErr(null);
    try {
      await store.saveCampaign({ id: c.id, name: c.name.trim(), segment: c.segment, steps: c.steps, daily_cap: c.daily_cap, sender_name: c.sender_name.trim(), signup_url: c.signup_url.trim() });
      onSaved();
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <div className="stack">
      <div className="filters">
        <label>Nom<input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></label>
        <label>Signature (expéditeur)<input value={c.sender_name} onChange={(e) => setC({ ...c, sender_name: e.target.value })} /></label>
        <label>Lien d’inscription<input value={c.signup_url} onChange={(e) => setC({ ...c, signup_url: e.target.value })} /></label>
        <label>Plafond/jour (vide = paramètres)<input type="number" min={1} max={200} value={c.daily_cap ?? ''}
          onChange={(e) => setC({ ...c, daily_cap: e.target.value ? Math.max(1, Math.min(200, Number(e.target.value))) : null })} /></label>
      </div>
      <strong>Séquence</strong>
      {c.steps.map((s, i) => (
        <div key={i} className="filters">
          <label>Jour<input type="number" min={0} max={90} className="narrow" value={s.day} onChange={(e) => setStep(i, { day: Number(e.target.value) })} /></label>
          <label>Modèle<select value={s.template_id} onChange={(e) => setStep(i, { template_id: e.target.value })}>
            <option value="">Choisir…</option>
            {usable.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select></label>
          <button className="link" onClick={() => setC({ ...c, steps: c.steps.filter((_, j) => j !== i) })}>Supprimer l’étape</button>
        </div>
      ))}
      {c.steps.length < 6 && (
        <button onClick={() => setC({ ...c, steps: [...c.steps, { day: (c.steps.at(-1)?.day ?? -7) + 7, template_id: '' }] })}>Ajouter une étape</button>
      )}
      {problems.length > 0 && <p className="error small">{problems.join(' ')}</p>}
      {!/^https:\/\//.test(c.signup_url) && <p className="error small">Le lien d’inscription doit commencer par https://</p>}
      {err && <p className="error">{err}</p>}
      <div className="actions"><button className="primary" disabled={problems.length > 0 || !c.name.trim() || !c.sender_name.trim() || !/^https:\/\//.test(c.signup_url)} onClick={() => void save()}>Enregistrer</button></div>
    </div>
  );
}
