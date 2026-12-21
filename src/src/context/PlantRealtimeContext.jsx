import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "../services/api";
import { buildBrokerUrl } from "../services/brokerUrl";
import { can } from "../services/permissions";

const PlantRealtimeContext = createContext(null);
const STORAGE_KEY = "smart40_plant_last_state";
// Base pública do broker (sem token). O token de teste do grupo é informado em sessão.
const WS_BASE = (import.meta.env.VITE_WS_URL || "wss://iot-clp-siemens-e-ingest-de-telemetria.onrender.com/ws").trim();
const TOKEN_KEY = "smart40_ws_token";
const INITIAL_RETRY_MS = 1000;
const MAX_RETRY_MS = 32000;

function readStoredBrokerToken() {
  try {
    return window.sessionStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

function readInitialTelemetry() {
  try {
    const value = window.sessionStorage.getItem(STORAGE_KEY);
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

function mergeTelemetry(previous, incoming) {
  const source = incoming?.data && typeof incoming.data === "object" ? incoming.data : incoming;
  if (!source || typeof source !== "object" || Array.isArray(source)) return previous;
  return {
    ...(previous || {}),
    ...source,
    buttons: source.buttons ? { ...(previous?.buttons || {}), ...source.buttons } : previous?.buttons,
    stations: source.stations ? { ...(previous?.stations || {}), ...source.stations } : previous?.stations,
    estacoes: source.estacoes ? { ...(previous?.estacoes || {}), ...source.estacoes } : previous?.estacoes,
    esteira: source.esteira ? { ...(previous?.esteira || {}), ...source.esteira } : previous?.esteira,
    roboUR: source.roboUR ? { ...(previous?.roboUR || {}), ...source.roboUR } : previous?.roboUR,
    presence: source.presence ? { ...(previous?.presence || {}), ...source.presence } : previous?.presence,
    flags: source.flags ? { ...(previous?.flags || {}), ...source.flags } : previous?.flags,
  };
}

function isAckMessage(payload) {
  return payload?.tipo === "ack" || payload?.type === "ack";
}

function detectPhysicalEmergency(current = {}) {
  const machineState = String(current.machine_state || current.system_status || "").toUpperCase();
  const stations = current.estacoes || current.stations || {};
  return Boolean(
    current.buttons?.emergency_active === true ||
    current.buttons?.emergency_pressed === true ||
    current.emergency_active === true ||
    ["EMERGENCY", "EMERGENCY_STOP", "EMERGENCIA"].includes(machineState) ||
    Object.values(stations).some((station) => {
      const value = typeof station === "string" ? station : station?.status;
      return ["EMERGENCIA", "EMERGENCY", "EMERGENCY_STOP"].includes(String(value || "").toUpperCase());
    })
  );
}

export function PlantRealtimeProvider({ children, user }) {
  const [telemetry, setTelemetry] = useState(readInitialTelemetry);
  const telemetryRef = useRef(telemetry);
  const role = user?.role;
  const canReadTelemetry = can(role, "telemetryRead");
  const canCommand = can(role, "plantCommand");
  const [brokerToken, setBrokerTokenState] = useState(readStoredBrokerToken);
  const [wsNonce, setWsNonce] = useState(0);
  const wsTarget = useMemo(() => buildBrokerUrl(WS_BASE, brokerToken, window.location.origin), [brokerToken]);
  const [restAvailable, setRestAvailable] = useState(false);
  const [rawStatus, setConnectionStatus] = useState("connecting");
  // Sem URL válida o WebSocket não é aberto; o token pode ser opcional conforme WS_TOKEN do G1.
  const connectionStatus = !WS_BASE ? (restAvailable ? "fallback" : "pending") : !wsTarget.url ? "pending" : rawStatus;
  const connectionStatusRef = useRef(connectionStatus);
  const [lastUpdate, setLastUpdate] = useState(null);
  const [lastRestUpdate, setLastRestUpdate] = useState(null);
  const [lastMessage, setLastMessage] = useState(
    !WS_BASE
      ? "URL WebSocket ainda não configurada. O front tentará consultar a telemetria por REST."
      : "Conectando ao WebSocket da Planta N2..."
  );
  const [lastAck, setLastAck] = useState(null);
  const [pendingCommand, setPendingCommand] = useState(null);
  const [backoffMs, setBackoffMs] = useState(INITIAL_RETRY_MS);
  const socketRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const reconnectDelayRef = useRef(INITIAL_RETRY_MS);
  const pollTimerRef = useRef(null);
  const mountedRef = useRef(false);
  const commandSequenceRef = useRef(0);
  const pendingCommandRef = useRef(null);
  const pendingCommandTimerRef = useRef(null);

  const publishTelemetry = useCallback((incoming, source) => {
    const merged = mergeTelemetry(telemetryRef.current, incoming);
    if (!merged) return;
    telemetryRef.current = merged;
    setTelemetry(merged);
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // A interface mantém o último estado em memória se sessionStorage estiver indisponível.
    }
    const timestamp = incoming?.timestamp || incoming?.data?.timestamp || Date.now();
    setLastUpdate(new Date(timestamp));
    if (source === "rest") setLastRestUpdate(new Date(timestamp));
  }, []);

  useEffect(() => {
    connectionStatusRef.current = connectionStatus;
  }, [connectionStatus]);

  const refreshRestTelemetry = useCallback(async () => {
    if (!canReadTelemetry) {
      setRestAvailable(false);
      return false;
    }
    try {
      const response = await apiFetch("/api/v1/telemetry/status");
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          setLastMessage(`Telemetria REST sem autorização (HTTP ${response.status}). Confira o perfil JWT no gateway.`);
        } else if (response.status === 404) {
          setLastMessage("O serviço IoT ainda não possui telemetria registrada.");
        } else {
          setLastMessage(`Consulta REST da telemetria respondeu HTTP ${response.status}.`);
        }
        setRestAvailable(false);
        return false;
      }
      const payload = await response.json();
      publishTelemetry(payload, "rest");
      setRestAvailable(true);
      if (connectionStatusRef.current !== "online") {
        setConnectionStatus(WS_BASE ? "offline" : "fallback");
        setLastMessage("Modo degradado: telemetria atualizada pela API REST. Comandos WebSocket permanecem indisponíveis.");
      }
      return true;
    } catch (error) {
      setRestAvailable(false);
      if (connectionStatusRef.current !== "online") {
        setConnectionStatus(WS_BASE ? "offline" : "pending");
        setLastMessage(error instanceof Error ? error.message : "Falha na consulta REST da telemetria.");
      }
      return false;
    }
  }, [publishTelemetry, canReadTelemetry]);

  useEffect(() => {
    mountedRef.current = true;
    const first = window.setTimeout(refreshRestTelemetry, 0);
    if (canReadTelemetry) pollTimerRef.current = window.setInterval(refreshRestTelemetry, 5000);
    return () => {
      mountedRef.current = false;
      window.clearTimeout(first);
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    };
  }, [refreshRestTelemetry, canReadTelemetry]);

  useEffect(() => {
    if (!wsTarget.url) return undefined;
    const targetUrl = wsTarget.url;
    reconnectDelayRef.current = INITIAL_RETRY_MS;

    let active = true;

    const scheduleReconnect = (reason) => {
      if (!active || reconnectTimerRef.current) return;
      setConnectionStatus("offline");
      const delay = reconnectDelayRef.current;
      setBackoffMs(delay);
      setLastMessage(`${reason || "WebSocket indisponível"}. Nova tentativa em ${delay / 1000}s; fallback REST ativo.`);
      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = null;
        reconnectDelayRef.current = Math.min(reconnectDelayRef.current * 2, MAX_RETRY_MS);
        connect();
      }, delay);
    };

    const connect = () => {
      if (!active || !mountedRef.current) return;
      if (socketRef.current && [WebSocket.OPEN, WebSocket.CONNECTING].includes(socketRef.current.readyState)) return;
      setConnectionStatus("connecting");
      let socket;
      try {
        socket = new WebSocket(targetUrl);
        socketRef.current = socket;
      } catch (error) {
        setLastMessage(error instanceof Error ? error.message : "Não foi possível abrir o WebSocket.");
        scheduleReconnect("URL WebSocket inválida");
        return;
      }

      socket.onopen = () => {
        if (!active || socketRef.current !== socket) return;
        reconnectDelayRef.current = INITIAL_RETRY_MS;
        setBackoffMs(INITIAL_RETRY_MS);
        setConnectionStatus("online");
        setLastMessage("WebSocket conectado. Recebendo telemetria da Planta N2.");
      };

      socket.onmessage = (event) => {
        if (!active || socketRef.current !== socket) return;
        try {
          const payload = JSON.parse(event.data);
          if (isAckMessage(payload)) {
            setLastAck(payload);
            const pending = pendingCommandRef.current;
            if (!pending || !payload.id || pending.id === payload.id) {
              if (pendingCommandTimerRef.current) {
                window.clearTimeout(pendingCommandTimerRef.current);
                pendingCommandTimerRef.current = null;
              }
              pendingCommandRef.current = null;
              setPendingCommand(null);
            }
            const ackMode = String(payload.modo || payload.mode || "").toUpperCase();
            const readOnlyClpAck = payload.aceito === false && ackMode === "CLP";
            setLastMessage(readOnlyClpAck
              ? `ACK recebido: ${payload.acao || "comando"}. Modo CLP somente leitura; nenhum comando foi escrito na bancada.`
              : payload.aceito === true
                ? `ACK recebido: ${payload.acao || "comando"} aceito${payload.modo ? ` no modo ${payload.modo}` : ""}.`
                : `ACK recebido: ${payload.acao || "comando"} recusado${payload.motivo ? ` — ${payload.motivo}` : "."}`);
            return;
          }
          publishTelemetry(payload, "websocket");
          setLastMessage("Telemetria recebida pelo WebSocket.");
        } catch {
          setLastMessage("O WebSocket enviou uma mensagem que não é JSON válido.");
        }
      };

      socket.onerror = () => {
        if (active && socketRef.current === socket) {
          setLastMessage("Falha de comunicação com o broker WebSocket. O fallback REST continua ativo.");
        }
      };

      socket.onclose = (event) => {
        if (!active || socketRef.current !== socket) return;
        socketRef.current = null;
        if (pendingCommandTimerRef.current) {
          window.clearTimeout(pendingCommandTimerRef.current);
          pendingCommandTimerRef.current = null;
        }
        pendingCommandRef.current = null;
        setPendingCommand(null);
        if (event.code === 4001) {
          setConnectionStatus("auth_error");
          setLastMessage("WebSocket recusou a conexão (código 4001): token do broker inválido ou ausente. Solicite a credencial/URL correta ao Grupo 1. O fallback REST continua ativo.");
          return;
        }
        scheduleReconnect(`WebSocket encerrado (código ${event.code || "desconhecido"})`);
      };
    };

    connect();
    return () => {
      active = false;
      if (pendingCommandTimerRef.current) {
        window.clearTimeout(pendingCommandTimerRef.current);
        pendingCommandTimerRef.current = null;
      }
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (socketRef.current) {
        const socket = socketRef.current;
        socketRef.current = null;
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        if ([WebSocket.OPEN, WebSocket.CONNECTING].includes(socket.readyState)) socket.close();
      }
    };
  }, [publishTelemetry, wsTarget.url, wsNonce]);

  const setBrokerToken = useCallback((value) => {
    const clean = String(value || "").trim();
    try {
      if (clean) window.sessionStorage.setItem(TOKEN_KEY, clean);
      else window.sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      // O token continua em memória durante a aba.
    }
    setBrokerTokenState(clean);
    setWsNonce((previous) => previous + 1);
    if (clean) setLastMessage("Token do broker informado. Conectando ao WebSocket...");
  }, []);

  const sendCommand = useCallback((action) => {
    if (!canCommand) {
      setLastMessage(`Comando bloqueado: o perfil ${String(role || "não identificado").toUpperCase()} não possui permissão de comando operacional (RBAC).`);
      return false;
    }
    if (action === "EMERGENCY_STOP") {
      if (!window.confirm("ATENÇÃO: confirmar PARADA DE EMERGÊNCIA? A emergência física sempre prevalece.")) return false;
      if (!window.confirm("Confirma o envio do comando de emergência ao broker?")) return false;
    }

    const current = telemetryRef.current || {};
    if (detectPhysicalEmergency(current)) {
      setLastMessage("Comando de software bloqueado: a emergência física está ativa e prevalece sobre qualquer comando remoto.");
      return false;
    }
    if (current.edge_online === false) {
      setLastMessage("Comando bloqueado: a borda IoT informa que está desconectada. Aguarde a recuperação da comunicação e confirme a condição da planta.");
      return false;
    }

    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setLastMessage("Comando não enviado: WebSocket indisponível. A consulta REST segue ativa, mas não substitui o canal de comando.");
      return false;
    }

    commandSequenceRef.current += 1;
    const id = `g4-${Date.now()}-${commandSequenceRef.current}`;
    const envelope = { acao: action, origem: "unidade1-grupo4", id };
    try {
      socket.send(JSON.stringify(envelope));
      const sentAt = Date.now();
      pendingCommandRef.current = { id, action, sentAt };
      setPendingCommand({ id, action, sentAt });
      if (pendingCommandTimerRef.current) window.clearTimeout(pendingCommandTimerRef.current);
      pendingCommandTimerRef.current = window.setTimeout(() => {
        if (pendingCommandRef.current?.id !== id) return;
        pendingCommandRef.current = null;
        setPendingCommand(null);
        setLastMessage(`Sem ACK do comando ${action} após 8 segundos. Confira o estado do broker e não repita o comando sem verificar a planta.`);
      }, 8000);
      setLastMessage(`Comando ${action} enviado. Aguardando ACK do Grupo 1...`);
      return true;
    } catch {
      setLastMessage("Não foi possível enviar o comando ao broker WebSocket.");
      return false;
    }
  }, [canCommand, role]);

  const physicalEmergency = useMemo(() => detectPhysicalEmergency(telemetry || {}), [telemetry]);

  const value = useMemo(() => ({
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
    canCommand,
    canReadTelemetry,
    hasBrokerToken: Boolean(brokerToken),
    setBrokerToken,
  }), [telemetry, connectionStatus, lastUpdate, lastRestUpdate, lastMessage, lastAck, pendingCommand, backoffMs, restAvailable, physicalEmergency, refreshRestTelemetry, sendCommand, canCommand, canReadTelemetry, brokerToken, setBrokerToken]);

  return <PlantRealtimeContext.Provider value={value}>{children}</PlantRealtimeContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePlantRealtime() {
  const context = useContext(PlantRealtimeContext);
  if (!context) throw new Error("usePlantRealtime precisa ser usado dentro de PlantRealtimeProvider.");
  return context;
}
