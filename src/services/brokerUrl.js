// Monta a URL do broker WSS sem nunca guardar token em variável VITE_.
// A base pública (ex.: wss://smart40-broker.onrender.com) vem de VITE_WS_URL;
// o token de teste do grupo (ex.: unidade1-grupo4) é digitado pelo operador e
// fica só em sessionStorage, conforme as regras transversais do roteiro.

export function buildBrokerUrl(baseUrl, token, origin = "https://localhost") {
  const base = String(baseUrl || "").trim();
  if (!base) return { url: null, reason: "no_url" };

  const url = new URL(base, origin);
  if (url.protocol === "http:") url.protocol = "ws:";
  if (url.protocol === "https:") url.protocol = "wss:";
  if (!["ws:", "wss:"].includes(url.protocol)) {
    return { url: null, reason: "bad_protocol" };
  }

  const cleanToken = String(token || "").trim();
  if (cleanToken && !url.searchParams.has("token")) url.searchParams.set("token", cleanToken);
  if (!url.searchParams.get("token")) return { url: null, reason: "no_token" };
  return { url: url.toString(), reason: null };
}
