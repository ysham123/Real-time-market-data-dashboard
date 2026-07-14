import { fmtCompact, fmtPct, fmtPx, fmtSz } from "../format";
import type { SymbolView } from "../feed";

function Cell({ label, value, tone }: {
  label: string;
  value: string;
  tone?: "up" | "down";
}) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className={`stat-value${tone ? ` ${tone}` : ""}`}>{value}</span>
    </div>
  );
}

export function StatsBar({ view }: { view: SymbolView | null }) {
  const last = view?.tape[0] ?? null;
  const bid = view?.bid ?? null;
  const ask = view?.ask ?? null;
  const spread = bid && ask ? ask[0] - bid[0] : null;
  const change = last && view?.open
    ? fmtPct(last.px, view.open)
    : null;

  return (
    <div className="stats">
      <Cell
        label="last"
        value={last ? fmtPx(last.px) : "—"}
        tone={last ? (last.side === "B" ? "up" : "down") : undefined}
      />
      <Cell
        label="chg"
        value={change ?? "—"}
        tone={change ? (change.startsWith("-") ? "down" : "up") : undefined}
      />
      <Cell label="bid" value={bid ? `${fmtPx(bid[0])} × ${fmtSz(bid[1])}` : "—"} />
      <Cell label="ask" value={ask ? `${fmtPx(ask[0])} × ${fmtSz(ask[1])}` : "—"} />
      <Cell label="spread" value={spread !== null ? fmtPx(spread) : "—"} />
      <Cell label="volume" value={view ? fmtCompact(view.stats.volume) : "—"} />
      <Cell label="open orders" value={view ? fmtSz(view.stats.open_orders) : "—"} />
      <Cell label="msg/s" value={view ? fmtCompact(view.stats.rate) : "—"} />
      <Cell label="msgs" value={view ? fmtCompact(view.stats.msgs) : "—"} />
    </div>
  );
}
