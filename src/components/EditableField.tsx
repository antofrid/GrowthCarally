import { useState } from 'react';
import type { Provenance } from '../data/types';
import { ProvenanceTag } from './Badges';

export function EditableField(props: {
  label: string;
  value: string | null;
  provenance?: Provenance;
  onSave(v: string | null): Promise<void>;
  hidden?: string; // texte affiché si la donnée est masquée par la source
  href?: string;   // lien (tel:, mailto:, site) quand la valeur est connue
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(props.value ?? '');
  const [err, setErr] = useState<string | null>(null);

  async function save() {
    try { await props.onSave(draft.trim() || null); setEditing(false); setErr(null); }
    catch (e) { setErr((e as Error).message); }
  }

  return (
    <div className="field">
      <div className="field-label">{props.label}</div>
      {editing ? (
        <div className="field-edit">
          <input value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={props.label} autoFocus
            onKeyDown={(e) => { if (e.key === 'Enter') void save(); if (e.key === 'Escape') setEditing(false); }} />
          <button className="primary" onClick={() => void save()}>OK</button>
          <button onClick={() => setEditing(false)}>Annuler</button>
          {err && <div className="error">{err}</div>}
        </div>
      ) : (
        <div className="field-value">
          <span>{props.value === null ? <em className="muted">{props.hidden ?? 'Inconnu'}</em>
            : props.href ? <a href={props.href} target={props.href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer">{props.value}</a> : props.value}</span>
          {props.value !== null && <ProvenanceTag p={props.provenance} />}
          <button className="link" onClick={() => { setDraft(props.value ?? ''); setEditing(true); }} aria-label={`Corriger ${props.label}`}>Corriger</button>
        </div>
      )}
    </div>
  );
}
