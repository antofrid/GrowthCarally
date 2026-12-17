import { useState } from 'react';
import { isDemo, useApp } from '../data/context';
import { DEFAULT_AUTO_SEND, type AutoSendSettings, type Category, type CommercialStatus, type Segment, type Settings } from '../data/types';
import { ScoringRulesEditor } from '../components/ScoringRulesEditor';
import { rulesFor, type ScoreRule } from '../lib/scoring';
import { useAsync } from '../lib/useAsync';
import { SEGMENT_LABELS } from './ProspectsPage';

export function SettingsPage() {
  const { store, user, resetDemo } = useApp();
  const [segment, setSegment] = useState<Segment>('repairer');
  const isAdmin = user?.role === 'admin';
  const data = useAsync(async () => {
    const [categories, statuses, settings, users] = await Promise.all([
      store.listCategories(segment), store.listStatuses(segment), store.getSettings(), store.listUsers(),
    ]);
    return { categories, statuses, settings, users };
  }, [store, segment]);
  const [err, setErr] = useState<string | null>(null);
  const run = (fn: () => Promise<void>) => { setErr(null); return fn().then(() => data.reload()).catch((e: Error) => setErr(e.message)); };

  if (!data.data) return <p>{data.error ?? 'Chargement…'}</p>;
  const { categories, statuses, settings, users } = data.data;

  return (
    <section>
      <header className="page-head">
        <h1>Paramètres</h1>
        <div className="toggle" role="tablist">
          {(['repairer', 'fleet'] as const).map((s) => <button key={s} role="tab" aria-selected={segment === s} className={segment === s ? 'on' : ''} onClick={() => setSegment(s)}>{SEGMENT_LABELS[s]}</button>)}
        </div>
      </header>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="grid">
        <RefList<Category> title={`Catégories · ${SEGMENT_LABELS[segment]}`} items={categories}
          onAdd={(label) => run(() => store.saveCategory({ segment, label }))}
          onRename={(it, label) => run(() => store.saveCategory({ ...it, label }))}
          onToggle={(it) => run(() => store.saveCategory({ ...it, active: !it.active }))} />
        <RefList<CommercialStatus> title={`Statuts commerciaux · ${SEGMENT_LABELS[segment]}`} items={statuses}
          onAdd={(label) => run(() => store.saveStatus({ segment, label }))}
          onRename={(it, label) => run(() => store.saveStatus({ ...it, label }))}
          onToggle={(it) => run(() => store.saveStatus({ ...it, active: !it.active }))}
          extra={(it) => (
            <label className="check small" title="Un prospect dans ce statut ne reçoit plus de campagne">
              <input type="checkbox" checked={it.stops_campaigns} onChange={() => void run(() => store.saveStatus({ ...it, stops_campaigns: !it.stops_campaigns }))} /> arrête les campagnes
            </label>
          )} />
        <ScoringRulesEditor key={`${segment}-${JSON.stringify(settings.scoring_rules?.[segment] ?? null)}`}
          segment={segment} categories={categories} disabled={!isAdmin}
          rules={rulesFor(settings.scoring_rules, segment, categories)} isDefault={!settings.scoring_rules?.[segment]}
          onSave={(rules: ScoreRule[] | null) => { setErr(null); return store.saveSetting('scoring_rules', { ...settings.scoring_rules, [segment]: rules ?? undefined })
            .then(() => data.reload()).catch((e: Error) => { setErr(e.message); throw e; }); }} />
        <div className="card">
          <h2>Garde-fous</h2>
          {!isAdmin && <p className="muted small">Lecture seule : seul un administrateur peut modifier ces valeurs.</p>}
          <SettingRow label="Budget mensuel (€)" k="budget_monthly_eur" settings={settings} disabled={!isAdmin} type="number"
            help="0 € : aucune dépense sans accord écrit." onSave={(k, v) => run(() => store.saveSetting(k, v))} />
          <SettingRow label="Plafond d’e-mails par jour" k="email_daily_cap" settings={settings} disabled={!isAdmin} type="number" onSave={(k, v) => run(() => store.saveSetting(k, v))} />
          <SettingRow label="Niveau d’automatisation" k="automation_level" settings={settings} disabled={!isAdmin} type="number"
            help="1 = chaque envoi validé individuellement." onSave={(k, v) => run(() => store.saveSetting(k, v))} />
          <SettingRow label="Mode simulation des e-mails" k="email_simulation_mode" settings={settings} disabled={!isAdmin} type="bool"
            help="Activé : aucun e-mail réel n’est envoyé." onSave={(k, v) => run(() => store.saveSetting(k, v))} />
          <SettingRow label="Département pilote" k="pilot_department" settings={settings} disabled type="text" help="Collecte limitée aux Yvelines (78) et aux Hauts-de-Seine (92) (règle 10)." onSave={async () => {}} />
        </div>
        <AutoSendCard key={JSON.stringify(settings.auto_send ?? null)} value={{ ...DEFAULT_AUTO_SEND, ...settings.auto_send }} disabled={!isAdmin}
          onSave={(v) => run(() => store.saveSetting('auto_send', v))} />
        <GmailCard />
        <div className="card">
          <h2>Utilisateurs</h2>
          <ul className="plain">{users.map((u) => <li key={u.user_id}><strong>{u.display_name}</strong> · {u.email} · {u.role === 'admin' ? 'admin' : 'membre'}{!u.active && ' · désactivé'}</li>)}</ul>
          <p className="muted small">
            {isDemo ? 'En mode démo, les deux comptes sont simulés.' : 'Les comptes se créent dans Supabase Auth (inscriptions publiques désactivées), puis s’ajoutent à la table app_users.'}
          </p>
          {isDemo && <button onClick={() => { resetDemo(); void data.reload(); }}>Réinitialiser les données fictives</button>}
        </div>
      </div>
    </section>
  );
}

