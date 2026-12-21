const API_ROOT = "/api";
const REFRESH_STORAGE_KEY = "smart40_refresh_token";
const USER_STORAGE_KEY = "smart40_session_user";
const SESSION_DATA_KEYS = [
  "smart40_plant_last_state",
  "smart40_cobot_last_state",
  "smart40_mes_cart",
  "smart40_mes_dashboard_cache",
  "smart40_ws_token",
];

let accessToken = null;
let refreshToken = readStoredRefreshToken();
let refreshInFlight = null;

function readStoredRefreshToken() {
  try {
    return window.sessionStorage.getItem(REFRESH_STORAGE_KEY);
  } catch {
    return null;
  }
}

function persistRefreshToken(value) {
  refreshToken = value || null;
  try {
    if (refreshToken) window.sessionStorage.setItem(REFRESH_STORAGE_KEY, refreshToken);
    else window.sessionStorage.removeItem(REFRESH_STORAGE_KEY);
  } catch {
    // O token continua em memória durante a aba.
  }
}

function decodeJwtPayload(token) {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const binary = window.atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

function getNestedValue(payload, names) {
  if (!payload || typeof payload !== "object") return null;
  for (const name of names) {
    if (typeof payload[name] === "string" && payload[name].trim()) return payload[name];
  }
  for (const nestedKey of ["data", "tokens", "session", "result"]) {
    const nested = payload[nestedKey];
    if (nested && typeof nested === "object") {
      const found = getNestedValue(nested, names);
      if (found) return found;
    }
  }
  return null;
}

function applyTokenPayload(payload) {
  const nextAccessToken = getNestedValue(payload, ["access_token", "accessToken", "token", "jwt"]);
  const nextRefreshToken = getNestedValue(payload, ["refresh_token", "refreshToken"]);

  if (nextAccessToken) accessToken = nextAccessToken;
  if (nextRefreshToken) persistRefreshToken(nextRefreshToken);

  return { accessToken: nextAccessToken || accessToken, refreshToken: nextRefreshToken || refreshToken };
}

async function readResponseBody(response) {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) return response.json().catch(() => ({}));
  const text = await response.text().catch(() => "");
  return text ? { message: text } : {};
}

function getErrorMessage(payload, fallback) {
  const detail = payload?.detail;
  return (
    (typeof detail === "string" ? detail : detail?.message) ||
    payload?.message || payload?.erro || payload?.error || payload?.mensagem || fallback
  );
}

function safeRequestPath(input) {
  // Registra apenas o caminho, nunca query string (SSE pode carregar token nela).
  const raw = typeof input === "string" ? input : input?.url || "";
  return String(raw).split("?")[0].replace(/^https?:\/\/[^/]+/i, "") || "/";
}

function normalizeUser(payload, usernameHint = "") {
  const tokenClaims = decodeJwtPayload(accessToken);
  const nestedUser =
    payload?.user ||
    payload?.profile ||
    payload?.data?.user ||
    payload?.data?.profile ||
    (payload?.usuario && typeof payload.usuario === "object" ? payload.usuario : null) ||
    {};

  // No contrato do Grupo 5, `usuario` é uma string e `role`/`origem`
  // são campos de primeiro nível na resposta do login e do refresh.
  return {
    username:
      (typeof payload?.usuario === "string" ? payload.usuario : "") ||
      nestedUser.username ||
      nestedUser.usuario ||
      nestedUser.name ||
      nestedUser.nome ||
      usernameHint ||
      tokenClaims?.usuario ||
      tokenClaims?.sub ||
      "Usuário autenticado",
    role:
      payload?.role ||
      payload?.perfil ||
      nestedUser.role ||
      nestedUser.perfil ||
      nestedUser.profile ||
      tokenClaims?.role ||
      "",
    origem: payload?.origem || nestedUser.origem || tokenClaims?.origem || "",
  };
}

export function getAccessToken() {
  return accessToken;
}

