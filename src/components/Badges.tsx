import type { Level, Provenance } from '../data/types';
import { LEVEL_LABELS, SOURCE_LABELS } from '../lib/provenance';

export function OppositionBadge() {
  return <span className="badge warn" title="Opposition à la prospection commerciale déclarée dans SIRENE (conservé, V-03)">Opposition</span>;
}

export function LevelBadge({ level }: { level: Level }) {
  return <span className={`badge level-${level}`}>{LEVEL_LABELS[level]}</span>;
}

export function ProvenanceTag({ p }: { p?: Provenance }) {
  if (!p) return <span className="badge level-inconnu" title="Aucune source enregistrée pour ce champ">Source non renseignée</span>;
  const date = new Date(p.collected_at).toLocaleDateString('fr-FR');
  return (
    <span className="prov" title={`${SOURCE_LABELS[p.source]} · ${date}${p.manual_lock ? ' · verrouillé (correction manuelle)' : ''}`}>
      <LevelBadge level={p.level} />
      <small>{SOURCE_LABELS[p.source]} · {date}{p.manual_lock ? ' 🔒' : ''}</small>
    </span>
  );
}
