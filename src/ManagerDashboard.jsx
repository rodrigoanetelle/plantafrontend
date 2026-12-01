import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  Boxes,
  ClipboardList,
  Factory,
  Package,
  Plus,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import { apiFetch, consumeSse } from "./services/api";
import BeltTelemetryChart from "./components/BeltTelemetryChart";
import { can } from "./services/permissions";

const MES_BASE = "/api/v1/mes";
const BLOCK_SIZES = { UNICO: 1, DUPLO: 2, TRIPLO: 3 };
const COLORS = ["PRETA", "VERMELHA", "BRANCA", "AMARELA", "VERDE", "AZUL"];
const DASHBOARD_CACHE_KEY = "smart40_mes_dashboard_cache";

function readDashboardCache() {
  try {
    const cached = JSON.parse(window.sessionStorage.getItem(DASHBOARD_CACHE_KEY) || "{}");
    return cached && typeof cached === "object" ? cached : {};
  } catch {
    return {};
  }
}

function localDateTimeValue(date) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("pt-BR");
}

function formatNumber(value, digits = 0) {
  if (value === null || value === undefined || value === "") return "—";
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: digits }).format(Number(value));
}

function formatPercent(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return `${formatNumber(value, 2)}%`;
}

function unwrapData(payload) {
  return payload && typeof payload === "object" && "data" in payload ? payload.data : payload;
}

async function requestJson(url, init) {
  const response = await apiFetch(url, init);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reason = payload?.detail || payload?.message || payload?.erro || payload?.error;
    throw new Error(typeof reason === "string" ? reason : `A API MES respondeu HTTP ${response.status}.`);
  }
  return payload;
}