export function getSessionUser() {
  try {
    const stored = window.sessionStorage.getItem(USER_STORAGE_KEY);
    return stored ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
}

export function saveSessionUser(user) {
  try {
    if (user) window.sessionStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    else window.sessionStorage.removeItem(USER_STORAGE_KEY);
  } catch {
    // A sessão permanece válida em memória até a aba ser encerrada.
  }
}

export async function login(username, password) {
  // Evita reutilizar uma sessão antiga ao iniciar uma nova autenticação.
  accessToken = null;
  persistRefreshToken(null);
  saveSessionUser(null);

  // Contrato oficial do Grupo 5: POST /api/auth/login recebe { usuario, senha }.
  const response = await fetch(`${API_ROOT}/auth/login`, {
    method: "POST",
    credentials: "include",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ usuario: username, senha: password }),
    cache: "no-store",
  });

  const payload = await readResponseBody(response);
  if (!response.ok) {
    let fallback = "Não foi possível entrar. Verifique as credenciais e tente novamente.";
    if (response.status === 400) fallback = "Informe usuário e senha válidos.";
    if (response.status === 401) fallback = "Usuário ou senha inválidos.";
    if (response.status === 404 || response.status === 501) fallback = "A rota de login não está disponível no gateway do Grupo 5.";
    if (response.status === 429) fallback = "Muitas tentativas de login. Aguarde um minuto antes de tentar novamente.";
    if (response.status >= 500) fallback = "O gateway ou um serviço de autenticação está indisponível. Tente novamente.";
    throw new Error(getErrorMessage(payload, `${fallback} (HTTP ${response.status}).`));
  }

  applyTokenPayload(payload);
  if (!accessToken || !refreshToken) {
    throw new Error("O gateway respondeu, mas não retornou o par access_token/refresh_token esperado pelo contrato do Grupo 5.");
  }

  const user = normalizeUser(payload, username);
  if (!user.role || !user.origem) {
    accessToken = null;
    persistRefreshToken(null);
    throw new Error("O gateway autenticou, mas não retornou role e origem. Confira o contrato de resposta do Grupo 5.");
  }
  saveSessionUser(user);
  return user;
}

export async function refreshSession() {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const storedRefresh = refreshToken || readStoredRefreshToken();
    if (!storedRefresh) {
      return { ok: false, invalid: true, status: null, reason: "missing_refresh_token" };
    }

    const response = await fetch(`${API_ROOT}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: storedRefresh }),
      cache: "no-store",
    }).catch(() => null);

    // Falha de rede ou erro 5xx não prova que o refresh token expirou.
    // A sessão local deve ser preservada para que o usuário não seja expulso
    // quando o Render estiver iniciando ou temporariamente indisponível.
    if (!response) {
      return { ok: false, invalid: false, status: null, reason: "network_error" };
    }
    if (!response.ok) {
      return {
        ok: false,
        invalid: response.status === 401 || response.status === 403,
        status: response.status,
        reason: "refresh_rejected",
      };
    }

    const payload = await readResponseBody(response);
    const nextAccessToken = getNestedValue(payload, ["access_token", "accessToken", "token", "jwt"]);
    const nextRefreshToken = getNestedValue(payload, ["refresh_token", "refreshToken"]);

    // Não reutiliza silenciosamente o par anterior: uma resposta 200 sem os
    // dois tokens não comprova que a rotação da sessão aconteceu.
    if (!nextAccessToken || !nextRefreshToken) {
      return { ok: false, invalid: false, status: response.status, reason: "invalid_refresh_response" };
    }

    accessToken = nextAccessToken;
    persistRefreshToken(nextRefreshToken);
    return { ok: true, invalid: false, status: response.status, payload };
  })();

  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
}

function clearSessionData() {
  try {
    SESSION_DATA_KEYS.forEach((key) => window.sessionStorage.removeItem(key));
  } catch {
    // A limpeza de cache não deve impedir o encerramento da sessão.
  }
}

function notifySessionExpired() {
  accessToken = null;
  persistRefreshToken(null);
  saveSessionUser(null);
  clearSessionData();
  window.dispatchEvent(new CustomEvent("smart40:session-expired"));
}

export async function apiFetch(input, init = {}) {
  const url = typeof input === "string" ? input : input.url;
  const { skipAuthRefresh = false, ...fetchInit } = init;
  const makeRequest = () => {
    const headers = new Headers(fetchInit.headers || {});
    headers.set("Accept", headers.get("Accept") || "application/json");
    if (accessToken && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${accessToken}`);
    return fetch(url, { ...fetchInit, headers, credentials: fetchInit.credentials || "include", cache: fetchInit.cache || "no-store" });
  };

  let response = await makeRequest();
  if (response.status !== 401 || skipAuthRefresh) return response;

  const refreshed = await refreshSession();
  if (!refreshed.ok) {
    if (refreshed.invalid) {
      console.warn(`[auth] Sessão encerrada: ${safeRequestPath(url)} retornou HTTP ${response.status} e /api/auth/refresh foi rejeitado (HTTP ${refreshed.status ?? "sem resposta"}).`);
      notifySessionExpired();
    } else {
      console.warn("A renovação da sessão está temporariamente indisponível; a sessão local foi preservada.", refreshed.status ?? refreshed.reason);
    }
    return response;
  }

  response = await makeRequest();
  // Se o token recém-rotacionado ainda recebe 401, pode haver divergência no
  // serviço upstream/RBAC. Não encerra a sessão automaticamente: a API
  // consumidora poderá exibir o erro sem mandar o usuário de volta ao login.
  if (response.status === 401) {
    console.warn("A API continuou respondendo HTTP 401 após a renovação do token.");
  }
  return response;
}

