import type { Level, Provenance, Source } from '../data/types';

export const LEVEL_LABELS: Record<Level, string> = {
  verifie: 'Vérifié',
  declare: 'Déclaré',
  estime: 'Estimé',
  deduit: 'Déduit',
  inconnu: 'Inconnu',
};

export const SOURCE_LABELS: Record<Source, string> = {
  sirene: 'SIRENE',
  osm: 'OpenStreetMap',
  site: 'Site de l’entreprise',
  import: 'Import',
  manuel: 'Saisie manuelle',
  carally: 'CarAlly',
  demo: 'Donnée fictive (démo)',
};

export interface IncomingValue {
  value: string | null;
  source: Source;
  level: Level;
  source_url?: string | null;
}

export type ApplyDecision =
  | { action: 'write' }
  | { action: 'skip'; reason: 'identique' }
  | { action: 'propose'; reason: 'verrou_manuel' };

/**
 * Règle 7 : une collecte automatique n'écrase jamais un champ verrouillé par une
 * correction manuelle ; elle produit une proposition à valider.
 */
export function decideApply(existing: Provenance | undefined, incoming: IncomingValue): ApplyDecision {
  if (!existing) return { action: 'write' };
  if (existing.manual_lock && incoming.source !== 'manuel') return { action: 'propose', reason: 'verrou_manuel' };
  if (existing.value === incoming.value && existing.source === incoming.source) return { action: 'skip', reason: 'identique' };
  return { action: 'write' };
}

export function findProvenance(list: Provenance[], entityId: string, field: string): Provenance | undefined {
  return list.find((p) => p.entity_id === entityId && p.field === field);
}