function StatusBadge({ status }) {
  const config = {
    PENDING: ["PENDENTE", "bg-amber-50 text-amber-700 ring-amber-200"],
    IN_PROGRESS: ["EM PRODUÇÃO", "bg-blue-50 text-blue-700 ring-blue-200"],
    COMPLETED: ["CONCLUÍDA", "bg-emerald-50 text-emerald-700 ring-emerald-200"],
    CANCELLED: ["CANCELADA", "bg-slate-100 text-slate-600 ring-slate-200"],
    FAILED: ["FALHOU", "bg-rose-50 text-rose-700 ring-rose-200"],
    IN_PROCESSING: ["EM PROCESSAMENTO", "bg-blue-50 text-blue-700 ring-blue-200"],
    INSPECTED_OK: ["APROVADA", "bg-emerald-50 text-emerald-700 ring-emerald-200"],
    INSPECTED_NOK: ["REPROVADA", "bg-rose-50 text-rose-700 ring-rose-200"],
    EXPEDITED: ["EXPEDIDA", "bg-violet-50 text-violet-700 ring-violet-200"],
  };
  const [label, style] = config[status] || [status || "INDEFINIDO", "bg-slate-100 text-slate-600 ring-slate-200"];
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${style}`}>{label}</span>;
}

function Metric({ label, value, detail, icon: Icon, unavailable = false }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <span className="rounded-xl bg-blue-50 p-2 text-blue-700"><Icon className="h-5 w-5" /></span>
      </div>
      <p className={`mt-3 text-2xl font-bold ${unavailable ? "text-slate-400" : "text-slate-900"}`}>{value}</p>
      {detail && <p className="mt-1 text-xs text-slate-500">{detail}</p>}
    </article>
  );
}

function SectionHeader({ icon: Icon, title, description, action }) {
  return (
    <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
      <div>
        <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Icon className="h-5 w-5 text-blue-700" />{title}</h3>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export default function ManagerDashboard({ user }) {
  const canReadTelemetry = can(user?.role, "telemetryRead");
  const canWritePieces = can(user?.role, "mesPieceWrite");
  const [oeeLive, setOeeLive] = useState("connecting");
  const [oeeManual, setOeeManual] = useState(false);
  const oeeManualRef = useRef(false);
  const oeeLiveRef = useRef("connecting");
  const loadOeeRef = useRef(null);
  const oeeRefreshTimer = useRef(null);
  const [dashboardCache] = useState(readDashboardCache);
  const now = useMemo(() => new Date(), []);
  const [rangeStart, setRangeStart] = useState(() => dashboardCache.rangeStart || localDateTimeValue(new Date(now.getTime() - 24 * 60 * 60 * 1000)));
  const [rangeEnd, setRangeEnd] = useState(() => dashboardCache.rangeEnd || localDateTimeValue(now));
  const [orders, setOrders] = useState(() => Array.isArray(dashboardCache.orders) ? dashboardCache.orders : []);
  const [inventory, setInventory] = useState(() => Array.isArray(dashboardCache.inventory) ? dashboardCache.inventory : []);
  const [pieces, setPieces] = useState(() => Array.isArray(dashboardCache.pieces) ? dashboardCache.pieces : []);
  const [beltHistory, setBeltHistory] = useState(() => Array.isArray(dashboardCache.beltHistory) ? dashboardCache.beltHistory : []);
  const [beltHistoryError, setBeltHistoryError] = useState("");
  const [lastBeltHistoryUpdate, setLastBeltHistoryUpdate] = useState(() => dashboardCache.lastBeltHistoryUpdate ? new Date(dashboardCache.lastBeltHistoryUpdate) : null);
  const [oee, setOee] = useState(() => dashboardCache.oee || null);
  const [oeeError, setOeeError] = useState("");
  const [lastOeeUpdate, setLastOeeUpdate] = useState(() => dashboardCache.lastOeeUpdate ? new Date(dashboardCache.lastOeeUpdate) : null);
  const [apiConnected, setApiConnected] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdate, setLastUpdate] = useState(() => dashboardCache.lastUpdate ? new Date(dashboardCache.lastUpdate) : null);
  const [showOrderForm, setShowOrderForm] = useState(false);
  const [orderSaving, setOrderSaving] = useState(false);
  const [pieceBusy, setPieceBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [newOrder, setNewOrder] = useState({
    block_type: "UNICO",
    base_color: "PRETA",
    boxes: [["VERMELHA", "BRANCA", "AZUL"]],
  });
  const [pieceForm, setPieceForm] = useState({ order_id: "", qr_code: "" });
  const [pieceSearch, setPieceSearch] = useState("");
  const [pieceFilter, setPieceFilter] = useState("TODAS");

  // Preserva ordens, peças, capacidade e último OEE válido durante a navegação
  // entre rotas; o cache é removido quando a sessão é encerrada.
  useEffect(() => {
    try {
      window.sessionStorage.setItem(DASHBOARD_CACHE_KEY, JSON.stringify({
        rangeStart,
        rangeEnd,
        orders,
        inventory,
        pieces,
        beltHistory,
        lastBeltHistoryUpdate: lastBeltHistoryUpdate?.toISOString() || null,
        oee,
        lastOeeUpdate: lastOeeUpdate?.toISOString() || null,
        lastUpdate: lastUpdate?.toISOString() || null,
      }));
    } catch {
      // O painel continua funcional em memória se o armazenamento estiver indisponível.
    }
  }, [rangeStart, rangeEnd, orders, inventory, pieces, beltHistory, lastBeltHistoryUpdate, oee, lastOeeUpdate, lastUpdate]);

  const loadCoreData = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    setRefreshing(true);
    setError("");

    const [healthResult, ordersResult, inventoryResult, piecesResult] = await Promise.allSettled([
      requestJson(`${MES_BASE}/health`),
      requestJson(`${MES_BASE}/orders`),
      requestJson(`${MES_BASE}/inventory`),
      requestJson(`${MES_BASE}/pieces?limit=100`),
    ]);

    const failures = [];
    if (healthResult.status === "rejected") failures.push(`Saúde: ${healthResult.reason.message}`);
    if (ordersResult.status === "rejected") failures.push(`Ordens: ${ordersResult.reason.message}`);
    if (inventoryResult.status === "rejected") failures.push(`Estoque: ${inventoryResult.reason.message}`);
    if (piecesResult.status === "rejected") failures.push(`Rastreabilidade: ${piecesResult.reason.message}`);

    if (ordersResult.status === "fulfilled") {
      const data = unwrapData(ordersResult.value);
      setOrders(Array.isArray(data) ? data : []);
      setApiConnected(true);
    } else {
      setApiConnected(false);
    }

    if (inventoryResult.status === "fulfilled") {
      const data = unwrapData(inventoryResult.value);
      setInventory(Array.isArray(data) ? data : []);
    }

    if (piecesResult.status === "fulfilled") {
      const data = unwrapData(piecesResult.value);
      setPieces(Array.isArray(data) ? data : []);
    }

    if (failures.length) setError(failures.join(" · "));
    setLastUpdate(new Date());
    setLoading(false);
    setRefreshing(false);
  }, []);

  const loadBeltHistory = useCallback(async () => {
    if (!canReadTelemetry) return;
    try {
      const payload = await requestJson("/api/v1/telemetry/history?minutes=60&limit=100");
      const records = Array.isArray(payload) ? payload : payload?.items || payload?.history || payload?.records || payload?.data || [];
      if (!Array.isArray(records)) throw new Error("A API IoT retornou um formato de histórico inesperado.");
      setBeltHistory(records);
      setLastBeltHistoryUpdate(new Date());
      setBeltHistoryError("");
    } catch (historyError) {
      // Mantém o último histórico válido para não apagar o gráfico em falhas transitórias.
      setBeltHistoryError(historyError instanceof Error ? historyError.message : "Não foi possível consultar o histórico da esteira.");
    }
  }, [canReadTelemetry]);

  const loadOee = useCallback(async () => {
    if (!rangeStart || !rangeEnd) return;
    // Com o stream de OEE ativo e sem período manual, o SSE é a fonte do painel.
    if (oeeLiveRef.current === "online" && !oeeManualRef.current) return;
    const start = new Date(rangeStart);
    const end = new Date(rangeEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      setOeeError("Informe um período válido: o término precisa ser posterior ao início.");
      setOee(null);
      return;
    }
    if ((end - start) > 31 * 24 * 60 * 60 * 1000) {
      setOeeError("O MES aceita períodos de até 31 dias para o cálculo do OEE.");
      setOee(null);
      return;
    }

    setOeeError("");
    try {
      const params = new URLSearchParams({ inicio: start.toISOString(), fim: end.toISOString() });
      const payload = await requestJson(`${MES_BASE}/oee?${params.toString()}`);
      const result = unwrapData(payload);
      if (result && typeof result === "object") {
        setOee(result);
        setLastOeeUpdate(new Date());
      } else {
        setOeeError("A API não retornou indicadores OEE para este período. O último valor válido foi preservado.");
      }
    } catch (loadError) {
      // Não apaga o último OEE válido quando a rede ou o serviço falha.
      setOeeError(`${loadError instanceof Error ? loadError.message : "Não foi possível calcular o OEE."} O último valor válido foi preservado, se disponível.`);
    }
  }, [rangeStart, rangeEnd]);

  useEffect(() => {
    const first = window.setTimeout(() => loadCoreData(), 0);
    const timer = window.setInterval(() => loadCoreData({ quiet: true }), 30000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [loadCoreData]);

  useEffect(() => {
    loadOeeRef.current = loadOee;
    const first = window.setTimeout(loadOee, 0);
    const timer = window.setInterval(loadOee, 55000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [loadOee]);

  useEffect(() => {
    const first = window.setTimeout(loadBeltHistory, 0);
    const timer = window.setInterval(loadBeltHistory, 30000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [loadBeltHistory]);

  useEffect(() => {
    let active = true;
    let controller;
    let reconnectTimer;
    let reconnectDelay = 1000;

    const handleEvent = (message) => {
      let payload;
      try { payload = JSON.parse(message.data); } catch { return; }
      if (message.event === "mes.orders.unavailable" || payload?.type === "mes.orders.unavailable") {
        setSseConnected(true);
        setError("O MES informou que não conseguiu consultar as ordens. O stream continuará tentando atualizar.");
        return;
      }
      if (message.event === "mes.orders.snapshot" || payload?.type === "mes.orders.snapshot") {
        const snapshotOrders = payload?.data?.orders;
        if (Array.isArray(snapshotOrders)) {
          setOrders((previous) => {
            const previousById = new Map(previous.map((order) => [String(order.id), order]));
            // O SSE do MES publica um snapshot compacto; preserva os campos completos
            // da listagem REST (order_number, block_type, base_color e boxes).
            return snapshotOrders.map((order) => ({
              ...(previousById.get(String(order.id)) || {}),
              ...order,
            }));
          });
          setApiConnected(true);
          setLastUpdate(new Date());
          setError("");
          // Enquanto o stream /oee/stream do G3 não existir, uma mudança nas ordens
          // (SSE) dispara o recálculo do OEE por REST, com debounce de 1,5 s.
          if (oeeRefreshTimer.current) window.clearTimeout(oeeRefreshTimer.current);
          oeeRefreshTimer.current = window.setTimeout(() => loadOeeRef.current?.(), 1500);
        }
      }
    };

    const connect = async () => {
      if (!active) return;
      controller = new AbortController();
      try {
        const response = await apiFetch(`${MES_BASE}/events`, {
          headers: { Accept: "text/event-stream" },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`SSE do MES respondeu HTTP ${response.status}.`);
        setSseConnected(true);
        reconnectDelay = 1000;
        await consumeSse(response, handleEvent, controller.signal);
        if (active && !controller.signal.aborted) throw new Error("A conexão SSE do MES foi encerrada.");
      } catch (streamError) {
        if (!active || controller?.signal.aborted) return;
        setSseConnected(false);
        setError(streamError instanceof Error ? streamError.message : "Falha no SSE do MES.");
        reconnectTimer = window.setTimeout(connect, reconnectDelay);
        reconnectDelay = Math.min(reconnectDelay * 2, 32000);
      }
    };

    connect();
    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (oeeRefreshTimer.current) window.clearTimeout(oeeRefreshTimer.current);
      controller?.abort();
    };
  }, []);

  // OEE reativo por SSE (roteiro: /api/mes/oee/stream). O contrato atual do G3 ainda não
  // publica essa rota: se vier 404/405/501 o painel segue em REST + gatilho por ordens.
  useEffect(() => {
    let active = true;
    let controller;
    let reconnectTimer;
    let delay = 1000;
    const setLive = (value) => { oeeLiveRef.current = value; setOeeLive(value); };

    const handleEvent = (message) => {
      let payload;
      try { payload = JSON.parse(message.data); } catch { return; }
      const data = unwrapData(payload);
      const result = data?.data && typeof data.data === "object" ? data.data : data;
      if (!result || typeof result !== "object" || result.oee_percentual === undefined) return;
      if (oeeManualRef.current) return;
      setOee(result);
      setOeeError("");
      setLastOeeUpdate(new Date());
    };

    const connect = async () => {
      if (!active) return;
      controller = new AbortController();
      try {
        const response = await apiFetch(`${MES_BASE}/oee/stream?janela_horas=24`, { headers: { Accept: "text/event-stream" }, signal: controller.signal });
        if ([404, 405, 501].includes(response.status)) { setLive("unavailable"); return; }
        if (!response.ok) throw new Error(`SSE de OEE respondeu HTTP ${response.status}.`);
        setLive("online");
        delay = 1000;
        await consumeSse(response, handleEvent, controller.signal);
        if (active && !controller.signal.aborted) throw new Error("O stream de OEE foi encerrado.");
      } catch {
        if (!active || controller?.signal.aborted) return;
        setLive("reconnecting");
        reconnectTimer = window.setTimeout(connect, delay);
        delay = Math.min(delay * 2, 32000);
      }
    };

    connect();
    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      controller?.abort();
    };
  }, []);

  const createOrder = async (event) => {
    event.preventDefault();
    setOrderSaving(true);
    setNotice("");
    const expectedBoxes = BLOCK_SIZES[newOrder.block_type];
    const body = {
      block_type: newOrder.block_type,
      base_color: newOrder.base_color,
      boxes: newOrder.boxes.slice(0, expectedBoxes).map((plaque_colors) => ({ plaque_colors })),
    };
    try {
      await requestJson(`${MES_BASE}/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setNotice("Ordem cadastrada no MES.");
      setShowOrderForm(false);
      await loadCoreData({ quiet: true });
    } catch (saveError) {
      setNotice(saveError instanceof Error ? saveError.message : "Não foi possível cadastrar a ordem.");
    } finally {
      setOrderSaving(false);
    }
  };

  const updateOrderStatus = async (orderId, status) => {
    try {
      await requestJson(`${MES_BASE}/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      setNotice(`Status da ordem #${orderId} atualizado.`);
      await loadCoreData({ quiet: true });
    } catch (updateError) {
      setNotice(updateError instanceof Error ? updateError.message : "Não foi possível atualizar a ordem.");
    }
  };

  const processPiece = async (event) => {
    event.preventDefault();
    if (!pieceForm.order_id || !pieceForm.qr_code.trim()) return;
    setPieceBusy(true);
    setNotice("");
    try {
      await requestJson(`${MES_BASE}/orders/${pieceForm.order_id}/pieces`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ qr_code: pieceForm.qr_code.trim() }),
      });
      setNotice("Caixinha registrada no processamento.");
      setPieceForm((previous) => ({ ...previous, qr_code: "" }));
      await loadCoreData({ quiet: true });
    } catch (processError) {
      setNotice(processError instanceof Error ? processError.message : "Não foi possível processar a peça.");
    } finally {
      setPieceBusy(false);
    }
  };

  const inspectPiece = async (qrCode, status) => {
    setPieceBusy(true);
    setNotice("");
    try {
      await requestJson(`${MES_BASE}/pieces/${encodeURIComponent(qrCode)}/inspect`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      setNotice(`Peça ${status === "INSPECTED_OK" ? "aprovada" : "reprovada"}.`);
      await loadCoreData({ quiet: true });
    } catch (inspectionError) {
      setNotice(inspectionError instanceof Error ? inspectionError.message : "Não foi possível registrar a inspeção.");
    } finally {
      setPieceBusy(false);
    }
  };

  const expeditePiece = async (qrCode) => {
    setPieceBusy(true);
    setNotice("");
    try {
      await requestJson(`${MES_BASE}/pieces/${encodeURIComponent(qrCode)}/expedite`, { method: "PATCH" });
      setNotice("Peça marcada como expedida.");
      await loadCoreData({ quiet: true });
    } catch (expediteError) {
      setNotice(expediteError instanceof Error ? expediteError.message : "Não foi possível expedir a peça.");
    } finally {
      setPieceBusy(false);
    }
  };

  const changeBlockType = (blockType) => {
    const count = BLOCK_SIZES[blockType];
    setNewOrder((previous) => {
      const boxes = [...previous.boxes];
      while (boxes.length < count) boxes.push(["VERMELHA", "BRANCA", "AZUL"]);
      return { ...previous, block_type: blockType, boxes: boxes.slice(0, count) };
    });
  };

  const filteredPieces = useMemo(() => pieces.filter((piece) => {
    const matchesText = !pieceSearch || String(piece.qr_code || "").toLowerCase().includes(pieceSearch.toLowerCase());
    const matchesStatus = pieceFilter === "TODAS" || piece.status === pieceFilter;
    return matchesText && matchesStatus;
  }), [pieces, pieceSearch, pieceFilter]);

  const activeOrders = orders.filter((order) => order.status === "IN_PROGRESS").length;
  const pendingOrders = orders.filter((order) => order.status === "PENDING").length;
  const totalProduced = orders.reduce((sum, order) => sum + Number(order.produced_quantity || 0), 0);
  const totalDefective = orders.reduce((sum, order) => sum + Number(order.defective_quantity || 0), 0);

  const updatePlaqueColor = (boxIndex, colorIndex, value) => {
    setNewOrder((previous) => ({
      ...previous,
      boxes: previous.boxes.map((box, index) => index === boxIndex ? box.map((color, index2) => index2 === colorIndex ? value : color) : box),
    }));
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:flex-row lg:items-center">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-blue-700">Grupo 3 · Manufacturing Execution System</p>
          <h2 className="mt-1 text-2xl font-bold text-slate-900">Dashboard de produção · Planta N2</h2>
          <p className="mt-1 text-sm text-slate-500">Ordens de produção, capacidade fixa, rastreabilidade e indicadores OEE.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${apiConnected ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{apiConnected ? "API MES conectada" : "API MES indisponível"}</span>
          <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${sseConnected ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>SSE {sseConnected ? "conectado" : "reconectando"}</span>
          <button type="button" onClick={() => loadCoreData()} disabled={refreshing} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} /> Atualizar
          </button>
        </div>
      </header>

      {error && <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />{error}</div>}
      {notice && <div role="status" className="flex items-start justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900"><span>{notice}</span><button type="button" onClick={() => setNotice("")} aria-label="Fechar aviso"><XCircle className="h-4 w-4" /></button></div>}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="OEE" value={oee ? formatPercent(oee.oee_percentual) : "—"} detail={oee ? "Eficiência global do equipamento" : oeeError || "Aguardando cálculo do MES"} icon={Activity} unavailable={!oee} />
        <Metric label="Ordens em produção" value={formatNumber(activeOrders)} detail={`${formatNumber(pendingOrders)} aguardando início`} icon={ClipboardList} />
        <Metric label="Caixinhas processadas" value={formatNumber(totalProduced)} detail={`${formatNumber(totalDefective)} reprovadas / refugadas`} icon={Package} />
        <Metric label="Itens de capacidade" value={formatNumber(inventory.length)} detail="Capacidade fixa configurada na máquina" icon={Boxes} />
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <SectionHeader icon={Activity} title="Indicadores OEE" description={oeeLive === "online" && !oeeManual ? "Ao vivo por SSE (GET /api/v1/mes/oee/stream, janela de 24 h)." : oeeLive === "unavailable" ? "GET /api/v1/mes/oee a cada 55 s e a cada mudança nas ordens (SSE). O stream /oee/stream ainda não foi publicado pelo Grupo 3." : "GET /api/v1/mes/oee a cada 55 s; stream de OEE conectando ou em reconexão."} action={<span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${oeeLive === "online" && !oeeManual ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{oeeManual ? "período manual" : oeeLive === "online" ? "OEE ao vivo · SSE" : oeeLive === "unavailable" ? "OEE · REST + gatilho por ordens" : "OEE · reconectando SSE"}</span>} />
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto] lg:items-end">
          <label className="text-sm font-medium text-slate-700">Início<input type="datetime-local" value={rangeStart} onChange={(event) => setRangeStart(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /></label>
          <label className="text-sm font-medium text-slate-700">Fim<input type="datetime-local" value={rangeEnd} onChange={(event) => setRangeEnd(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm" /></label>
          <div className="flex gap-2"><button type="button" onClick={() => { oeeManualRef.current = true; setOeeManual(true); loadOee(); }} className="rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800">Calcular OEE</button>{oeeManual && <button type="button" onClick={() => { oeeManualRef.current = false; setOeeManual(false); loadOee(); }} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Voltar ao vivo</button>}</div>
        </div>
        {oeeError && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{oeeError}</p>}
        {lastOeeUpdate && <p className="mb-3 text-xs text-slate-400">Último OEE válido recebido: {lastOeeUpdate.toLocaleTimeString("pt-BR")} · atualização automática a cada 55 segundos.</p>}
        {oee ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Disponibilidade</p><p className="mt-1 text-xl font-bold text-slate-900">{formatPercent(oee.disponibilidade_percentual)}</p></div>
            <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Desempenho</p><p className="mt-1 text-xl font-bold text-slate-900">{formatPercent(oee.desempenho_percentual)}</p></div>
            <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Qualidade</p><p className="mt-1 text-xl font-bold text-slate-900">{formatPercent(oee.qualidade_percentual)}</p></div>
            <div className="rounded-xl bg-blue-50 p-4"><p className="text-xs text-blue-700">PPM teórico</p><p className="mt-1 text-xl font-bold text-blue-900">{formatNumber(oee.ppm_teorico, 2)}</p></div>
            <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Peças processadas</p><p className="mt-1 text-xl font-bold text-slate-900">{formatNumber(oee.pecas_processadas)}</p></div>
            <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Peças aprovadas</p><p className="mt-1 text-xl font-bold text-slate-900">{formatNumber(oee.pecas_aprovadas)}</p></div>
            <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Tempo em operação</p><p className="mt-1 text-xl font-bold text-slate-900">{formatNumber(Number(oee.tempo_operacao_segundos || 0) / 60, 1)} min</p></div>
            <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Tempo planejado</p><p className="mt-1 text-xl font-bold text-slate-900">{formatNumber(Number(oee.tempo_planejado_segundos || 0) / 60, 1)} min</p></div>
          </div>
        ) : !oeeError ? <p className="text-sm text-slate-400">Carregando indicadores...</p> : null}
        {oee?.observacao && <p className="mt-4 text-xs text-slate-500">Observação do MES: {oee.observacao}</p>}
      </section>

      <div className="space-y-2">
        {canReadTelemetry ? <BeltTelemetryChart records={beltHistory} updatedAt={lastBeltHistoryUpdate} /> : <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900"><p className="font-semibold">Telemetria da esteira indisponível para este perfil</p><p className="mt-1">O gateway (RBAC do Grupo 5) só libera GET /api/v1/telemetry/* para OPERATOR, ENGINEER e ADMIN. O roteiro pede o gráfico no painel do gestor: solicitar ao Grupo 5 a inclusão de MANAGER na leitura de telemetria.</p></section>}
        {beltHistoryError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Histórico da esteira: {beltHistoryError} O último gráfico válido foi preservado.</p>}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <SectionHeader icon={Factory} title="Ordens de produção" description="Listagem e atualização conforme o contrato atual do Grupo 3." action={<button type="button" onClick={() => setShowOrderForm(true)} className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"><Plus className="h-4 w-4" /> Nova ordem</button>} />
        {loading ? <p className="py-8 text-center text-sm text-slate-400">Carregando ordens...</p> : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Ordem</th><th className="px-4 py-3">Produto / bloco</th><th className="px-4 py-3">Produção</th><th className="px-4 py-3">Defeitos</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Atualizada em</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((order) => {
                  const target = Number(order.target_quantity || 0);
                  const produced = Number(order.produced_quantity || 0);
                  const progress = target > 0 ? Math.min(100, (produced / target) * 100) : 0;
                  return <tr key={order.id}>
                    <td className="whitespace-nowrap px-4 py-4 font-bold text-blue-800">{order.order_number || `#${order.id}`}</td>
                    <td className="px-4 py-4"><p className="font-semibold text-slate-800">Bloco {order.block_type || "—"}</p><p className="text-xs text-slate-500">Base/tampa: {order.base_color || order.lid_color || "—"} · {Array.isArray(order.boxes) ? order.boxes.length : BLOCK_SIZES[order.block_type] || 0} caixinha(s)</p></td>
                    <td className="min-w-44 px-4 py-4"><div className="flex items-center justify-between gap-3 text-xs"><span className="font-semibold text-slate-700">{formatNumber(produced)} / {formatNumber(target)}</span><span className="text-slate-500">{formatNumber(progress)}%</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600" style={{ width: `${progress}%` }} /></div></td>
                    <td className="px-4 py-4 font-semibold text-rose-700">{formatNumber(order.defective_quantity)}</td>
                    <td className="px-4 py-4"><div className="flex flex-col items-start gap-2"><StatusBadge status={order.status} /><select aria-label={`Atualizar status da ordem ${order.order_number || order.id}`} value={order.status || "PENDING"} onChange={(event) => updateOrderStatus(order.id, event.target.value)} className="max-w-40 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"><option value="PENDING">PENDING</option><option value="IN_PROGRESS">IN_PROGRESS</option><option value="COMPLETED">COMPLETED</option><option value="CANCELLED">CANCELLED</option><option value="FAILED">FAILED</option></select></div></td>
                    <td className="whitespace-nowrap px-4 py-4 text-xs text-slate-500">{formatDate(order.updated_at || order.created_at)}</td>
                  </tr>;
                })}
                {!orders.length && <tr><td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-400">Nenhuma ordem retornada pelo MES.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="grid gap-6 xl:grid-cols-[0.85fr_1.15fr]">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <SectionHeader icon={Boxes} title="Capacidade fixa da máquina" description="GET /api/v1/mes/inventory. O MES informa capacidade instalada, não saldo contábil." />
          <div className="space-y-3">
            {inventory.map((item) => <div key={item.id} className="flex items-center justify-between gap-4 rounded-xl bg-slate-50 p-3"><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-800">{item.item_name}</p><p className="text-xs text-slate-500">{item.category} · {item.color}</p></div><div className="shrink-0 text-right"><p className="text-lg font-bold text-slate-900">{formatNumber(item.current_quantity)}</p><p className="text-[11px] text-slate-500">{item.unit || "unidades"}</p></div></div>)}
            {!inventory.length && <p className="text-sm text-slate-400">Capacidade fixa indisponível.</p>}
          </div>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <SectionHeader icon={Package} title="Processamento de caixinhas" description="Registre o QR Code na ordem correspondente para avançar a produção." />
          <form onSubmit={processPiece} className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium text-slate-700">Ordem<select required value={pieceForm.order_id} onChange={(event) => setPieceForm((previous) => ({ ...previous, order_id: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"><option value="">Selecione uma OP</option>{orders.filter((order) => !["COMPLETED", "CANCELLED", "FAILED"].includes(order.status)).map((order) => <option key={order.id} value={order.id}>{order.order_number || `#${order.id}`}</option>)}</select></label>
            <label className="text-sm font-medium text-slate-700">QR Code<input required value={pieceForm.qr_code} onChange={(event) => setPieceForm((previous) => ({ ...previous, qr_code: event.target.value }))} placeholder="Ler ou digitar QR Code" className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5" /></label>
            <button type="submit" disabled={pieceBusy || !orders.length} className="rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 sm:col-span-2">{pieceBusy ? "Enviando..." : "Registrar processamento"}</button>
          </form>
          <p className="mt-3 text-xs text-slate-500">A criação da ordem configura o número de caixinhas conforme o tipo UNICO, DUPLO ou TRIPLO.</p>
        </article>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <SectionHeader icon={Search} title="Rastreabilidade de peças" description="Inspecione as caixinhas processadas e registre a expedição das aprovadas." />
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_220px]"><label className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" /><input value={pieceSearch} onChange={(event) => setPieceSearch(event.target.value)} placeholder="Buscar QR Code" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm" /></label><select value={pieceFilter} onChange={(event) => setPieceFilter(event.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm"><option value="TODAS">Todos os status</option><option value="IN_PROCESSING">Em processamento</option><option value="INSPECTED_OK">Aprovadas</option><option value="INSPECTED_NOK">Reprovadas</option><option value="EXPEDITED">Expedidas</option></select></div>
        <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">QR Code</th><th className="px-4 py-3">OP ID</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Ações</th></tr></thead><tbody className="divide-y divide-slate-100">{filteredPieces.map((piece) => <tr key={piece.id || piece.qr_code}><td className="px-4 py-3 font-mono text-xs text-slate-700">{piece.qr_code}</td><td className="px-4 py-3 text-slate-600">{piece.production_order_id ?? "—"}</td><td className="px-4 py-3"><StatusBadge status={piece.status} /></td><td className="px-4 py-3"><div className="flex flex-wrap gap-2">{canWritePieces && piece.status === "IN_PROCESSING" && <><button type="button" disabled={pieceBusy} onClick={() => inspectPiece(piece.qr_code, "INSPECTED_OK")} className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 disabled:opacity-50">Aprovar</button><button type="button" disabled={pieceBusy} onClick={() => inspectPiece(piece.qr_code, "INSPECTED_NOK")} className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 disabled:opacity-50">Reprovar</button></>}{canWritePieces && piece.status === "INSPECTED_OK" && <button type="button" disabled={pieceBusy} onClick={() => expeditePiece(piece.qr_code)} className="rounded-lg bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-700 disabled:opacity-50">Registrar expedição</button>}{!canWritePieces ? <span className="text-xs text-slate-400">Inspeção/expedição: ENGINEER ou ADMIN</span> : piece.status !== "IN_PROCESSING" && piece.status !== "INSPECTED_OK" && <span className="text-xs text-slate-400">Sem ação pendente</span>}</div></td></tr>)}{!filteredPieces.length && <tr><td colSpan={4} className="px-4 py-8 text-center text-sm text-slate-400">Nenhuma peça encontrada.</td></tr>}</tbody></table></div>
      </section>

      <footer className="flex flex-col justify-between gap-2 border-t border-slate-200 py-4 text-xs text-slate-500 sm:flex-row"><span>Grupo 4 · Integração do MES Grupo 3</span><span>Última consulta: {lastUpdate ? lastUpdate.toLocaleTimeString("pt-BR") : "—"}</span><span>SSE: snapshot das 50 ordens · OEE REST (55 s) · telemetria esteira REST (30 s)</span></footer>

      {showOrderForm && <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-sm"><section className="my-6 w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl">
        <div className="mb-5 flex items-start justify-between gap-3"><div><h3 className="text-xl font-bold text-slate-900">Nova ordem de produção</h3><p className="mt-1 text-sm text-slate-500">Preencha o contrato atual: tipo de bloco, cor da base e composição das caixinhas.</p></div><button type="button" onClick={() => setShowOrderForm(false)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Fechar"><XCircle className="h-5 w-5" /></button></div>
        <form onSubmit={createOrder} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-semibold text-slate-700">Tipo de bloco<select value={newOrder.block_type} onChange={(event) => changeBlockType(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"><option value="UNICO">Único · 1 caixinha</option><option value="DUPLO">Duplo · 2 caixinhas</option><option value="TRIPLO">Triplo · 3 caixinhas</option></select></label><label className="text-sm font-semibold text-slate-700">Cor da base / tampa<select value={newOrder.base_color} onChange={(event) => setNewOrder((previous) => ({ ...previous, base_color: event.target.value }))} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"><option value="PRETA">Preta</option><option value="VERMELHA">Vermelha</option></select></label></div>
          <div className="space-y-3">{newOrder.boxes.map((box, boxIndex) => <div key={boxIndex} className="rounded-xl border border-slate-200 p-4"><p className="mb-3 text-sm font-bold text-slate-800">Caixinha {boxIndex + 1}</p><div className="grid gap-3 sm:grid-cols-3">{box.map((color, colorIndex) => <label key={colorIndex} className="text-xs font-semibold text-slate-600">Plaquinha {colorIndex + 1}<select value={color} onChange={(event) => updatePlaqueColor(boxIndex, colorIndex, event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm">{COLORS.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>)}</div></div>)}</div>
          <p className="rounded-lg bg-blue-50 p-3 text-xs text-blue-900">O MES gera o número da OP e calcula a quantidade alvo a partir do tipo de bloco. Cada caixinha exige três cores de plaquinhas.</p>
          <div className="flex justify-end gap-3 pt-2"><button type="button" onClick={() => setShowOrderForm(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600">Cancelar</button><button type="submit" disabled={orderSaving} className="rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">{orderSaving ? "Salvando..." : "Cadastrar ordem"}</button></div>
        </form>
      </section></div>}
    </div>
  );
}
