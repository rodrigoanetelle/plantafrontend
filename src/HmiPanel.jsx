import { Activity, AlertOctagon, Bot, Clock3, Gauge, Grip, Power, RefreshCw, RotateCcw, ShieldAlert, Wifi, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { can } from "./services/permissions";
import { apiFetch } from "./services/api";
import { usePlantRealtime } from "./context/PlantRealtimeContext";

const COBOT_CACHE_KEY = "smart40_cobot_last_state";

function readCobotSnapshot() {
  try {
    const cached = JSON.parse(window.sessionStorage.getItem(COBOT_CACHE_KEY) || "{}");
    return cached?.snapshot || null;
  } catch {
    return null;
  }
}

const STATIONS = [
  ["estoque", "Estoque"],
  ["processo", "Processo"],
  ["montagem", "Montagem"],
  ["expedicao", "Expedição"],
];

function getStationStatus(station, emergency) {
  if (emergency) return "EMERGENCIA";
  if (typeof station === "string") return station.toUpperCase();
  if (station?.status) return String(station.status).toUpperCase();
  if (station?.esteira1 === true || station?.esteira2 === true || station?.motorLigado === true) return "OPERANDO";
  return "SEM DADOS";
}

function StatusPill({ status }) {
  const styles = {
    OPERANDO: "bg-emerald-100 text-emerald-800",
    AGUARDANDO: "bg-amber-100 text-amber-800",
    EMERGENCIA: "bg-rose-100 text-rose-800",
  };
  return <span className={`rounded-full px-3 py-1 text-xs font-bold ${styles[status] || "bg-slate-100 text-slate-600"}`}>{status}</span>;
}

function MetricCard({ label, value, note, icon: Icon }) {
  return (
    <article className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
      <div className="flex items-center justify-between gap-3 text-slate-400"><span className="text-xs font-semibold uppercase tracking-wide">{label}</span><Icon className="h-4 w-4" /></div>
      <p className="mt-2 text-2xl font-bold text-white">{value}</p>
      {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
    </article>
  );
}

export default function HmiPanel({ user }) {
  const {
    telemetry,
    connectionStatus,
    lastUpdate,
    lastRestUpdate,
    lastMessage,
    lastAck,
    pendingCommand,
    backoffMs,
    restAvailable,
    physicalEmergency,
    refreshRestTelemetry,
    sendCommand,
    canReadTelemetry,
    hasBrokerToken,
    setBrokerToken,
  } = usePlantRealtime();
  const [tokenDraft, setTokenDraft] = useState("");

  const role = String(user?.role || "").toUpperCase();
  const canReadCobot = ["OPERATOR", "ENGINEER", "ADMIN"].includes(role);
  const [cobotSnapshot, setCobotSnapshot] = useState(readCobotSnapshot);
  const [cobotOnline, setCobotOnline] = useState(false);
  const [cobotLastUpdate, setCobotLastUpdate] = useState(null);

  useEffect(() => {
    if (!canReadCobot) return undefined;
    let active = true;
    const loadCobotSnapshot = async () => {
      try {
        const response = await apiFetch("/api/v1/cobot/status?simulate=true");
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(`Gêmeo digital respondeu HTTP ${response.status}.`);
        const result = payload?.data || payload;
        if (!active || !result || typeof result !== "object") return;
        setCobotSnapshot(result);
        setCobotOnline(true);
        setCobotLastUpdate(new Date());
        try {
          const cached = JSON.parse(window.sessionStorage.getItem(COBOT_CACHE_KEY) || "{}");
          window.sessionStorage.setItem(COBOT_CACHE_KEY, JSON.stringify({ ...cached, snapshot: result }));
        } catch {
          // O estado segue disponível em memória até a tela ser fechada.
        }
      } catch {
        if (active) setCobotOnline(false);
      }
    };
    loadCobotSnapshot();
    const timer = window.setInterval(loadCobotSnapshot, 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [canReadCobot]);

  const stations = telemetry?.estacoes || telemetry?.stations || {};
  const beltRunning = telemetry?.esteira?.motorLigado ?? telemetry?.belt_running ?? telemetry?.isRunning ?? telemetry?.start_btn;
  const beltSpeed = telemetry?.esteira?.velocidade ?? telemetry?.esteira?.speed ?? telemetry?.belt_speed ?? telemetry?.conveyor_speed_m_s ?? telemetry?.speed;
  const currentOrder = telemetry?.pedidoAtual || telemetry?.current_order || null;
  // A pose/juntas/garra exibidas aqui vêm do serviço do Grupo 2. O flow do Grupo 1
  // ainda contém valores padrão para robô/garra quando essas tags não existem na borda.
  const robot = canReadCobot ? (cobotSnapshot || {}) : {};
  const robotPose = robot?.tcp_pose_m || {};
  const joints = robot?.joints_position_deg || [];
  const gripperState = robot?.gripper?.state || (robot?.gripper?.is_closed === true ? "FECHADA" : robot?.gripper?.is_closed === false ? "ABERTA" : "—");
  const edgeLabel = telemetry?.edge_online === true ? "BORDA ONLINE" : telemetry?.edge_online === false ? "BORDA DESCONECTADA" : "BORDA SEM STATUS";
  const connectionLabel = {
    online: "WEBSOCKET ONLINE",
    connecting: "CONECTANDO",
    offline: "OFFLINE · FALLBACK REST",
    fallback: "MODO DEGRADADO · REST",
    auth_error: "TOKEN WS INVÁLIDO",
    token_required: "INFORME O TOKEN DO BROKER",
    pending: "AGUARDANDO CONFIGURAÇÃO",
  }[connectionStatus] || connectionStatus.toUpperCase();
  const connectionStyle = connectionStatus === "online"
    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
    : connectionStatus === "auth_error"
      ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
      : "border-amber-500/40 bg-amber-500/10 text-amber-300";
  const isWsOnline = connectionStatus === "online";
  const canOperate = can(role, "plantCommand");
  const canSendCommands = isWsOnline && !physicalEmergency && telemetry?.edge_online !== false && canOperate;

  return (
    <div className="space-y-6">
      <header className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 p-6 text-white shadow-xl">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-300">Grupo 4 · IHM Web</p>
            <h2 className="mt-2 flex items-center gap-3 text-2xl font-bold"><Activity className="h-7 w-7 text-blue-300" />Painel de operação da Planta N2</h2>
            <p className="mt-2 max-w-2xl text-sm text-slate-400">Gêmeo digital da planta, telemetria de borda e comandos da botoeira virtual.</p>
          </div>
          <div className={`inline-flex items-center gap-2 self-start rounded-full border px-3 py-2 text-xs font-bold ${connectionStyle}`}>
            {isWsOnline ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}{connectionLabel}
          </div>
        </div>

        {physicalEmergency && (
          <div role="alert" className="mt-5 flex items-start gap-3 rounded-xl border-2 border-rose-500 bg-rose-950 px-4 py-4 text-rose-100 animate-pulse">
            <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0" />
            <div><p className="font-extrabold uppercase tracking-wide">Emergência física ativa</p><p className="mt-1 text-sm">A emergência física e os intertravamentos locais prevalecem. Os comandos remotos estão bloqueados até a liberação física da condição.</p></div>
          </div>
        )}

        {(connectionStatus === "token_required" || connectionStatus === "auth_error") && (
          <form
            onSubmit={(event) => { event.preventDefault(); setBrokerToken(tokenDraft); setTokenDraft(""); }}
            className="mt-5 rounded-xl border border-sky-500/30 bg-sky-500/10 p-4 text-sm text-sky-100"
          >
            <p className="font-semibold">{connectionStatus === "auth_error" ? "O serviço do Grupo 1 exige ou recusou o token (código 4001)" : "Autenticação do WebSocket"}</p>
            <p className="mt-1 text-sky-100/80">A primeira conexão é tentada sem token, pois o Grupo 1 informa que ele só é necessário quando WS_TOKEN está ativo. Se o serviço exigir autenticação, informe aqui o token fornecido pelo grupo; ele fica apenas nesta sessão do navegador.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <input type="password" autoComplete="off" value={tokenDraft} onChange={(event) => setTokenDraft(event.target.value)} placeholder="token do broker" aria-label="Token do broker WebSocket" className="min-w-56 flex-1 rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-white" />
              <button type="submit" disabled={!tokenDraft.trim()} className="rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-500 disabled:opacity-40">Conectar com token</button>
              {hasBrokerToken && <button type="button" onClick={() => { setBrokerToken(""); setTokenDraft(""); }} className="rounded-lg border border-sky-200/30 px-4 py-2 font-semibold text-sky-100 hover:bg-sky-500/10">Tentar sem token</button>}
            </div>
          </form>
        )}

        {!isWsOnline && (
          <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
            <p className="font-semibold">{canReadTelemetry ? "Modo degradado: consulta REST" : "Telemetria em tempo real indisponível"}</p>
            <p className="mt-1 text-amber-100/80">{lastMessage}</p>
            <p className="mt-2 text-xs text-amber-200/70">Nova tentativa WebSocket em: {connectionStatus === "auth_error" ? "aguardando correção do token" : `${Math.round(backoffMs / 1000)} s`} · REST: {!canReadTelemetry ? "sem permissão para este perfil" : restAvailable ? "disponível" : "indisponível"}{hasBrokerToken ? " · token informado" : " · token opcional (somente se WS_TOKEN estiver ativo)"}</p>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5"><Clock3 className="h-3.5 w-3.5" />Último estado: {lastUpdate ? lastUpdate.toLocaleTimeString("pt-BR") : "ainda não recebido"}</span>
          <span>Última consulta REST: {lastRestUpdate ? lastRestUpdate.toLocaleTimeString("pt-BR") : "—"}</span>
          <span>Máquina: {telemetry?.machine_id || "SMART-40-PLANTA-N2"}</span>
          <button type="button" onClick={refreshRestTelemetry} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 font-semibold text-slate-200 hover:bg-slate-800"><RefreshCw className="h-3.5 w-3.5" />Atualizar REST</button>
        </div>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <MetricCard label="Estado geral" value={physicalEmergency ? "EMERGÊNCIA" : telemetry?.machine_state || telemetry?.system_status || (telemetry ? "SEM STATUS" : "SEM DADOS")} note={telemetry?.age_seconds != null ? `Idade da telemetria: ${Number(telemetry.age_seconds).toFixed(1)} s` : "Estado mais recente recebido"} icon={Activity} />
        <MetricCard label="Borda IoT" value={edgeLabel} note={telemetry?.edge_online === false ? "Último status informa perda de comunicação da borda" : "Conectividade reportada pelo iot-service"} icon={telemetry?.edge_online === true ? Wifi : WifiOff} />
        <MetricCard label="Esteira" value={beltRunning === true ? "LIGADA" : beltRunning === false ? "DESLIGADA" : "SEM DADO"} note={beltSpeed != null ? `Velocidade: ${beltSpeed} m/s` : "Velocidade não informada pelo CLP"} icon={Gauge} />
        <MetricCard label="Robô UR3e" value={robot?.robot_mode || robot?.status || "SEM DADOS"} note={cobotOnline ? "Gêmeo digital Grupo 2 · atualizado" : "Último snapshot do Grupo 2 ou aguardando serviço"} icon={Bot} />
        <MetricCard label="Garra" value={gripperState} note={cobotOnline ? "Estado informado pelo gêmeo digital" : "Aguardando serviço do Grupo 2"} icon={Grip} />
        <MetricCard label="Pedido atual" value={(typeof currentOrder === "string" ? currentOrder : currentOrder?.trackingCode || currentOrder?.order_number || currentOrder?.id) || "SEM PEDIDO"} note={currentOrder?.status || currentOrder?.componentId || "Aguardando pedido do sistema de borda"} icon={Power} />
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <article className="rounded-2xl border border-slate-800 bg-slate-900 p-5 text-white shadow-lg">
          <div className="mb-4 flex items-center justify-between"><div><h3 className="text-lg font-bold">Robô colaborativo UR3e</h3><p className="text-sm text-slate-400">Telemetria do gêmeo digital do Grupo 2.</p></div><Bot className="h-5 w-5 text-blue-300" /></div>
          <div className="grid grid-cols-3 gap-3">
            {["x", "y", "z"].map((axis) => <div key={axis} className="rounded-xl bg-slate-950 p-3"><p className="text-xs uppercase text-slate-500">TCP {axis}</p><p className="mt-1 text-lg font-bold">{robotPose?.[axis] != null ? `${robotPose[axis]} m` : "—"}</p></div>)}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {Array.from({ length: 6 }, (_, index) => <div key={index} className="rounded-lg border border-slate-800 p-3"><p className="text-xs text-slate-500">Junta {index + 1}</p><p className="mt-1 font-semibold">{joints?.[index] ?? "—"}{joints?.[index] != null ? "°" : ""}</p></div>)}
          </div>
          <p className="mt-4 text-xs text-slate-500">Fonte: serviço do Grupo 2 · {robot?.telemetry_source || "gêmeo digital"} · {cobotOnline ? `atualizado ${cobotLastUpdate?.toLocaleTimeString("pt-BR") || "agora"}` : "último snapshot preservado / aguardando conexão"}. Consulte a rota Robô para comandos e rotinas.</p>
        </article>

        <article className="rounded-2xl border border-slate-800 bg-slate-900 p-5 text-white shadow-lg">
          <div className="mb-4 flex items-center justify-between"><div><h3 className="text-lg font-bold">Botoeira virtual</h3><p className="text-sm text-slate-400">Comandos enviados pelo WebSocket do Grupo 1.</p></div><Power className="h-5 w-5 text-blue-300" /></div>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" disabled={!canSendCommands || Boolean(pendingCommand)} onClick={() => sendCommand("START")} className="flex flex-col items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 font-bold text-emerald-300 hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-40"><Power className="h-7 w-7" />START</button>
            <button type="button" disabled={!canSendCommands || Boolean(pendingCommand)} onClick={() => sendCommand("STOP")} className="flex flex-col items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-5 font-bold text-amber-300 hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-40"><span className="h-7 w-7 rounded-md border-4 border-current" />STOP</button>
            <button type="button" disabled={!canSendCommands || Boolean(pendingCommand)} onClick={() => sendCommand("RESET")} className="flex flex-col items-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 p-5 font-bold text-sky-300 hover:bg-sky-500/20 disabled:cursor-not-allowed disabled:opacity-40"><RotateCcw className="h-7 w-7" />RESET</button>
            <button type="button" disabled={!canOperate || !isWsOnline || Boolean(pendingCommand) || physicalEmergency || telemetry?.edge_online === false} onClick={() => sendCommand("EMERGENCY_STOP")} className="flex flex-col items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-5 font-bold text-rose-300 hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-40"><AlertOctagon className="h-7 w-7" />EMERGENCY STOP</button>
          </div>
          <div className="mt-4 rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-slate-300" role="status">
            {pendingCommand ? `Aguardando ACK do comando ${pendingCommand.action}...` : lastAck ? `Último ACK: ${lastAck.acao} · ${lastAck.aceito ? "ACEITO" : String(lastAck.modo || lastAck.mode || "").toUpperCase() === "CLP" ? "CLP SOMENTE LEITURA · NÃO EXECUTADO" : "RECUSADO"}${lastAck.motivo ? ` · ${lastAck.motivo}` : ""}` : !canOperate ? "Seu perfil não possui permissão de comando operacional (RBAC)." : lastMessage}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-amber-300">O serviço do Grupo 1 diferencia demonstração local, SIMULADOR e modo CLP. Em CLP, o fluxo é somente leitura e o ACK pode vir com aceito=false sem escrita na bancada. A IHM nunca substitui a botoeira física ou os intertravamentos.</p>
        </article>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-lg">
        <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div><h3 className="text-lg font-bold text-white">Estações da planta</h3><p className="mt-1 text-sm text-slate-400">Estados de operação publicados pelo fluxo de borda.</p></div>
          <p className="text-xs text-slate-500">OPERANDO · AGUARDANDO · EMERGÊNCIA</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {STATIONS.map(([key, label]) => {
            const stationStatus = getStationStatus(stations[key], physicalEmergency);
            const station = stations[key];
            const magazine = typeof station === "object" ? station?.magazine : undefined;
            return (
              <article key={key} className="rounded-xl border border-slate-700 bg-slate-950 p-4">
                <div className="flex items-center justify-between gap-2"><p className="font-bold text-slate-100">{label}</p><span className={`h-2.5 w-2.5 rounded-full ${stationStatus === "OPERANDO" ? "bg-emerald-400" : stationStatus === "EMERGENCIA" ? "bg-rose-500 animate-pulse" : "bg-amber-400"}`} /></div>
                <div className="mt-3"><StatusPill status={stationStatus} /></div>
                {magazine !== undefined && <p className="mt-3 text-xs text-slate-400">Magazine: {Number(magazine) === 0 ? "0 · valor padrão do flow; validar tag do CLP" : magazine}</p>}
              </article>
            );
          })}
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-xs text-slate-500">
        <span>Última atualização: {lastUpdate ? lastUpdate.toLocaleString("pt-BR") : "sem telemetria"}</span>
        <span>Fallback REST: {restAvailable ? "disponível" : "indisponível"}</span>
        <span>WS: {connectionStatus === "online" ? "conectado" : connectionStatus === "auth_error" ? "erro 4001" : "reconexão / fallback"}</span>
      </footer>
    </div>
  );
}
