import { useCallback, useEffect, useState } from "react";
import { Activity, CircleAlert, Clock3, Cpu, Gauge, RefreshCw, Wifi, WifiOff } from "lucide-react";
import { apiFetch } from "../services/api";
import { usePlantRealtime } from "../context/PlantRealtimeContext";
import BeltTelemetryChart from "../components/BeltTelemetryChart";

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("pt-BR");
}

function Metric({ label, value, icon: Icon, description }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <span className="rounded-xl bg-blue-50 p-2 text-blue-600"><Icon className="h-5 w-5" /></span>
      </div>
      <p className="mt-3 break-words text-2xl font-bold text-slate-900">{value}</p>
      {description && <p className="mt-1 text-xs text-slate-400">{description}</p>}
    </article>
  );
}

function StatusPill({ online, label }) {
  const style = online === true
    ? "bg-emerald-50 text-emerald-700"
    : online === false
      ? "bg-amber-50 text-amber-700"
      : "bg-slate-100 text-slate-600";
  return <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${style}`}>
    {online === true ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}{label}
  </span>;
}

export default function TelemetryDashboard() {
  const {
    telemetry,
    connectionStatus,
    lastUpdate,
    lastRestUpdate,
    lastMessage,
    restAvailable,
    physicalEmergency,
    refreshRestTelemetry,
  } = usePlantRealtime();
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [historyUpdatedAt, setHistoryUpdatedAt] = useState(null);

  const loadHistory = useCallback(async () => {
    setHistoryError("");
    try {
      const response = await apiFetch("/api/v1/telemetry/history?minutes=60&limit=100");
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail = payload?.detail || payload?.message || payload?.error;
        throw new Error(typeof detail === "string" ? detail : `Histórico da borda respondeu HTTP ${response.status}.`);
      }
      const records = Array.isArray(payload)
        ? payload
        : payload?.items || payload?.history || payload?.records || payload?.data || [];
      setHistory(Array.isArray(records) ? records : []);
      setHistoryUpdatedAt(new Date());
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "Não foi possível carregar o histórico da borda.");
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.allSettled([refreshRestTelemetry(), loadHistory()]);
  }, [refreshRestTelemetry, loadHistory]);

  useEffect(() => {
    const first = window.setTimeout(loadHistory, 0);
    const timer = window.setInterval(loadHistory, 30000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [loadHistory]);

  const status = asObject(telemetry);
  const buttons = asObject(status.buttons);
  const stations = Object.keys(asObject(status.stations)).length ? asObject(status.stations) : asObject(status.estacoes);
  const presence = asObject(status.presence);
  const edgeOnline = typeof status.edge_online === "boolean" ? status.edge_online : null;
  const wsOnline = connectionStatus === "online";
  const machineState = status.machine_state || status.system_status || (telemetry ? "SEM STATUS" : "SEM DADOS");
  const beltRunning = status.belt_running ?? status.esteira?.motorLigado;
  const conveyorSpeed = status.conveyor_speed_m_s ?? status.esteira?.speed ?? status.esteira?.velocidade;

  return (
    <div className="space-y-6">
      <header className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-blue-600">Grupo 1 · IoT / Borda</p>
          <h2 className="mt-1 text-2xl font-bold text-slate-900">Telemetria da Planta N2</h2>
          <p className="mt-1 text-sm text-slate-500">O mesmo estado compartilhado pela IHM, com histórico consultado pela API REST.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <StatusPill online={edgeOnline} label={edgeOnline === true ? "Borda online" : edgeOnline === false ? "Borda desconectada" : "Borda sem status"} />
          <StatusPill online={wsOnline} label={wsOnline ? "WebSocket conectado" : connectionStatus === "auth_error" ? "WebSocket · erro 4001" : "WebSocket indisponível"} />
          <button type="button" onClick={refreshAll} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </button>
        </div>
      </header>

      {physicalEmergency && <div role="alert" className="flex items-start gap-3 rounded-xl border-2 border-rose-300 bg-rose-50 p-4 text-sm font-semibold text-rose-900"><CircleAlert className="h-5 w-5 shrink-0" />Emergência física identificada na telemetria. Os comandos de software permanecem bloqueados; siga o procedimento físico da bancada.</div>}

      {!restAvailable && <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><CircleAlert className="mt-0.5 h-5 w-5 shrink-0" /><div><strong>Consulta REST indisponível:</strong> {lastMessage || "Aguardando resposta do serviço IoT."} O painel preserva o último estado válido em memória/sessão.</div></div>}
      {historyError && <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><CircleAlert className="mt-0.5 h-5 w-5 shrink-0" /><div><strong>Histórico:</strong> {historyError}</div></div>}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Estado da máquina" value={machineState} icon={Activity} description={status?.system_status ? `Sistema: ${status.system_status}` : "Estado mais recente recebido"} />
        <Metric label="Esteira" value={beltRunning === true ? "Ligada" : beltRunning === false ? "Desligada" : "—"} icon={Gauge} description={conveyorSpeed != null ? `${conveyorSpeed} m/s` : "Velocidade não informada"} />
        <Metric label="Atraso da telemetria" value={status?.age_seconds != null ? `${Number(status.age_seconds).toFixed(1)} s` : "—"} icon={Clock3} description="Idade do último pacote recebido pela borda" />
        <Metric label="Identificação da máquina" value={status?.machine_id || "SMART-40-PLANTA-N2"} icon={Cpu} description={status?.timestamp ? `Pacote: ${formatDate(status.timestamp)}` : "Identificação do projeto"} />
      </section>

      <BeltTelemetryChart records={history} updatedAt={historyUpdatedAt} compact />

      <section className="grid gap-6 xl:grid-cols-2">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-lg font-bold text-slate-900">Estações da planta</h3>
          <p className="mb-4 mt-1 text-sm text-slate-500">Condição informada pelo serviço IoT / Node-RED.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries(stations).length ? Object.entries(stations).map(([name, station]) => {
              const stationStatus = typeof station === "string"
                ? station
                : station?.status || ((station?.esteira1 === true || station?.esteira2 === true || station?.motorLigado === true) ? "OPERANDO" : "SEM STATUS");
              const normalized = String(stationStatus).toUpperCase();
              const isEmergency = ["EMERGENCIA", "EMERGENCY", "EMERGENCY_STOP"].includes(normalized);
              const isRunning = ["OPERANDO", "RUNNING", "ON"].includes(normalized);
              return (
                <div key={name} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-4">
                  <span className="font-medium capitalize text-slate-700">{name}</span>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${isEmergency ? "bg-rose-100 text-rose-700" : isRunning ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>{stationStatus}</span>
                </div>
              );
            }) : <p className="text-sm text-slate-400">Nenhuma estação disponível no último pacote.</p>}
          </div>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-lg font-bold text-slate-900">Entradas e botões</h3>
          <p className="mb-4 mt-1 text-sm text-slate-500">Sinais digitais reportados pelo equipamento.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries(buttons).map(([name, active]) => (
              <div key={name} className="flex items-center justify-between rounded-xl bg-slate-50 p-4">
                <span className="text-sm text-slate-700">{name.replaceAll("_", " ")}</span>
                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${active ? "bg-rose-100 text-rose-700" : "bg-slate-200 text-slate-600"}`}>{active ? "ATIVO" : "INATIVO"}</span>
              </div>
            ))}
            {Object.entries(presence).map(([name, value]) => (
              <div key={name} className="flex items-center justify-between rounded-xl bg-slate-50 p-4">
                <span className="text-sm text-slate-700">Presença · {name.replaceAll("_", " ")}</span>
                <span className="max-w-[55%] truncate text-xs font-semibold text-slate-600">{typeof value === "object" ? JSON.stringify(value) : String(value)}</span>
              </div>
            ))}
            {!Object.keys(buttons).length && !Object.keys(presence).length && <p className="text-sm text-slate-400">Nenhum sinal de entrada disponível.</p>}
          </div>
        </article>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-2 border-b border-slate-100 p-5 sm:flex-row sm:items-center">
          <div><h3 className="text-lg font-bold text-slate-900">Histórico de telemetria</h3><p className="text-sm text-slate-500">Últimos 60 minutos · até 100 registros</p></div>
          <span className="text-xs text-slate-400">Última consulta: {historyUpdatedAt ? historyUpdatedAt.toLocaleTimeString("pt-BR") : "—"}</span>
        </div>
        {history.length ? (
          <div className="overflow-x-auto"><table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-5 py-3">Data/hora</th><th className="px-5 py-3">Máquina</th><th className="px-5 py-3">Estado</th><th className="px-5 py-3">Esteira</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{history.slice(0, 100).map((record, index) => <tr key={record.id || record.timestamp || index}><td className="whitespace-nowrap px-5 py-3 text-slate-600">{formatDate(record.timestamp || record.created_at)}</td><td className="px-5 py-3 text-slate-600">{record.machine_id || status?.machine_id || "—"}</td><td className="px-5 py-3 font-medium text-slate-700">{record.machine_state || record.system_status || "—"}</td><td className="px-5 py-3 text-slate-600">{record.belt_running === true ? "Ligada" : record.belt_running === false ? "Desligada" : "—"}</td></tr>)}</tbody>
          </table></div>
        ) : <p className="p-6 text-sm text-slate-400">{loading ? "Carregando histórico..." : "Ainda não há registros disponíveis."}</p>}
      </section>

      <p className="text-right text-xs text-slate-400">Telemetria atual: WebSocket com fallback REST a cada 5 segundos · Histórico: REST a cada 30 segundos · Último pacote: {formatDate(lastUpdate || lastRestUpdate)}</p>
    </div>
  );
}
