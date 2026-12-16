// Types de la collecte (scripts Node exécutés dans GitHub Actions).
export type Segment = 'repairer' | 'fleet';
export type Src = 'sirene' | 'osm' | 'site' | 'import';
export type Lvl = 'verifie' | 'declare' | 'estime' | 'deduit' | 'inconnu';
export type Confidence = 'verifie' | 'declare' | 'deduit';

/** Valeur d'un champ avec sa provenance (règle 6 : source, date, niveau). */
export interface FieldValue {
  v: string | null;
  src: Src;
  lvl: Lvl;
  url?: string;
  at?: string;
}
export type Fields = Record<string, FieldValue>;

export interface CategoryGuess {
  label: string;
  confidence: Confidence;
  source: string;
}

/** Fiche normalisée, stockée dans collection_results.payload. */
export interface CollectedRecord {
  segment: Segment;
  matchKey: string;
  displayName: string;
  city: string | null;
  sources: Src[];
  company: { fields: Fields };
  establishment: { osm_ref?: string; fields: Fields };
  categories: CategoryGuess[];
  excludedReason: string | null;
  queries: string[];
  lat: number | null;
  lon: number | null;
  /** Méthode de rapprochement OSM ↔ SIRENE, si rapproché. */
  osmMatch?: 'siret' | 'nom+proximite' | 'position';
  /** Raison de l'inclure dans l'échantillon à vérifier. */
  verify?: string;
}

export interface SireneQuery {
  id: string;
  /** Département interrogé (règle 10). */
  department: string;
  segment: Segment;
  naf?: string;
  q?: string;
  /** Codes tranche d'effectif acceptés (API : tranche_effectif_salarie). */
  headcount?: string[];
  maxPages: number;
}

export interface Stats {
  apiCalls: Record<string, number>;
  queryTotals: Record<string, number>;
  notes: string[];
  /** Compteurs agrégés libres (enrichissement web). */
  counts?: Record<string, number>;
}
