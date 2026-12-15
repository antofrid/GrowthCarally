import { createClient, processLock, type Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DemoStore } from '../demo/demoStore';
import { DEMO_ADMIN_ID } from '../demo/seed';
import type { DataStore } from './store';
import { SupabaseStore } from './supabaseStore';
import type { AppUser } from './types';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const isDemo = !url || !anonKey;

// processLock (verrou en mémoire) au lieu de navigator.locks : sur Safari iOS, le verrou du navigateur peut rester bloqué
// (onglet restauré, session expirée à rafraîchir) et l'application resterait sur « Chargement… ».
const supabase = isDemo ? null : createClient(url!, anonKey!, { auth: { lock: processLock } });
const START_TIMEOUT_MS = 12_000;
const DEMO_SESSION_KEY = 'carally-growth-demo-user';

interface AuthState {
  store: DataStore;
  user: AppUser | null;
  loading: boolean;
  error: string | null;
  signIn(email: string, password: string): Promise<void>;
  signInDemo(userId: string): Promise<void>;
  signOut(): Promise<void>;
  resetDemo(): void;
}

const Ctx = createContext<AuthState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [demoUserId, setDemoUserId] = useState<string | null>(() => (isDemo ? sessionStorage.getItem(DEMO_SESSION_KEY) : null));

  const store = useMemo<DataStore>(
    () => (isDemo ? new DemoStore(localStorage, () => sessionStorage.getItem(DEMO_SESSION_KEY)) : new SupabaseStore(supabase!)),
    [],
  );

  // Vérifie que le compte connecté figure dans app_users (liste blanche de 2 personnes).
  async function resolveMember(session: Session | null) {
    if (!session) { setUser(null); return; }
    let users: AppUser[];
    try { users = await store.listUsers(); } catch {
      // Réseau ou base injoignable : ne pas déconnecter, proposer de réessayer.
      setError('Base de données injoignable pour le moment. Rechargez la page dans quelques instants.');
      setUser(null);
      return;
    }
    const me = users.find((u) => u.user_id === session.user.id && u.active);
    if (!me) {
      setError('Ce compte n’est pas autorisé à utiliser CarAlly Growth.');
      await supabase!.auth.signOut();
      setUser(null);
    } else setUser(me);
  }

  useEffect(() => {
    if (isDemo) {
      store.listUsers().then((us) => { setUser(us.find((u) => u.user_id === demoUserId) ?? null); setLoading(false); });
      return;
    }
    let done = false;
    const finish = () => { if (!done) { done = true; setLoading(false); } };
    // Filet de sécurité : jamais plus de 12 s sur « Chargement… ».
    const timer = setTimeout(() => {
      if (!done) setError('Le démarrage a pris trop de temps. Reconnectez-vous ou rechargez la page.');
      finish();
    }, START_TIMEOUT_MS);
    supabase!.auth.getSession()
      .then(({ data }) => resolveMember(data.session))
      .catch(() => setError('Session illisible : reconnectez-vous.'))
      .finally(() => { clearTimeout(timer); finish(); });
    const { data: sub } = supabase!.auth.onAuthStateChange((event, session) => {
      // Recommandation Supabase : aucun appel à la base dans ce rappel (risque de blocage), d'où le setTimeout.
      if (event === 'SIGNED_OUT') setUser(null);
      else if (event === 'SIGNED_IN') setTimeout(() => void resolveMember(session), 0);
    });
    return () => { clearTimeout(timer); sub.subscription.unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoUserId]);

  const value: AuthState = {
    store, user, loading, error,
    async signIn(email, password) {
      setError(null);
      const { data, error: err } = await supabase!.auth.signInWithPassword({ email, password });
      if (err) { setError('Identifiants incorrects.'); return; }
      await resolveMember(data.session);
    },
    async signInDemo(userId = DEMO_ADMIN_ID) { sessionStorage.setItem(DEMO_SESSION_KEY, userId); setDemoUserId(userId); },
    async signOut() {
      if (isDemo) { sessionStorage.removeItem(DEMO_SESSION_KEY); setDemoUserId(null); setUser(null); }
      else await supabase!.auth.signOut();
    },
    resetDemo() { if (store instanceof DemoStore) store.reset(); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp hors AppProvider');
  return v;
}

export function useStore() { return useApp().store; }
