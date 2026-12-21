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
};

const NAV_ITEMS = [
  { to: "/", label: "IHM Operador", roles: ROUTE_ACCESS["/"] },
  { to: "/dashboard", label: "Dashboard Gestor", roles: ROUTE_ACCESS["/dashboard"] },
  { to: "/loja", label: "E-Commerce", roles: ROUTE_ACCESS["/loja"] },
  { to: "/telemetria", label: "Grupo 1 · IoT", roles: ROUTE_ACCESS["/telemetria"] },
  { to: "/robo", label: "Grupo 2 · Robô", roles: ROUTE_ACCESS["/robo"] },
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
    `whitespace-nowrap rounded-r-lg border-l-4 px-4 py-3 text-sm font-semibold transition-colors ${
      isActive ? "border-sky-400 bg-blue-600/30 text-white" : "border-transparent text-slate-300 hover:bg-white/5 hover:text-white"
    }`;
  const displayName = user?.username || user?.usuario || user?.name || "Usuário";

  return (
    <div className="min-h-screen bg-slate-100 font-sans text-slate-800 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <header className="flex flex-col gap-4 border-r border-white/10 bg-[#040b18] p-4 text-white lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-blue-600 font-bold text-white shadow-lg shadow-blue-600/40">N2</div>
          <div><h1 className="text-base font-bold">Planta N2 - SMART 4.0</h1><p className="text-xs text-slate-400">IHM Web · Grupo 4</p></div>
        </div>
        <nav className="flex gap-1 overflow-x-auto lg:mt-4 lg:flex-col">
          {NAV_ITEMS.filter((item) => item.roles.includes(role)).map((item) => <NavLink key={item.to} to={item.to} end={item.to === "/"} className={linkClass}>{item.label}</NavLink>)}
        </nav>
        <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-4 lg:mt-auto">
          <div className="min-w-0"><p className="truncate text-sm font-semibold">{displayName}</p><p className="text-xs text-slate-400">{role || "PERFIL NÃO INFORMADO"}</p></div>
          <button type="button" onClick={onLogout} className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-3 py-2 text-sm font-semibold hover:bg-white/10"><LogOut className="h-4 w-4" />Sair</button>
        </div>
      </header>
      <div className="flex min-w-0 flex-col">
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-8">{children}</main>
        <footer className="py-5 text-center text-xs text-slate-500">Planta N2 · SMART 4.0 · Sprint 3 · Grupo 4</footer>
      </div>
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
          <Route path="*" element={<Navigate to={defaultRoute} replace />} />
        </Routes>
      </Layout>
    </PlantRealtimeProvider>
  );
}

export default function App() {
  return <Router><AppContent /></Router>;
}
