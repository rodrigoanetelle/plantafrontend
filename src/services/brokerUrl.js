// Monta a URL do WebSocket público do Grupo 1.
// O token é opcional: o serviço só o exige quando WS_TOKEN estiver ativo.
// Quando fornecido pelo operador, ele permanece apenas na sessão do navegador.
export function buildBrokerUrl(baseUrl, token = "", origin = "https://localhost") {
  const base = String(baseUrl || "").trim();
  if (!base) return { url: null, reason: "no_url" };

  let url;
  try {
    url = new URL(base, origin);
  } catch {
    return { url: null, reason: "bad_url" };
  }

  if (url.protocol === "http:") url.protocol = "ws:";
  if (url.protocol === "https:") url.protocol = "wss:";
  if (!["ws:", "wss:"].includes(url.protocol)) {
    return { url: null, reason: "bad_protocol" };
  }

  const cleanToken = String(token || "").trim();
  if (cleanToken && !url.searchParams.has("token")) url.searchParams.set("token", cleanToken);
  if (!cleanToken && url.searchParams.has("token")) url.searchParams.delete("token");

  return { url: url.toString(), reason: null };
}