function RefList<T extends { id: string; label: string; active: boolean }>(props: {
  title: string; items: T[]; onAdd(label: string): Promise<void>; onRename(it: T, label: string): Promise<void>; onToggle(it: T): Promise<void>;
  extra?(it: T): React.ReactNode;
}) {
  const [label, setLabel] = useState('');
  return (
    <div className="card">
      <h2>{props.title}</h2>
      <ul className="plain ref-list">
        {props.items.map((it) => (
          <li key={it.id} className={it.active ? '' : 'inactive'}>
            <input defaultValue={it.label} aria-label="Libellé" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== it.label) void props.onRename(it, v); }} />
            {props.extra?.(it)}
            <button className="link" onClick={() => void props.onToggle(it)}>{it.active ? 'Désactiver' : 'Réactiver'}</button>
          </li>
        ))}
      </ul>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (label.trim()) void props.onAdd(label.trim()).then(() => setLabel('')); }}>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Nouveau libellé" aria-label="Nouveau libellé" />
        <button>Ajouter</button>
      </form>
    </div>
  );
}

function SettingRow<K extends keyof Settings>(props: {
  label: string; k: K; settings: Settings; disabled: boolean; type: 'number' | 'bool' | 'text'; help?: string;
  onSave(k: K, v: Settings[K]): Promise<void>;
}) {
  const v = props.settings[props.k];
  return (
    <div className="field">
      <div className="field-label">{props.label}</div>
      {props.type === 'bool' ? (
        <label className="check"><input type="checkbox" checked={Boolean(v)} disabled={props.disabled} onChange={(e) => void props.onSave(props.k, e.target.checked as Settings[K])} /> {v ? 'Activé' : 'Désactivé'}</label>
      ) : (
        <input key={String(v)} defaultValue={String(v)} disabled={props.disabled} type={props.type === 'number' ? 'number' : 'text'} min={0}
          onBlur={(e) => { const nv = props.type === 'number' ? Number(e.target.value) : e.target.value; if (nv !== v) void props.onSave(props.k, nv as Settings[K]); }} />
      )}
      {props.help && <div className="muted small">{props.help}</div>}
    </div>
  );
}

