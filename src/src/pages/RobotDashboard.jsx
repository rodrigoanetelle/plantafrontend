import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  Clock3,
  Gauge,
  Grip,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
} from "lucide-react";
import { apiFetch, apiFetchSseWithQueryToken, consumeSse } from "../services/api";

const COBOT_BASE = "/api/v1/cobot";
const READ_ROLES = ["OPERATOR", "ENGINEER", "ADMIN"];
const WRITE_ROLES = ["ENGINEER", "ADMIN"];
const ROBOT_CACHE_KEY = "smart40_cobot_last_state";

function readRobotCache() {
  try {
    const cached = window.sessionStorage.getItem(ROBOT_CACHE_KEY);
    return cached ? JSON.parse(cached) : {};
  } catch {
    return {};
  }
}

const ROUTINES = [
  { id: 7, name: "Posição de foto / inspeção" },
  { id: 8, name: "Descarte / refugo" },
  { id: 9, name: "Montagem — lâmina 1" },
  { id: 10, name: "Montagem — lâmina 3" },
  { id: 11, name: "Montagem — lâmina 2" },
];

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("pt-BR");
}

function formatNumber(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: digits }).format(Number(value));
}

function MetricCard({ label, value, detail, icon: Icon }) {
  return <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-500">{label}</p><span className="rounded-xl bg-blue-50 p-2 text-blue-700"><Icon className="h-5 w-5" /></span></div><p className="mt-3 text-2xl font-bold text-slate-900">{value}</p>{detail && <p className="mt-1 text-xs text-slate-500">{detail}</p>}</article>;
}

async function requestJson(url, init) {
  const response = await apiFetch(url, init);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.detail || payload?.message || payload?.erro || payload?.error;
    throw new Error(typeof message === "string" ? message : `O serviço do robô respondeu HTTP ${response.status}.`);
  }
  return payload;
}

