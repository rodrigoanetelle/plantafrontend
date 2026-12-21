function formatTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export default function BeltTelemetryChart({ records = [], updatedAt, compact = false }) {
  const points = records
    .filter((record) => typeof record?.belt_running === "boolean" && record?.timestamp && !Number.isNaN(new Date(record.timestamp).getTime()))
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp))
    .slice(-30);

  const width = 720;
  const left = 26;
  const right = 694;
  const xFor = (index) => points.length <= 1 ? (left + right) / 2 : left + (index / (points.length - 1)) * (right - left);
  const yFor = (running) => running ? 42 : 126;
  const path = points.length
    ? points.reduce((result, point, index) => {
      const x = xFor(index);
      const y = yFor(point.belt_running);
      if (index === 0) return `M ${x} ${y}`;
      return `${result} H ${x} V ${y}`;
    }, "")
    : "";

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <h3 className="text-lg font-bold text-slate-900">Telemetria da esteira</h3>
          <p className="mt-1 text-sm text-slate-500">Estado ligado/desligado ao longo dos últimos registros recebidos.</p>
        </div>
        <span className="text-xs text-slate-400">{points.length} pontos · {updatedAt ? `consulta ${formatTime(updatedAt)}` : "aguardando histórico"}</span>
      </div>

      {points.length ? (
        <>
          <div className="overflow-x-auto">
            <svg viewBox={`0 0 ${width} 170`} role="img" aria-label="Gráfico temporal do estado da esteira, ligada ou desligada" className={`w-full ${compact ? "min-w-[420px]" : "min-w-[520px]"}`}>
              <line x1={left} y1="42" x2={right} y2="42" stroke="#cbd5e1" strokeDasharray="5 5" />
              <line x1={left} y1="126" x2={right} y2="126" stroke="#cbd5e1" strokeDasharray="5 5" />
              <text x={left} y="22" fill="#475569" fontSize="12">LIGADA</text>
              <text x={left} y="151" fill="#475569" fontSize="12">DESLIGADA</text>
              <path d={path} fill="none" stroke="#2563eb" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
              {points.map((point, index) => (
                <circle key={`${point.timestamp}-${index}`} cx={xFor(index)} cy={yFor(point.belt_running)} r="4.5" fill={point.belt_running ? "#059669" : "#64748b"}>
                  <title>{`${formatTime(point.timestamp)} · ${point.belt_running ? "Ligada" : "Desligada"}`}</title>
                </circle>
              ))}
              <text x={left} y="166" fill="#64748b" fontSize="10">{formatTime(points[0].timestamp)}</text>
              <text x={right} y="166" fill="#64748b" fontSize="10" textAnchor="end">{formatTime(points.at(-1).timestamp)}</text>
            </svg>
          </div>
          <p className="mt-2 text-xs text-slate-500">Fonte: GET /api/v1/telemetry/history · campo `belt_running`. O mapeamento atual do CLP não possui medidor físico de velocidade; o gráfico não estima velocidade.</p>
        </>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-500">
          O histórico ainda não contém registros com o campo `belt_running` para desenhar o gráfico.
        </div>
      )}
    </section>
  );
}