/** S06 : interrupteur et réglages de l'envoi automatique (Brevo). Éteint par défaut. */
function AutoSendCard({ value, disabled, onSave }: { value: AutoSendSettings; disabled: boolean; onSave(v: AutoSendSettings): Promise<void> }) {
  const [v, setV] = useState(value);
  const [allowed, setAllowed] = useState(value.allowed_to.join(', '));
  const num = (k: 'daily_limit' | 'hourly_limit' | 'from_hour' | 'to_hour', min: number, max: number) => (
    <input type="number" min={min} max={max} className="narrow" value={v[k]} disabled={disabled}
      onChange={(e) => setV({ ...v, [k]: Math.max(min, Math.min(max, Number(e.target.value) || 0)) })} />
  );
  const list = allowed.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const badList = list.filter((x) => !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(x));
  function save(enabled: boolean) {
    if (enabled && !value.enabled && !window.confirm(list.length
      ? `Allumer l’envoi automatique ? Seules ces adresses recevront des e-mails réels : ${list.join(', ')}.`
      : 'Allumer l’envoi automatique ? Les messages validés des campagnes « Envoi automatique » actives partiront vraiment, par Brevo.')) return;
    void onSave({ ...v, enabled, allowed_to: list });
  }
  return (
    <div className="card stack-sm">
      <h2>Envoi automatique (Brevo)</h2>
      <p className={value.enabled ? 'ok' : 'muted'}><strong>{value.enabled ? 'Allumé' : 'Éteint'}</strong>
        {value.enabled ? (value.allowed_to.length ? ` · essai : seulement ${value.allowed_to.join(', ')}` : ' · toutes les adresses') : ' : aucun e-mail ne part.'}</p>
      <p className="muted small">Il faut aussi le secret GitHub BREVO_API_KEY. Seuls les messages validés un par un dans une campagne « Envoi automatique » active partent,
        toutes les 30 minutes, dans la plage horaire ci-dessous (heure de Paris, en semaine).</p>
      {disabled && <p className="muted small">Lecture seule : seul un administrateur peut modifier ces valeurs.</p>}
      <div className="filters">
        <label>Par jour{num('daily_limit', 1, 280)}</label>
        <label>Par heure{num('hourly_limit', 1, 100)}</label>
        <label>De (h){num('from_hour', 0, 23)}</label>
        <label>À (h){num('to_hour', 1, 24)}</label>
      </div>
      <label>Adresses de test (vide = tout le monde)
        <input value={allowed} disabled={disabled} placeholder="ex. vous@exemple.fr" onChange={(e) => setAllowed(e.target.value)} /></label>
      {badList.length > 0 && <p className="error small">Adresse invalide : {badList.join(', ')}</p>}
      <p className="muted small">Brevo gratuit : 300 e-mails par jour pour ce compte.</p>
      <div className="actions">
        <button disabled={disabled || badList.length > 0} onClick={() => save(value.enabled)}>Enregistrer les réglages</button>
        {value.enabled
          ? <button className="primary" disabled={disabled} onClick={() => save(false)}>Éteindre maintenant</button>
          : <button className="primary" disabled={disabled || badList.length > 0} onClick={() => save(true)}>Allumer l’envoi</button>}
      </div>
    </div>
  );
}

const GMAIL_STATS: [string, string][] = [['historique', 'envois notés'], ['campagne', 'étapes de campagne'], ['deja_note', 'déjà notés'],
  ['reponses', 'réponses'], ['auto', 'réponses automatiques'], ['sequences_arretees', 'séquences arrêtées'], ['passes_contacte', 'passés « Contacté »']];

/** S07 : dernière lecture de la boîte Gmail par GitHub Actions (lecture seule). */
function GmailCard() {
  const { store } = useApp();
  const runs = useAsync(() => store.listSyncRuns('gmail'), [store]);
  const last = runs.data?.[0];
  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
  return (
    <div className="card stack-sm">
      <h2>Lecture Gmail</h2>
      <p className="muted small">Toutes les 2 h, les e-mails envoyés aux prospects et leurs réponses sont notés sur les fiches. Lecture seule : rien n’est envoyé ni modifié dans Gmail.</p>
      {!last ? <p className="small">{isDemo ? 'Mode démo : pas de lecture Gmail.' : 'Pas encore de lecture (secrets GMAIL_USER et GMAIL_APP_PASSWORD à ajouter dans GitHub).'}</p> : (
        <>
          <p className="small">Dernière lecture : <strong>{fmt(last.finished_at ?? last.started_at)}</strong>{' · '}
            {last.status === 'ok' ? (last.mode === 'dry' ? 'essai OK (rien écrit)' : 'OK') : last.status === 'en_cours' ? 'en cours' : <span className="error">erreur</span>}</p>
          {last.error && <p className="error small">{last.error}</p>}
          {last.status === 'ok' && <p className="muted small">{last.rows_read} message(s) lu(s){GMAIL_STATS.filter(([k]) => Number(last.stats[k] ?? 0) > 0).map(([k, l]) => ` · ${String(last.stats[k])} ${l}`).join('')}</p>}
        </>
      )}
    </div>
  );
}
