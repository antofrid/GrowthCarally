import { useState } from 'react';
import type { Category, Segment } from '../data/types';
import {
  conditionLabel, defaultRules, HAS_LABELS, HEADCOUNT_BAND_LABELS, newRuleId,
  type HeadcountBand, type ScoreCondition, type ScoreRule,
} from '../lib/scoring';

type Kind = ScoreCondition['kind'];
const KIND_LABELS: Record<Kind, string> = {
  has: 'Coordonnée ou identifiant connu', category: 'Catégorie', headcount: 'Effectif', network: 'Réseau / indépendant',
  opposition: 'Opposition à la prospection', age: 'Ancienneté', postal: 'Code postal',
};

/** Éditeur des règles de score d'un segment (D-06) : points, activation, ajout, suppression. */
export function ScoringRulesEditor(props: {
  segment: Segment; rules: ScoreRule[]; isDefault: boolean; categories: Category[]; disabled: boolean;
  onSave(rules: ScoreRule[] | null): Promise<void>;
}) {
  const [rules, setRules] = useState<ScoreRule[]>(props.rules);
  const [dirty, setDirty] = useState(false);
  const update = (next: ScoreRule[]) => { setRules(next); setDirty(true); };
  const patch = (id: string, p: Partial<ScoreRule>) => update(rules.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const max = rules.filter((r) => r.active && r.points > 0).reduce((s, r) => s + r.points, 0);

  return (
    <div className="card">
      <h2>Règles du score</h2>
      <p className="muted small">
        Chaque règle vérifiée ajoute (ou retire) ses points. Le score se recalcule à l’affichage, avec le détail sur la fiche.
        {props.isDefault && ' Règles proposées par défaut, pas encore enregistrées.'} Maximum possible : {max} points.
      </p>
      {props.disabled && <p className="muted small">Lecture seule : seul un administrateur peut modifier les règles.</p>}
      <div>
        {rules.map((r) => (
          <div key={r.id} className={`rule-row${r.active ? '' : ' inactive'}`}>
            <input type="checkbox" checked={r.active} disabled={props.disabled} aria-label={`Activer « ${r.label} »`} onChange={(e) => patch(r.id, { active: e.target.checked })} />
            <input value={r.label} disabled={props.disabled} aria-label="Libellé de la règle" onChange={(e) => patch(r.id, { label: e.target.value })} />
            <input type="number" inputMode="numeric" value={r.points} disabled={props.disabled} aria-label={`Points de « ${r.label} »`}
              onChange={(e) => patch(r.id, { points: Math.round(Number(e.target.value) || 0) })} />
            <button className="link" disabled={props.disabled} onClick={() => update(rules.filter((x) => x.id !== r.id))} aria-label={`Supprimer « ${r.label} »`}>Supprimer</button>
            <span className="muted small rule-cond">{conditionLabel(r.condition, props.categories)}</span>
          </div>
        ))}
      </div>
      {!props.disabled && <NewRule categories={props.categories} onAdd={(r) => update([...rules, r])} />}
      {!props.disabled && (
        <div className="actions">
          <button onClick={() => { if (window.confirm('Remettre les règles proposées par défaut ?')) { setRules(defaultRules(props.segment, props.categories)); void props.onSave(null).then(() => setDirty(false), () => {}); } }}>
            Règles par défaut
          </button>
          <button className="primary" disabled={!dirty} onClick={() => void props.onSave(rules.map((r) => ({ ...r, label: r.label.trim() || conditionLabel(r.condition, props.categories) }))).then(() => setDirty(false), () => {})}>
            Enregistrer les règles
          </button>
        </div>
      )}
    </div>
  );
}

function NewRule(props: { categories: Category[]; onAdd(r: ScoreRule): void }) {
  const [kind, setKind] = useState<Kind>('has');
  const [field, setField] = useState<'phone' | 'email' | 'website' | 'siren'>('phone');
  const [categoryId, setCategoryId] = useState(props.categories[0]?.id ?? '');
  const [band, setBand] = useState<HeadcountBand>('micro');
  const [network, setNetwork] = useState(false);
  const [op, setOp] = useState<'lt' | 'gte'>('lt');
  const [years, setYears] = useState(3);
  const [prefixes, setPrefixes] = useState('');
  const [points, setPoints] = useState(10);

  const condition = (): ScoreCondition | null => {
    switch (kind) {
      case 'has': return { kind, field };
      case 'category': return categoryId ? { kind, categoryId } : null;
      case 'headcount': return { kind, band };
      case 'network': return { kind, value: network };
      case 'opposition': return { kind };
      case 'age': return { kind, op, years };
      case 'postal': {
        const list = prefixes.split(/[\s,;]+/).map((p) => p.trim()).filter((p) => /^\d{1,5}$/.test(p));
        return list.length ? { kind, prefixes: list } : null;
      }
    }
  };
  const c = condition();

  return (
    <form className="new-rule" onSubmit={(e) => { e.preventDefault(); if (c) props.onAdd({ id: newRuleId(), label: conditionLabel(c, props.categories), points, active: true, condition: c }); }}>
      <div className="field-label">Ajouter une règle</div>
      <div className="row">
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)} aria-label="Type de règle">
          {(Object.keys(KIND_LABELS) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
        </select>
        {kind === 'has' && <select value={field} onChange={(e) => setField(e.target.value as typeof field)} aria-label="Donnée">
          {(Object.keys(HAS_LABELS) as (keyof typeof HAS_LABELS)[]).map((k) => <option key={k} value={k}>{HAS_LABELS[k]}</option>)}</select>}
        {kind === 'category' && <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Catégorie">
          {props.categories.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>}
        {kind === 'headcount' && <select value={band} onChange={(e) => setBand(e.target.value as HeadcountBand)} aria-label="Tranche d’effectif">
          {(Object.keys(HEADCOUNT_BAND_LABELS) as HeadcountBand[]).map((k) => <option key={k} value={k}>{HEADCOUNT_BAND_LABELS[k]}</option>)}</select>}
        {kind === 'network' && <select value={network ? '1' : '0'} onChange={(e) => setNetwork(e.target.value === '1')} aria-label="Réseau">
          <option value="0">Pas de réseau détecté</option><option value="1">Réseau / enseigne détecté</option></select>}
        {kind === 'age' && <>
          <select value={op} onChange={(e) => setOp(e.target.value as 'lt' | 'gte')} aria-label="Comparaison"><option value="lt">moins de</option><option value="gte">au moins</option></select>
          <input type="number" min={0} value={years} onChange={(e) => setYears(Math.max(0, Number(e.target.value) || 0))} aria-label="Années" className="narrow" />
        </>}
        {kind === 'postal' && <input value={prefixes} onChange={(e) => setPrefixes(e.target.value)} placeholder="ex. 78000, 7811" aria-label="Débuts de code postal" />}
        <input type="number" inputMode="numeric" value={points} onChange={(e) => setPoints(Math.round(Number(e.target.value) || 0))} aria-label="Points" className="narrow" />
        <button disabled={!c}>Ajouter</button>
      </div>
    </form>
  );
}
