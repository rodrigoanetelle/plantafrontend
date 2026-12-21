import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, PackagePlus, ShoppingCart, Trash2 } from "lucide-react";
import { apiFetch } from "../services/api";
import { usePlantRealtime } from "../context/PlantRealtimeContext";

const MES_ORDERS = "/api/v1/mes/orders";
const BLOCKS = [
  { value: "UNICO", title: "Bloco Único", detail: "1 caixinha · 3 plaquinhas" },
  { value: "DUPLO", title: "Bloco Duplo", detail: "2 caixinhas · 6 plaquinhas" },
  { value: "TRIPLO", title: "Bloco Triplo", detail: "3 caixinhas · 9 plaquinhas" },
];
const BLOCK_SIZES = { UNICO: 1, DUPLO: 2, TRIPLO: 3 };
const COLORS = ["PRETA", "VERMELHA", "BRANCA", "AMARELA", "VERDE", "AZUL"];
const CART_STORAGE_KEY = "smart40_mes_cart";

function readCart() {
  try {
    const cached = window.sessionStorage.getItem(CART_STORAGE_KEY);
    const parsed = cached ? JSON.parse(cached) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function makeBoxes(blockType) {
  return Array.from({ length: BLOCK_SIZES[blockType] }, () => ["VERMELHA", "BRANCA", "AZUL"]);
}

function formatOrder(result) {
  const data = result?.data?.order || result?.data || result?.order || result;
  return data?.order_number || (data?.id ? `#${data.id}` : "OP criada");
}

export default function EcommerceStore({ user }) {
  const role = String(user?.role || "").toUpperCase();
  const canCheckout = ["MANAGER", "ADMIN"].includes(role);
  const [blockType, setBlockType] = useState("UNICO");
  const [baseColor, setBaseColor] = useState("PRETA");
  const [boxes, setBoxes] = useState(makeBoxes("UNICO"));
  const [cart, setCart] = useState(readCart);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [createdOrders, setCreatedOrders] = useState([]);
  const [startBelt, setStartBelt] = useState(true);
  const [startNote, setStartNote] = useState("");
  const { sendCommand, canCommand, connectionStatus, pendingCommand, lastAck } = usePlantRealtime();

  const totalBoxes = useMemo(() => cart.reduce((sum, item) => sum + item.boxes.length, 0), [cart]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // O pedido permanece em memória mesmo quando sessionStorage não estiver disponível.
    }
  }, [cart]);

  const changeBlockType = (value) => {
    setBlockType(value);
    setBoxes((previous) => {
      const next = makeBoxes(value);
      return next.map((box, index) => previous[index] ? [...previous[index]] : box);
    });
  };

  const changePlaque = (boxIndex, colorIndex, value) => {
    setBoxes((previous) => previous.map((box, index) => index === boxIndex
      ? box.map((color, itemIndex) => itemIndex === colorIndex ? value : color)
      : box));
  };

  const addToCart = () => {
    const item = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      block_type: blockType,
      base_color: baseColor,
      boxes: boxes.map((plaqueColors) => [...plaqueColors]),
    };
    setCart((previous) => [...previous, item]);
    setMessage(`${BLOCKS.find((item) => item.value === blockType)?.title || blockType} adicionado ao pedido.`);
  };

  const removeFromCart = (id) => setCart((previous) => previous.filter((item) => item.id !== id));

  const finalizeOrder = async () => {
    if (!canCheckout || !cart.length || checkoutBusy) return;
    setCheckoutBusy(true);
    setMessage("");
    setCreatedOrders([]);
    setStartNote("");
    const created = [];
    let completed = 0;

    try {
      for (const item of cart) {
        const response = await apiFetch(MES_ORDERS, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            block_type: item.block_type,
            base_color: item.base_color,
            boxes: item.boxes.map((plaque_colors) => ({ plaque_colors })),
          }),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          const detail = payload?.detail || payload?.message || payload?.erro || payload?.error;
          throw new Error(typeof detail === "string" ? detail : `O MES respondeu HTTP ${response.status}.`);
        }
        created.push(formatOrder(payload));
        completed += 1;
        setCart((previous) => previous.filter((entry) => entry.id !== item.id));
      }

      setCreatedOrders(created);
      setMessage(`${completed} ordem(ns) criada(s) com sucesso no MES.`);

      // Roteiro do professor: finalizar o pedido cria a OP no MES e inicia a esteira.
      // O START segue pelo broker WSS (SIMULADOR); a emergência física sempre prevalece.
      if (startBelt && completed > 0) {
        if (!canCommand) {
          setStartNote("OP criada. O seu perfil não envia comandos à planta: peça a um OPERATOR ou ADMIN para acionar START na IHM Operador.");
        } else if (connectionStatus !== "online") {
          setStartNote("OP criada, mas o START não foi enviado: o WebSocket do broker está offline. Acione START na IHM Operador quando a conexão voltar.");
        } else {
          const sent = sendCommand("START");
          setStartNote(sent ? "Comando START enviado ao broker. Aguardando ACK do Grupo 1..." : "OP criada, mas o START foi bloqueado (emergência física ativa ou borda desconectada). Veja a IHM Operador.");
        }
      }
    } catch (error) {
      setCreatedOrders(created);
      setMessage(completed > 0
        ? `${completed} ordem(ns) foram criadas. A próxima falhou: ${error instanceof Error ? error.message : "erro desconhecido"}. Os itens não enviados permanecem no pedido.`
        : error instanceof Error ? error.message : "Não foi possível finalizar o pedido.");
    } finally {
      setCheckoutBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wider text-blue-700">SMART 4.0 · E-Commerce</p>
        <h2 className="mt-1 text-2xl font-bold text-slate-900">Loja de blocos industriais</h2>
        <p className="mt-2 max-w-3xl text-sm text-slate-500">Configure os blocos e envie o pedido ao MES. Cada configuração adicionada gera uma Ordem de Produção independente ao finalizar.</p>
      </header>

      {!canCheckout && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Seu perfil ({role || "não identificado"}) pode visualizar a loja, mas a matriz RBAC reserva a criação de ordens para MANAGER e ADMIN.</div>}

      {message && <div role="status" className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">{message}</div>}
      {startNote && <div role="status" className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900"><p>{startNote}</p>{pendingCommand?.action === "START" ? <p className="mt-1 font-semibold">Aguardando ACK do START...</p> : lastAck?.acao === "START" && <p className="mt-1 font-semibold">Último ACK do START: {lastAck.aceito ? "ACEITO" : "RECUSADO"}{lastAck.modo ? ` · modo ${lastAck.modo}` : ""}{lastAck.motivo ? ` · ${lastAck.motivo}` : ""}</p>}</div>}
      {createdOrders.length > 0 && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"><p className="font-semibold">Ordens registradas no MES</p><ul className="mt-2 list-inside list-disc">{createdOrders.map((order, index) => <li key={`${order}-${index}`}>{order}</li>)}</ul></div>}

      <section className="grid gap-4 md:grid-cols-3">
        {BLOCKS.map((item) => <article key={item.value} className={`rounded-2xl border bg-white p-5 shadow-sm ${blockType === item.value ? "border-blue-500 ring-2 ring-blue-100" : "border-slate-200"}`}>
          <div className="flex h-24 items-center justify-center rounded-xl bg-slate-50"><span className="text-5xl">{item.value === "UNICO" ? "▰" : item.value === "DUPLO" ? "▰▰" : "▰▰▰"}</span></div>
          <h3 className="mt-4 text-lg font-bold text-slate-900">{item.title}</h3>
          <p className="mt-1 text-sm text-slate-500">{item.detail}</p>
          <button type="button" onClick={() => changeBlockType(item.value)} className={`mt-4 w-full rounded-xl px-4 py-2.5 text-sm font-semibold ${blockType === item.value ? "bg-blue-700 text-white" : "border border-slate-200 text-slate-700 hover:bg-slate-50"}`}>{blockType === item.value ? "Selecionado" : "Configurar"}</button>
        </article>)}
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-center gap-2"><PackagePlus className="h-5 w-5 text-blue-700" /><div><h3 className="text-lg font-bold text-slate-900">Personalizar produto</h3><p className="text-sm text-slate-500">Defina as cores conforme o contrato da API MES.</p></div></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">Tipo de bloco<select value={blockType} onChange={(event) => changeBlockType(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">{BLOCKS.map((item) => <option key={item.value} value={item.value}>{item.title}</option>)}</select></label>
            <label className="text-sm font-semibold text-slate-700">Cor da base / tampa<select value={baseColor} onChange={(event) => setBaseColor(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"><option value="PRETA">PRETA</option><option value="VERMELHA">VERMELHA</option></select></label>
          </div>
          <div className="mt-5 space-y-3">
            {boxes.map((box, boxIndex) => <div key={boxIndex} className="rounded-xl border border-slate-200 p-4"><p className="mb-3 text-sm font-bold text-slate-800">Caixinha {boxIndex + 1}</p><div className="grid gap-3 sm:grid-cols-3">{box.map((color, colorIndex) => <label key={colorIndex} className="text-xs font-semibold text-slate-600">Plaquinha {colorIndex + 1}<select value={color} onChange={(event) => changePlaque(boxIndex, colorIndex, event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm">{COLORS.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>)}</div></div>)}
          </div>
          <button type="button" onClick={addToCart} disabled={!canCheckout} className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-40"><PackagePlus className="h-4 w-4" />Adicionar configuração ao pedido</button>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between"><div className="flex items-center gap-2"><ShoppingCart className="h-5 w-5 text-blue-700" /><h3 className="text-lg font-bold text-slate-900">Meu pedido</h3></div><span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-800">{cart.length} item(ns)</span></div>
          <div className="space-y-3">
            {cart.map((item, index) => <div key={item.id} className="rounded-xl border border-slate-200 p-3"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold text-slate-800">{index + 1}. {BLOCKS.find((block) => block.value === item.block_type)?.title}</p><p className="mt-1 text-xs text-slate-500">Base: {item.base_color} · {item.boxes.length} caixinha(s)</p><p className="mt-1 text-xs text-slate-500">{item.boxes.map((box, boxIndex) => `C${boxIndex + 1}: ${box.join(" / ")}`).join(" · ")}</p></div><button type="button" onClick={() => removeFromCart(item.id)} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Remover configuração"><Trash2 className="h-4 w-4" /></button></div></div>)}
            {!cart.length && <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-400">Nenhum produto adicionado.</p>}
          </div>
          <div className="mt-5 border-t border-slate-100 pt-4"><div className="flex items-center justify-between text-sm"><span className="text-slate-500">Caixinhas solicitadas</span><strong className="text-slate-900">{totalBoxes}</strong></div><p className="mt-2 text-xs text-slate-500">O MES gera o número da OP e calcula a quantidade alvo. Não há preço cadastrado no contrato recebido.</p>
            <label className="mt-3 flex items-start gap-2 text-xs text-slate-600"><input type="checkbox" checked={startBelt} onChange={(event) => setStartBelt(event.target.checked)} className="mt-0.5" /><span>Iniciar a esteira (START) após criar a OP. Em CLP/REPLAY o comando é recusado pela borda; a emergência física sempre prevalece.</span></label>
            <button type="button" onClick={finalizeOrder} disabled={!canCheckout || !cart.length || checkoutBusy} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-40">{checkoutBusy ? "Enviando ao MES..." : <><CheckCircle2 className="h-4 w-4" />Finalizar pedido · criar OP no MES</>}</button>
          </div>
        </article>
      </section>
    </div>
  );
}
