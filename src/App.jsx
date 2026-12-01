import { useCallback, useEffect, useMemo, useState } from "react";
import {
  HashRouter as Router,
  Routes,
  Route,
  NavLink,
  Navigate,
  useLocation,
} from "react-router-dom";
import { LogOut, ShieldAlert } from "lucide-react";

import HmiPanel from "./HmiPanel";
import ManagerDashboard from "./ManagerDashboard";
import EcommerceStore from "./pages/EcommerceStore";
import ModulePlaceholder from "./pages/ModulePlaceholder";
import TelemetryDashboard from "./pages/TelemetryDashboard";
import RobotDashboard from "./pages/RobotDashboard";
import AuthScreen from "./components/AuthScreen";
import { login, logout, restoreSession } from "./services/api";
import { PlantRealtimeProvider } from "./context/PlantRealtimeContext";
import { PERMISSIONS } from "./services/permissions";

const ROUTE_ACCESS = {
  "/": PERMISSIONS.telemetryRead,
  "/dashboard": ["MANAGER", "ADMIN"],
  "/mes": ["MANAGER", "ADMIN"],
  "/loja": ["MANAGER", "ADMIN"],
  "/telemetria": PERMISSIONS.telemetryRead,
  "/robo": ["OPERATOR", "ENGINEER", "ADMIN"],
  "/usuarios": ["ADMIN"],
};

const NAV_ITEMS = [
  { to: "/", label: "IHM Operador", roles: ROUTE_ACCESS["/"] },
  { to: "/dashboard", label: "Dashboard Gestor", roles: ROUTE_ACCESS["/dashboard"] },
  { to: "/loja", label: "E-Commerce", roles: ROUTE_ACCESS["/loja"] },
  { to: "/telemetria", label: "Grupo 1 · IoT", roles: ROUTE_ACCESS["/telemetria"] },
  { to: "/robo", label: "Grupo 2 · Robô", roles: ROUTE_ACCESS["/robo"] },
  { to: "/usuarios", label: "Grupo 5 · Segurança", roles: ROUTE_ACCESS["/usuarios"] },
];

function AccessDenied({ role, required }) {
  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-950">
      <div className="flex items-center gap-3"><ShieldAlert className="h-6 w-6" /><h2 className="text-xl font-bold">Acesso não autorizado</h2></div>
      <p className="mt-2 text-sm">Seu perfil ({role || "não identificado"}) não possui permissão para este módulo.</p>
      <p className="mt-1 text-xs text-amber-800">Perfis permitidos: {required.join(", ")}</p>
    </section>
  );
}

function RoleRoute({ path, user, children }) {
  const role = String(user?.role || "").toUpperCase();
  const allowed = ROUTE_ACCESS[path] || [];
  return allowed.includes(role) ? children : <AccessDenied role={role} required={allowed} />;
}

function Layout({ children, user, onLogout }) {
  const role = String(user?.role || "").toUpperCase();
  const linkClass = ({ isActive }) =>
    `whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
      isActive ? "bg-blue-600 text-white shadow-sm" : "text-slate-600 hover:bg-blue-50 hover:text-blue-700"
    }`;
  const displayName = user?.username || user?.usuario || user?.name || "Usuário";

  return (
    <div className="min-h-screen bg-slate-100 font-sans text-slate-800">
      <header className="border-b border-slate-200 bg-white shadow-sm">
        <nav className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 font-bold text-white">N2</div>
              <div><h1 className="text-xl font-bold text-slate-800">Planta N2 - SMART 4.0</h1><p className="text-xs text-slate-500">IHM Web · Grupo 4</p></div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right"><p className="text-sm font-semibold text-slate-700">{displayName}</p><p className="text-xs text-slate-500">{role || "PERFIL NÃO INFORMADO"}</p></div>
              <button type="button" onClick={onLogout} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"><LogOut className="h-4 w-4" />Sair</button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {NAV_ITEMS.filter((item) => item.roles.includes(role)).map((item) => <NavLink key={item.to} to={item.to} end={item.to === "/"} className={linkClass}>{item.label}</NavLink>)}
          </div>
        </nav>
      </header>
      <main className="mx-auto max-w-7xl p-4 md:p-6">{children}</main>
      <footer className="py-5 text-center text-xs text-slate-500">Planta N2 · SMART 4.0 · Sprint 3 · Grupo 4</footer>
    </div>
  );
}

function AppContent() {
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const location = useLocation();

  useEffect(() => {
    let active = true;
    restoreSession()
      .then((restoredUser) => { if (active) setUser(restoredUser); })
      .catch(() => { if (active) setUser(null); })
      .finally(() => { if (active) setCheckingSession(false); });

    const handleExpired = () => setUser(null);
    window.addEventListener("smart40:session-expired", handleExpired);
    return () => {
      active = false;
      window.removeEventListener("smart40:session-expired", handleExpired);
    };
  }, []);

  const handleLogin = useCallback(async (username, password) => {
    const authenticatedUser = await login(username, password);
    setUser(authenticatedUser);
  }, []);

  const handleLogout = useCallback(async () => {
    // Tira o usuário da interface imediatamente; a revogação remota é tentada
    // pelo serviço de autenticação e a limpeza local ocorre mesmo em caso de falha.
    setUser(null);
    await logout();
  }, []);

  const role = String(user?.role || "").toUpperCase();
  const defaultRoute = useMemo(() => {
    if (ROUTE_ACCESS[location.pathname]?.includes(role)) return location.pathname;
    if (role === "MANAGER") return "/dashboard";
    return "/";
  }, [location.pathname, role]);

  if (checkingSession) return <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm font-medium text-slate-300">Verificando sessão...</div>;
  if (!user) return <AuthScreen onLogin={handleLogin} />;

  return (
    <PlantRealtimeProvider user={user}>
      <Layout user={user} onLogout={handleLogout}>
        <Routes>
          <Route path="/" element={role === "MANAGER" ? <Navigate to="/dashboard" replace /> : <RoleRoute path="/" user={user}><HmiPanel user={user} /></RoleRoute>} />
          <Route path="/dashboard" element={<RoleRoute path="/dashboard" user={user}><ManagerDashboard user={user} /></RoleRoute>} />
          <Route path="/mes" element={<RoleRoute path="/mes" user={user}><ManagerDashboard user={user} /></RoleRoute>} />
          <Route path="/loja" element={<RoleRoute path="/loja" user={user}><EcommerceStore user={user} /></RoleRoute>} />
          <Route path="/telemetria" element={<RoleRoute path="/telemetria" user={user}><TelemetryDashboard user={user} /></RoleRoute>} />
          <Route path="/robo" element={<RoleRoute path="/robo" user={user}><RobotDashboard user={user} /></RoleRoute>} />
          <Route path="/usuarios" element={<RoleRoute path="/usuarios" user={user}><ModulePlaceholder title="Autenticação e permissões" group="Grupo 5 · Segurança" /></RoleRoute>} />
          <Route path="*" element={<Navigate to={defaultRoute} replace />} />
        </Routes>
      </Layout>
    </PlantRealtimeProvider>
  );
}

export default function App() {
  return <Router><AppContent /></Router>;
}
