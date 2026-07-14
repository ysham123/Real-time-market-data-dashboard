// Time & sales, newest print on top. Aggressor side carries both the color
// and the B/S letter, so identity survives without color.

import { fmtPx, fmtSz, fmtTime } from "../format";
import type { Trade } from "../protocol";

export function Tape({ trades }: { trades: Trade[] }) {
  return (
    <div className="panel tape">
      <div className="panel-title">
        time &amp; sales<span className="panel-note">last {trades.length}</span>
      </div>
      <div className="tape-head">
        <span>time</span>
        <span>price</span>
        <span>size</span>
        <span />
      </div>
      <div className="tape-body">
        {trades.map((t, i) => (
          <div
            key={`${t.t}:${i}:${t.px}:${t.sz}`}
            className={`tape-row ${t.side === "B" ? "buy" : "sell"}${i === 0 ? " fresh" : ""}`}
          >
            <span className="tape-time">{fmtTime(t.t)}</span>
            <span className="tape-price">{fmtPx(t.px)}</span>
            <span className="tape-size">{fmtSz(t.sz)}</span>
            <span className="tape-side">{t.side}</span>
          </div>
        ))}
        {trades.length === 0 && <div className="empty">no prints yet</div>}
      </div>
    </div>
  );
}