function StatusPill({ value, positive = false }) {
  return <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${positive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700"}`}>{value || "—"}</span>;
}

export default function RobotDashboard({ user }) {
  const role = String(user?.role || "").toUpperCase();
  const canRead = READ_ROLES.includes(role);
  const canWrite = WRITE_ROLES.includes(role);
  const [snapshot, setSnapshot] = useState(() => readRobotCache().snapshot || null);
  const [inspections, setInspections] = useState(() => readRobotCache().inspections || []);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [sseState, setSseState] = useState("connecting");
  const [eventsSseState, setEventsSseState] = useState("connecting");
  const [lastUpdate, setLastUpdate] = useState(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [positionMm, setPositionMm] = useState("40");
  const [force, setForce] = useState("60");
  const [routine, setRoutine] = useState("9");
  const [routineOrder, setRoutineOrder] = useState("");
  const [routineTag, setRoutineTag] = useState("");
  const [inspectionForm, setInspectionForm] = useState({
    piece_rfid_tag: "",
    order_id: "",
    inspection_status: "INSPECTED_OK",
    quality_score: "100",
    antenna_id: "ANT-MONTAGEM-01",
  });

  const loadSnapshot = useCallback(async () => {
    if (!canRead) {
      setError(`O perfil ${role || "não identificado"} não possui permissão de leitura do gêmeo digital do Grupo 2.`);
      return;
    }

    setRefreshing(true);
    try {
      const [statusResult, historyResult] = await Promise.allSettled([
        requestJson(`${COBOT_BASE}/status?simulate=true`),
        requestJson(`${COBOT_BASE}/inspections?limit=20`),
      ]);
      if (statusResult.status === "fulfilled") {
        setSnapshot(statusResult.value);
        setLastUpdate(new Date());
        setError("");
      } else {
        throw statusResult.reason;
      }
      if (historyResult.status === "fulfilled") {
        const result = historyResult.value;
        const list = Array.isArray(result) ? result : result?.items || result?.data || [];
        setInspections(Array.isArray(list) ? list : []);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Não foi possível consultar o serviço do robô.");
    } finally {
      setRefreshing(false);
    }
  }, [canRead, role]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(ROBOT_CACHE_KEY, JSON.stringify({ snapshot, inspections }));
    } catch {
      // Mantém o último estado em memória se o armazenamento da sessão não estiver disponível.
    }
  }, [snapshot, inspections]);

  useEffect(() => {
    const first = window.setTimeout(() => loadSnapshot(), 0);
    if (!canRead) return () => window.clearTimeout(first);
    const timer = window.setInterval(() => loadSnapshot({ quiet: true }), 10000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [loadSnapshot, canRead]);

  useEffect(() => {
    if (!canRead) return undefined;
    let active = true;
    let controller;
    let reconnectTimer;
    let reconnectDelay = 1000;

    const connect = async () => {
      if (!active) return;
      controller = new AbortController();
      try {
        const response = await apiFetchSseWithQueryToken(`${COBOT_BASE}/telemetry/stream`, { interval_s: "0.5" }, {
          headers: { Accept: "text/event-stream" },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`SSE do robô respondeu HTTP ${response.status}.`);
        setSseState("online");
        reconnectDelay = 1000;
        await consumeSse(response, (event) => {
          if (event.event !== "telemetry" && event.event !== "message") return;
          try {
            const payload = JSON.parse(event.data);
            setSnapshot((previous) => ({ ...(previous || {}), ...payload }));
            setLastUpdate(new Date(payload.timestamp || Date.now()));
          } catch {
            // Eventos não JSON não alteram o estado visual.
          }
        }, controller.signal);
        if (active && !controller.signal.aborted) throw new Error("O stream SSE do robô foi encerrado.");
      } catch {
        if (!active || controller?.signal.aborted) return;
        setSseState("offline");
        reconnectTimer = window.setTimeout(connect, reconnectDelay);
        reconnectDelay = Math.min(reconnectDelay * 2, 32000);
      }
    };

    connect();
    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      controller?.abort();
    };
  }, [canRead]);

  useEffect(() => {
    if (!canRead) return undefined;
    let active = true;
    let controller;
    let reconnectTimer;
    let reconnectDelay = 1000;

    const connect = async () => {
      if (!active) return;
      controller = new AbortController();
      try {
        const response = await apiFetchSseWithQueryToken(`${COBOT_BASE}/events/stream`, {}, {
          headers: { Accept: "text/event-stream" },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`SSE de eventos do robô respondeu HTTP ${response.status}.`);
        setEventsSseState("online");
        reconnectDelay = 1000;
        await consumeSse(response, (message) => {
          let payload;
          try { payload = JSON.parse(message.data); } catch { return; }

          if (message.event === "inspection") {
            setInspections((previous) => [
              payload,
              ...previous.filter((item) => item.correlation_id !== payload.correlation_id),
            ].slice(0, 20));
            setNotice(`Inspeção recebida: ${payload.qrCode || payload.piece_rfid_tag || "peça"} · ${payload.resultado || payload.inspection_status || "resultado atualizado"}.`);
            return;
          }

          if (message.event === "gripper") {
            setSnapshot((previous) => ({ ...(previous || {}), gripper: payload.gripper || previous?.gripper }));
            setNotice(payload.queued === false
              ? `Comando ${payload.command || "da garra"} aplicado ao gêmeo digital, mas não entrou na fila do robô.`
              : `Evento da garra recebido: ${payload.command || "comando atualizado"}.`);
            return;
          }

          if (message.event === "telemetry" || message.event === "message") {
            setSnapshot((previous) => ({ ...(previous || {}), ...payload }));
            setLastUpdate(new Date(payload.timestamp || Date.now()));
          }
        }, controller.signal);
        if (active && !controller.signal.aborted) throw new Error("O stream de eventos do robô foi encerrado.");
      } catch {
        if (!active || controller?.signal.aborted) return;
        setEventsSseState("offline");
        reconnectTimer = window.setTimeout(connect, reconnectDelay);
        reconnectDelay = Math.min(reconnectDelay * 2, 32000);
      }
    };

    connect();
    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      controller?.abort();
    };
  }, [canRead]);

  const executeGripper = async (command) => {
    if (!canWrite) return;
    if (!(routineOrder.trim() || snapshot?.active_order_id)) {
      setNotice("Informe uma Ordem de Produção real no campo de rotina ou aguarde o serviço informar a ordem ativa. O front não enviará a OP padrão do exemplo.");
      return;
    }
    if (!window.confirm(`Confirma o envio do comando ${command} para a garra do gêmeo digital?`)) return;
    setBusy(true);
    setNotice("");
    const body = {
      command,
      force_percentage: Math.min(100, Math.max(0, Number(force) || 0)),
      simulate_piece_holding: command === "EGH Grip",
      order_id: routineOrder.trim() || snapshot?.active_order_id || undefined,
      piece_rfid_tag: routineTag.trim() || snapshot?.active_piece_tag || undefined,
    };
    if (command === "EGH Position") body.position_mm = Math.min(80, Math.max(0, Number(positionMm) || 0));
    try {
      const result = await requestJson(`${COBOT_BASE}/gripper/command`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setNotice(result?.queued === false
        ? `Comando ${command} aplicado ao gêmeo digital, mas não entrou na fila RabbitMQ; não foi enviado ao robô físico.`
        : result?.message || `Comando ${command} enviado ao gêmeo digital e à fila do robô.`);
      await loadSnapshot({ quiet: true });
    } catch (commandError) {
      setNotice(commandError instanceof Error ? commandError.message : "Falha ao enviar comando para a garra.");
    } finally {
      setBusy(false);
    }
  };

  const executeRoutine = async (event) => {
    event.preventDefault();
    if (!canWrite) return;
    if (!(routineOrder.trim() || snapshot?.active_order_id)) {
      setNotice("Informe uma Ordem de Produção real ou aguarde o serviço informar a ordem ativa. Não será usado um identificador fictício.");
      return;
    }
    if (!window.confirm(`Confirma o envio da rotina ${routine} ao serviço do robô?`)) return;
    setBusy(true);
    setNotice("");
    const selected = ROUTINES.find((item) => item.id === Number(routine));
    try {
      const result = await requestJson(`${COBOT_BASE}/routines`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routine_id: Number(routine),
          routine_name: selected?.name || `Rotina ${routine}`,
          order_id: routineOrder.trim() || snapshot?.active_order_id,
          piece_rfid_tag: routineTag.trim() || null,
        }),
      });
      setNotice(result?.message || `Rotina ${routine} enviada.`);
      await loadSnapshot({ quiet: true });
    } catch (routineError) {
      setNotice(routineError instanceof Error ? routineError.message : "Não foi possível enviar a rotina.");
    } finally {
      setBusy(false);
    }
  };

  const submitInspection = async (event) => {
    event.preventDefault();
    if (!canWrite) return;
    if (!(inspectionForm.order_id.trim() || snapshot?.active_order_id)) {
      setNotice("Informe uma Ordem de Produção real antes de registrar a inspeção.");
      return;
    }
    if (!window.confirm(`Confirma registrar a inspeção ${inspectionForm.inspection_status} para ${inspectionForm.piece_rfid_tag}? O resultado pode disparar uma rotina do robô.`)) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await requestJson(`${COBOT_BASE}/inspection`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          piece_rfid_tag: inspectionForm.piece_rfid_tag.trim(),
          order_id: inspectionForm.order_id.trim() || snapshot?.active_order_id,
          inspection_status: inspectionForm.inspection_status,
          quality_score: Number(inspectionForm.quality_score),
          antenna_id: inspectionForm.antenna_id.trim(),
        }),
      });
      setNotice(result?.queued === false
        ? "Inspeção registrada, mas o RabbitMQ está indisponível; a rotina não foi enviada ao robô físico."
        : result?.message || "Inspeção registrada e tarefa enviada ao barramento do robô.");
      setInspectionForm((previous) => ({ ...previous, piece_rfid_tag: "" }));
      await loadSnapshot({ quiet: true });
    } catch (inspectionError) {
      setNotice(inspectionError instanceof Error ? inspectionError.message : "Não foi possível registrar a inspeção.");
    } finally {
      setBusy(false);
    }
  };

  const gripper = snapshot?.gripper || {};
  const joints = Array.isArray(snapshot?.joints_position_deg) ? snapshot.joints_position_deg : [];
  const pose = snapshot?.tcp_pose_m || {};
  const safetyOk = snapshot?.safety_status === "NORMAL";
  const telemetryOnline = Boolean(snapshot?.status === "online");
  const eventItems = useMemo(() => Array.isArray(inspections) ? inspections.slice(0, 20) : [], [inspections]);

  if (!canRead) {
    return <section className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-950"><div className="flex items-center gap-3"><ShieldCheck className="h-6 w-6" /><h2 className="text-xl font-bold">Acesso não autorizado ao módulo do robô</h2></div><p className="mt-2 text-sm">O Grupo 2 permite leitura para OPERATOR, ENGINEER e ADMIN. O perfil atual ({role || "não identificado"}) não consta na lista de leitura documentada.</p></section>;
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center">
        <div><p className="text-xs font-bold uppercase tracking-wider text-blue-700">Grupo 2 · Robô colaborativo</p><h2 className="mt-1 text-2xl font-bold text-slate-900">Gêmeo digital UR3e + SCHUNK EGH80</h2><p className="mt-1 text-sm text-slate-500">Telemetria, posição das juntas, controle da garra, rotinas e inspeções.</p></div>
        <div className="flex flex-wrap items-center gap-2"><StatusPill value={telemetryOnline ? "SERVIÇO ONLINE" : "AGUARDANDO SERVIÇO"} positive={telemetryOnline} /><StatusPill value={sseState === "online" ? "SSE TELEMETRIA" : "SSE TELEMETRIA · RECONEXÃO"} positive={sseState === "online"} /><StatusPill value={eventsSseState === "online" ? "SSE EVENTOS" : "SSE EVENTOS · RECONEXÃO"} positive={eventsSseState === "online"} /><button type="button" onClick={() => loadSnapshot()} disabled={refreshing} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} /> Atualizar</button></div>
      </header>

      {error && <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">{notice}</div>}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Robô" value={snapshot?.robot_id || "—"} detail={`Modo: ${snapshot?.robot_mode || "—"}`} icon={Bot} />
        <MetricCard label="Estado da segurança" value={snapshot?.safety_status || "—"} detail={safetyOk ? "Intertravamentos reportados normais" : "Verificar condição de segurança"} icon={ShieldCheck} />
        <MetricCard label="Fonte da telemetria" value={snapshot?.telemetry_source || "—"} detail={`Atualização: ${formatDate(snapshot?.timestamp || lastUpdate)}`} icon={Radio} />
        <MetricCard label="Velocidade TCP" value={`${formatNumber(snapshot?.tcp_speed_m_s, 3)} m/s`} detail={`Register 1: ${snapshot?.register_1 ?? "—"} · ${snapshot?.routine_description || "—"}`} icon={Gauge} />
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-center justify-between"><div><h3 className="text-lg font-bold text-slate-900">Robô UR3e — cinemática</h3><p className="mt-1 text-sm text-slate-500">Seis juntas e posição cartesiana TCP.</p></div><Activity className="h-5 w-5 text-blue-700" /></div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{Array.from({ length: 6 }, (_, index) => <div key={index} className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Junta {index + 1}</p><p className="mt-1 text-lg font-bold text-slate-900">{formatNumber(joints[index])}°</p></div>)}</div>
          <div className="mt-4 grid grid-cols-3 gap-3">{["x", "y", "z"].map((axis) => <div key={axis} className="rounded-xl border border-slate-200 p-3"><p className="text-xs uppercase text-slate-500">TCP {axis}</p><p className="mt-1 font-bold text-slate-900">{formatNumber(pose[axis], 4)} m</p></div>)}</div>
          <p className="mt-4 text-xs text-slate-500">Ordem ativa: {snapshot?.active_order_id || "—"} · Peça ativa: {snapshot?.active_piece_tag || "—"}</p>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-center justify-between"><div><h3 className="text-lg font-bold text-slate-900">Garra SCHUNK EGH80</h3><p className="mt-1 text-sm text-slate-500">Estado do gêmeo digital e parâmetros de preensão.</p></div><Grip className="h-5 w-5 text-blue-700" /></div>
          <div className="flex items-center justify-between rounded-xl bg-slate-50 p-4"><div><p className="text-xs text-slate-500">Estado</p><p className="mt-1 text-xl font-bold text-slate-900">{gripper.state || "—"}</p></div><span className={`h-4 w-4 rounded-full ${gripper.led_color === "GREEN" ? "bg-emerald-500" : gripper.led_color === "RED" ? "bg-rose-500" : gripper.led_color === "BLUE" ? "bg-blue-500" : "bg-amber-400"}`} title={`LED ${gripper.led_color || "—"}`} /></div>
          <div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-xl border border-slate-200 p-3"><p className="text-xs text-slate-500">Abertura</p><p className="mt-1 text-lg font-bold text-slate-900">{formatNumber(gripper.position_mm)} mm</p><p className="text-xs text-slate-500">{formatNumber(gripper.opening_percentage, 1)}%</p></div><div className="rounded-xl border border-slate-200 p-3"><p className="text-xs text-slate-500">Força</p><p className="mt-1 text-lg font-bold text-slate-900">{formatNumber(gripper.force_percentage, 0)}%</p><p className="text-xs text-slate-500">Peça: {gripper.piece_detected ? "detectada" : "não detectada"}</p></div></div>
          <div className="mt-4"><div className="mb-1 flex justify-between text-xs text-slate-500"><span>Curso da garra</span><span>{formatNumber(gripper.position_mm)} / 80 mm</span></div><div className="h-3 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${Math.max(0, Math.min(100, Number(gripper.opening_percentage) || 0))}%` }} /></div></div>
          <p className="mt-4 text-xs text-slate-500">IO-Link: {gripper.iolink_master || "—"} · LED: {gripper.led_color || "—"} · Referenciada: {gripper.is_referenced ? "sim" : "não"}</p>
        </article>
      </section>

      {canWrite ? <section className="grid gap-6 xl:grid-cols-2">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-lg font-bold text-slate-900">Comandos da garra</h3><p className="mb-4 mt-1 text-sm text-slate-500">POST /api/v1/cobot/gripper/command — perfil ENGINEER ou ADMIN.</p>
          <div className="mb-4 grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">Força (%)<input type="number" min="0" max="100" value={force} onChange={(event) => setForce(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5" /></label><label className="text-sm font-medium text-slate-700">Posição (mm)<input type="number" min="0" max="80" step="0.1" value={positionMm} onChange={(event) => setPositionMm(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5" /></label></div>
          <div className="grid gap-3 sm:grid-cols-3"><button type="button" disabled={busy} onClick={() => executeGripper("EGH Grip")} className="rounded-xl bg-blue-700 px-3 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">Fechar / Grip</button><button type="button" disabled={busy} onClick={() => executeGripper("EGH Release")} className="rounded-xl bg-slate-800 px-3 py-3 text-sm font-semibold text-white hover:bg-slate-900 disabled:opacity-50">Abrir / Release</button><button type="button" disabled={busy} onClick={() => executeGripper("EGH Position")} className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-3 text-sm font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50">Posicionar</button></div>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-lg font-bold text-slate-900">Executar rotina do robô</h3><p className="mb-4 mt-1 text-sm text-slate-500">POST /api/v1/cobot/routines — Register 1.</p>
          <form onSubmit={executeRoutine} className="space-y-3"><label className="block text-sm font-medium text-slate-700">Rotina<select value={routine} onChange={(event) => setRoutine(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">{ROUTINES.map((item) => <option key={item.id} value={item.id}>Register {item.id} · {item.name}</option>)}</select></label><label className="block text-sm font-medium text-slate-700">Ordem de produção<input required value={routineOrder || snapshot?.active_order_id || ""} placeholder={snapshot?.active_order_id || "Informe a OP retornada pelo MES"} onChange={(event) => setRoutineOrder(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5" /></label><label className="block text-sm font-medium text-slate-700">TAG RFID / QR Code (opcional)<input value={routineTag} onChange={(event) => setRoutineTag(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5" /></label><button type="submit" disabled={busy} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"><Send className="h-4 w-4" /> Enviar rotina</button></form>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
          <h3 className="text-lg font-bold text-slate-900">Registrar inspeção RFID / visão</h3><p className="mb-4 mt-1 text-sm text-slate-500">POST /api/v1/cobot/inspection. O Grupo 2 persiste a inspeção e pode disparar rotina de montagem ou descarte conforme o resultado.</p>
          <form onSubmit={submitInspection} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"><label className="text-sm font-medium text-slate-700">TAG / QR Code<input required value={inspectionForm.piece_rfid_tag} onChange={(event) => setInspectionForm((previous) => ({ ...previous, piece_rfid_tag: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5" /></label><label className="text-sm font-medium text-slate-700">Ordem<input required value={inspectionForm.order_id || snapshot?.active_order_id || ""} placeholder={snapshot?.active_order_id || "Informe a OP real"} onChange={(event) => setInspectionForm((previous) => ({ ...previous, order_id: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5" /></label><label className="text-sm font-medium text-slate-700">Resultado<select value={inspectionForm.inspection_status} onChange={(event) => setInspectionForm((previous) => ({ ...previous, inspection_status: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"><option value="INSPECTED_OK">Aprovada</option><option value="INSPECTED_NOK">Reprovada</option></select></label><label className="text-sm font-medium text-slate-700">Qualidade (%)<input type="number" min="0" max="100" value={inspectionForm.quality_score} onChange={(event) => setInspectionForm((previous) => ({ ...previous, quality_score: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5" /></label><label className="text-sm font-medium text-slate-700">Antena<input value={inspectionForm.antenna_id} onChange={(event) => setInspectionForm((previous) => ({ ...previous, antenna_id: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5" /></label><button type="submit" disabled={busy} className="rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 sm:col-span-2 lg:col-span-5">Registrar inspeção</button></form>
        </article>
      </section> : <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Seu perfil pode consultar o gêmeo digital, mas o contrato do Grupo 2 permite comandos, rotinas e inspeções apenas para ENGINEER e ADMIN.</p>}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between"><div><h3 className="text-lg font-bold text-slate-900">Histórico de inspeções</h3><p className="mt-1 text-sm text-slate-500">Últimos eventos de rastreabilidade retornados pelo serviço do Grupo 2.</p></div><Clock3 className="h-5 w-5 text-blue-700" /></div>
        {eventItems.length ? <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">TAG / QR</th><th className="px-4 py-3">OP</th><th className="px-4 py-3">Resultado</th><th className="px-4 py-3">Horário</th></tr></thead><tbody className="divide-y divide-slate-100">{eventItems.map((item, index) => <tr key={item.correlation_id || item.id || index}><td className="px-4 py-3 font-mono text-xs">{item.qrCode || item.piece_rfid_tag || "—"}</td><td className="px-4 py-3">{item.order_id || "—"}</td><td className="px-4 py-3">{item.resultado || item.inspection_status || "—"}</td><td className="px-4 py-3 text-xs text-slate-500">{formatDate(item.ts || item.created_at || item.timestamp)}</td></tr>)}</tbody></table></div> : <p className="py-8 text-center text-sm text-slate-400">Nenhum registro de inspeção retornado.</p>}
      </section>

      <footer className="flex flex-col justify-between gap-2 border-t border-slate-200 py-4 text-xs text-slate-500 sm:flex-row"><span>Grupo 4 · Integração Cobot Grupo 2</span><span>Polling REST: 10 segundos · SSE telemetria: {sseState === "online" ? "conectado" : "reconectando"} · SSE eventos: {eventsSseState === "online" ? "conectado" : "reconectando"}</span><span>Última telemetria: {formatDate(lastUpdate)}</span></footer>
    </div>
  );
}
