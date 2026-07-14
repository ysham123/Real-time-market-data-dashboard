// L2 ladder: asks stacked above the spread row, bids below, best prices
// adjacent to the middle. Size bars are scaled to the largest visible
// level; a size cell remounts when its quantity changes, which restarts
// the flash animation.

import { useRef } from "react";
import { fmtPx, fmtSz } from "../format";
import type { BookDepth, Level } from "../protocol";

const ROWS = 16;

interface Props {
  book: BookDepth;
  spread: number | null;
  mid: number | null;
}

function Row({ level, max, side, flash }: {
  level: Level;
  max: number;
  side: "bid" | "ask";
  flash: "up" | "down" | null;
}) {
  const [price, shares] = level;
  const width = Math.max(2, (shares / max) * 100);
  return (
    <div className={`ladder-row ${side}`}>
      <div className="ladder-bar" style={{ width: `${width}%` }} />
      <span className="ladder-price">{fmtPx(price)}</span>
      <span
        key={`${price}:${shares}`}
        className={`ladder-size${flash ? ` flash-${flash}` : ""}`}
      >
        {fmtSz(shares)}
      </span>
    </div>
  );
}

export function Ladder({ book, spread, mid }: Props) {
  const prev = useRef(new Map<string, number>());
  const asks = book.asks.slice(0, ROWS);
  const bids = book.bids.slice(0, ROWS);
  const max = Math.max(1, ...asks.map((l) => l[1]), ...bids.map((l) => l[1]));

  const next = new Map<string, number>();
  const flashFor = (side: string, level: Level): "up" | "down" | null => {
    const key = `${side}:${level[0]}`;
    next.set(key, level[1]);
    const before = prev.current.get(key);
    if (before === undefined || before === level[1]) return null;
    return level[1] > before ? "up" : "down";
  };
  const askRows = asks.map((l) => flashFor("a", l));
  const bidRows = bids.map((l) => flashFor("b", l));
  prev.current = next;

  return (
    <div className="panel ladder">
      <div className="panel-title">
        book<span className="panel-note">L2 · {ROWS} levels</span>
      </div>
      <div className="ladder-head">
        <span>price</span>
        <span>size</span>
      </div>
      <div className="ladder-side asks">
        {asks.map((l, i) => (
          <Row key={l[0]} level={l} max={max} side="ask" flash={askRows[i]} />
        )).reverse()}
      </div>
      <div className="ladder-spread">
        <span>{spread !== null ? `${fmtPx(spread)} sprd` : "—"}</span>
        <span>{mid !== null ? fmtPx(mid) : "—"}</span>
      </div>
      <div className="ladder-side bids">
        {bids.map((l, i) => (
          <Row key={l[0]} level={l} max={max} side="bid" flash={bidRows[i]} />
        ))}
      </div>
    </div>
  );
}
