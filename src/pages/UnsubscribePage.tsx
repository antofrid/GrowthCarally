import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useStore } from '../data/context';
import type { UnsubscribeResult } from '../data/types';

const TEXTS: Record<UnsubscribeResult, string> = {
  ok: 'C’est fait : vous ne recevrez plus de messages de CarAlly à cette adresse.',
  deja: 'Votre désinscription était déjà enregistrée : vous ne recevrez plus de messages de CarAlly à cette adresse.',
  simulation: 'Lien de test (simulation) : aucun message réel n’a été envoyé et rien n’a été enregistré.',
  invalide: 'Ce lien n’est pas valide. Pour ne plus recevoir de messages, répondez simplement « STOP » à l’e-mail reçu.',
};

/** Page publique (sans compte) : un clic sur le bouton enregistre la désinscription (pas d'action au simple chargement). */
export function UnsubscribePage() {
  const store = useStore();
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const [state, setState] = useState<'ask' | 'busy' | UnsubscribeResult | 'error'>(token ? 'ask' : 'invalide');
  useEffect(() => { document.title = 'Désinscription · CarAlly'; }, []);

  async function confirm() {
    setState('busy');
    try { setState(await store.unsubscribe(token)); } catch { setState('error'); }
  }

  return (
    <div className="login">
      <div className="login-card stack">
        <h1>CarAlly</h1>
        {(state === 'ask' || state === 'busy') && <>
          <p>Vous ne souhaitez plus recevoir de messages de CarAlly ?</p>
          <button className="primary" disabled={state === 'busy'} onClick={() => void confirm()}>Me désinscrire</button>
        </>}
        {state !== 'ask' && state !== 'busy' && state !== 'error' && <p role="status">{TEXTS[state]}</p>}
        {state === 'error' && <p className="error" role="status">Le service est momentanément indisponible. Réessayez plus tard, ou répondez « STOP » à l’e-mail reçu.</p>}
      </div>
    </div>
  );
}
