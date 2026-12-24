import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import LoginPage from './pages/LoginPage';
import SelectLotteryDraw from './pages/SelectLotteryDraw';
import PlaceBetPage from './pages/PlaceBetPage';

import AciertosPage from './pages/AciertosPage';
import HorariosPage from './pages/HorariosPage';
import DashboardPage from './pages/DashboardPage';
import ScrapeExtractsPage from './pages/ScrapeExtractsPage';
import ManualExtractPage from './pages/ManualExtractPage';
import CashRegisterPage from './pages/CashRegisterPage';
import ScraperDashboardPage from './pages/ScraperDashboardPage';
import UsersPage from './pages/UsersPage';
import ComisionesPage from './pages/ComisionesPage';
import MiComisionPage from './pages/MiComisionPage';
import LimitsPage from './pages/LimitsPage';
import SuperPanelPage from './pages/SuperPanelPage';
import Layout from './components/layout/Layout';
import TermsModal from './components/TermsModal';
import { isTucumanDirectUser } from './utils/tucumanDirectUser';

function ProtectedRoute({ children, roles, allowInFreePartial = false }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="flex items-center justify-center min-h-screen text-white">Cargando...</div>;
  if (!user) return <Navigate to="/login" />;
  const userRoles = Array.isArray(user.roles) ? user.roles : [];
  const isFreePartial = user?.free_quota?.limit_reached === true;
  if (isFreePartial && !allowInFreePartial) {
    return <Navigate to="/dashboard" replace />;
  }
  if (roles && !roles.some((r) => userRoles.includes(r))) {
    return <Navigate to={isFreePartial ? '/dashboard' : isTucumanDirectUser(user) ? '/bet' : '/'} replace />;
  }
  return children;
}

function HomeRoute() {
  const { user } = useAuth();
  if (user?.free_quota?.limit_reached === true) {
    return <Navigate to="/dashboard" replace />;
  }
  if (isTucumanDirectUser(user)) {
    return <Navigate to="/bet" replace />;
  }
  return <SelectLotteryDraw />;
}

export default function App() {
  return (
    <div className="min-h-screen bg-gray-900 bg-gradient-to-br from-gray-900 via-indigo-950 to-gray-900">
      <TermsModal />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<Layout />}>
          <Route path="/" element={<ProtectedRoute><HomeRoute /></ProtectedRoute>} />
          <Route path="/bet" element={<ProtectedRoute><PlaceBetPage /></ProtectedRoute>} />

          <Route path="/horarios" element={<ProtectedRoute roles={['super_admin']}><HorariosPage /></ProtectedRoute>} />
          <Route path="/aciertos" element={<ProtectedRoute allowInFreePartial><AciertosPage /></ProtectedRoute>} />
          <Route path="/dashboard" element={<ProtectedRoute roles={['admin', 'super_admin', 'usuario']} allowInFreePartial><DashboardPage /></ProtectedRoute>} />
          <Route path="/extracts/scrape" element={<ProtectedRoute roles={['admin', 'super_admin', 'usuario']} allowInFreePartial><ScrapeExtractsPage /></ProtectedRoute>} />
          <Route path="/extracts/manual" element={<ProtectedRoute roles={['super_admin']}><ManualExtractPage /></ProtectedRoute>} />
          <Route path="/cash-register" element={<ProtectedRoute roles={['admin', 'super_admin']}><CashRegisterPage /></ProtectedRoute>} />
          <Route path="/users" element={<ProtectedRoute roles={['admin', 'super_admin']}><UsersPage /></ProtectedRoute>} />
          <Route path="/topes" element={<ProtectedRoute roles={['admin', 'super_admin']}><LimitsPage /></ProtectedRoute>} />
          <Route path="/comisiones" element={<ProtectedRoute roles={['admin', 'super_admin']} allowInFreePartial><ComisionesPage /></ProtectedRoute>} />
          <Route path="/comision" element={<ProtectedRoute roles={['usuario']} allowInFreePartial><MiComisionPage /></ProtectedRoute>} />
          <Route path="/super-panel" element={<ProtectedRoute roles={['super_admin']}><SuperPanelPage /></ProtectedRoute>} />
          <Route path="/scraper-dashboard/:path?" element={<ProtectedRoute roles={['super_admin']}><ScraperDashboardPage /></ProtectedRoute>} />
        </Route>
      </Routes>
    </div>
  );
}