export async function apiFetchSseWithQueryToken(url, query = {}, init = {}) {
  const buildUrl = () => {
    const params = new URLSearchParams(query);
    // O serviço do Grupo 2 ainda exige access_token na query quando SSE_REQUIRE_AUTH=1.
    // Recria a URL após refresh para não repetir o stream com um token vencido.
    if (accessToken) params.set("access_token", accessToken);
    const serialized = params.toString();
    return serialized ? `${url}${url.includes("?") ? "&" : "?"}${serialized}` : url;
  };

  const requestOptions = { ...init, skipAuthRefresh: true };
  let response = await apiFetch(buildUrl(), requestOptions);
  if (response.status !== 401) return response;

  const refreshed = await refreshSession();
  if (!refreshed.ok) {
    if (refreshed.invalid) {
      console.warn(`[auth] Sessão encerrada: ${safeRequestPath(url)} retornou HTTP ${response.status} e /api/auth/refresh foi rejeitado (HTTP ${refreshed.status ?? "sem resposta"}).`);
      notifySessionExpired();
    } else {
      console.warn("A renovação da sessão para o SSE está temporariamente indisponível; a sessão local foi preservada.", refreshed.status ?? refreshed.reason);
    }
    return response;
  }

  response = await apiFetch(buildUrl(), requestOptions);
  if (response.status === 401) {
    console.warn("O endpoint SSE continuou respondendo HTTP 401 após a renovação do token.");
  }
  return response;
}

export async function apiJson(url, init = {}) {
  const response = await apiFetch(url, init);
  const payload = await readResponseBody(response);
  if (!response.ok) {
    throw new Error(getErrorMessage(payload, `A API respondeu HTTP ${response.status}.`));
  }
  return payload;
}

export async function logout() {
  const refreshToRevoke = refreshToken || readStoredRefreshToken();

  const revokeOnGateway = async () => {
    if (!accessToken || !refreshToRevoke) return null;
    return fetch(`${API_ROOT}/auth/logout`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ refresh_token: refreshToRevoke }),
      credentials: "include",
      cache: "no-store",
    });
  };

  try {
    let response = await revokeOnGateway();

    // Se o access token expirou, renova uma vez e tenta revogar o novo par.
    const refreshResult = response?.status === 401 ? await refreshSession() : null;
    if (refreshResult?.ok) {
      const rotatedRefresh = refreshToken || readStoredRefreshToken();
      response = await fetch(`${API_ROOT}/auth/logout`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ refresh_token: rotatedRefresh }),
        credentials: "include",
        cache: "no-store",
      });
    }

    if (response && !response.ok && response.status !== 401) {
      console.warn(`O gateway respondeu HTTP ${response.status} ao encerrar a sessão.`);
    }
  } catch (error) {
    // O logout local deve ocorrer mesmo quando o gateway estiver indisponível.
    console.warn("Não foi possível confirmar a revogação da sessão no gateway.", error);
  } finally {
    accessToken = null;
    persistRefreshToken(null);
    saveSessionUser(null);
    clearSessionData();
  }
}

export async function restoreSession() {
  const previousUser = getSessionUser();
  if (!previousUser) return null;

  const restored = await refreshSession();
  if (!restored.ok) {
    if (restored.invalid) {
      await logout();
      return null;
    }
    console.warn("Não foi possível validar a sessão agora; os dados locais foram preservados para nova tentativa.", restored.status ?? restored.reason);
    return previousUser;
  }

  // Alguns gateways não repetem role/origem no payload do refresh nem nas
  // claims do JWT. Preserva os dados confiáveis já recebidos no login.
  const claimsUser = normalizeUser({}, previousUser.username);
  const user = {
    ...previousUser,
    ...claimsUser,
    role: claimsUser.role || previousUser.role || "",
    origem: claimsUser.origem || previousUser.origem || "",
  };
  saveSessionUser(user);
  return user;
}

export async function consumeSse(response, onEvent, signal) {
  if (!response.body?.getReader) throw new Error("Este navegador não oferece suporte à leitura do SSE.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const dispatchFrame = (frame) => {
    const lines = frame.split(/\r?\n/);
    let event = "message";
    let id;
    const dataLines = [];
    for (const line of lines) {
      if (!line || line.startsWith(":")) continue;
      const separator = line.indexOf(":");
      const field = separator === -1 ? line : line.slice(0, separator);
      const value = separator === -1 ? "" : line.slice(separator + 1).replace(/^ /, "");
      if (field === "event") event = value || "message";
      if (field === "id") id = value;
      if (field === "data") dataLines.push(value);
    }
    if (dataLines.length) onEvent({ event, id, data: dataLines.join("\n") });
  };

  try {
    while (!signal?.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary;
      while ((boundary = buffer.search(/\r?\n\r?\n/)) !== -1) {
        const frame = buffer.slice(0, boundary);
        const separatorLength = buffer.slice(boundary).startsWith("\r\n\r\n") ? 4 : 2;
        buffer = buffer.slice(boundary + separatorLength);
        dispatchFrame(frame);
      }
    }
  } finally {
    try { await reader.cancel(); } catch { /* stream encerrado */ }
  }
}
