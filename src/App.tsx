import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes } from 'react-router-dom';
import { AppProvider, isDemo, useApp } from './data/context';
import { LoginPage } from './pages/LoginPage';
import { ProspectsPage } from './pages/ProspectsPage';
import { CompanyPage } from './pages/CompanyPage';
import { SettingsPage } from './pages/SettingsPage';
import { CollectePage } from './pages/CollectePage';
import { CarallyPage } from './pages/CarallyPage';
import { CampagnesPage } from './pages/CampagnesPage';
import { CampaignPage } from './pages/CampaignPage';
import { UnsubscribePage } from './pages/UnsubscribePage';

const SOON = ['Aujourd’hui', 'Carte & tournées', 'Statistiques', 'Bibliothèque'];

function Layout() {
  const { user, signOut } = useApp();
  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Navigation principale">
        <div className="brand">CarAlly <span>Growth</span></div>
        <NavLink to="/prospects">Prospects</NavLink>
        <NavLink to="/collecte">Collecte</NavLink>
        <NavLink to="/carally">CarAlly</NavLink>
        <NavLink to="/campagnes">Campagnes</NavLink>
        {SOON.map((s) => <span key={s} className="soon" title="Prévu dans une prochaine session">{s}</span>)}
        <NavLink to="/parametres">Paramètres</NavLink>
        <div className="sidebar-foot">
          {isDemo && <div className="demo-flag">Mode démo · données fictives</div>}
          <div className="me">{user?.display_name} <small>({user?.role === 'admin' ? 'admin' : 'membre'})</small></div>
          <button className="link" onClick={() => void signOut()}>Se déconnecter</button>
        </div>
      </nav>
      <main className="content"><Outlet /></main>
    </div>
  );
}

function Gate() {
  const { user, loading } = useApp();
  if (loading) return <div className="center">Chargement…</div>;
  if (!user) return <LoginPage />;
  return <Layout />;
}

export function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="desinscription" element={<UnsubscribePage />} />
          <Route element={<Gate />}>
            <Route index element={<Navigate to="/prospects" replace />} />
            <Route path="prospects" element={<ProspectsPage />} />
            <Route path="prospects/:id" element={<CompanyPage />} />
            <Route path="collecte" element={<CollectePage />} />
            <Route path="carally" element={<CarallyPage />} />
            <Route path="campagnes" element={<CampagnesPage />} />
            <Route path="campagnes/:id" element={<CampaignPage />} />
            <Route path="parametres" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/prospects" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
