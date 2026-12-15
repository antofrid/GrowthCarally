import { useState, type FormEvent } from 'react';
import { isDemo, useApp } from '../data/context';
import { DEMO_ADMIN_ID, DEMO_MEMBER_ID } from '../demo/seed';

export function LoginPage() {
  const { signIn, signInDemo, error } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    await signIn(email, password).finally(() => setBusy(false));
  }

  return (
    <div className="login">
      <div className="card login-card">
        <h1>CarAlly <span>Growth</span></h1>
        <p className="muted">Outil interne d’acquisition commerciale. Accès réservé.</p>
        {isDemo ? (
          <>
            <p className="notice">Mode démo : aucune base connectée. Les données sont fictives et restent dans ce navigateur.</p>
            <button className="primary" onClick={() => void signInDemo(DEMO_ADMIN_ID)}>Entrer comme Antonio (admin)</button>
            <button onClick={() => void signInDemo(DEMO_MEMBER_ID)}>Entrer comme second utilisateur</button>
          </>
        ) : (
          <form onSubmit={submit}>
            <label>E-mail<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <label>Mot de passe<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            <button className="primary" disabled={busy}>{busy ? 'Connexion…' : 'Se connecter'}</button>
          </form>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </div>
  );
}
