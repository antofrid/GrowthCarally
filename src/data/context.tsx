import { createClient, type Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DemoStore } from '../demo/demoStore';
import { DEMO_ADMIN_ID } from '../demo/seed';
import type { DataStore } from './store';
import { SupabaseStore } from './supabaseStore';
import type { AppUser } from './types';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const isDemo = !url || !anonKey;

const supabase = isDemo ? null : createClient(url!, anonKey!);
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
    const users = await store.listUsers().catch(() => [] as AppUser[]);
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
    supabase!.auth.getSession().then(({ data }) => resolveMember(data.session).finally(() => setLoading(false)));
    const { data: sub } = supabase!.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') setUser(null);
      else if (event === 'SIGNED_IN') void resolveMember(session);
    });
    return () => sub.subscription.unsubscribe();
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
