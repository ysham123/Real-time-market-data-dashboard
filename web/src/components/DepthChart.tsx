// Cumulative depth: shares resting at or better than each price, stepped
// outward from the touch on both sides. Bid/ask identity is carried by
// position (left/right of mid) as well as color.

import { useMemo, useState } from "react";
import { niceStep, useCanvas } from "../canvas";
import { fmtCompact, fmtPx } from "../format";
import type { BookDepth } from "../protocol";

const PAD = { top: 16, right: 14, bottom: 24, left: 14 };
const BID = "#22a566";
const ASK = "#e2514c";

interface Props {
  book: BookDepth;
  mid: number | null;
}

function cumulate(levels: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let cum = 0;
  for (const [price, shares] of levels) {
    cum += shares;
    out.push([price, cum]);
  }
  return out;
}

export function DepthChart({ book, mid }: Props) {
  const [hover, setHover] = useState<number | null>(null);

  const model = useMemo(() => {
    const bids = cumulate(book.bids);
    const asks = cumulate(book.asks);
    if (bids.length === 0 || asks.length === 0) return null;
    const lo = bids[bids.length - 1][0];
    const hi = asks[asks.length - 1][0];
    const pad = Math.max((hi - lo) * 0.04, 100);
    const maxCum = Math.max(
      bids[bids.length - 1][1], asks[asks.length - 1][1],
    );
    return { bids, asks, lo: lo - pad, hi: hi + pad, maxCum: maxCum * 1.15 };
  }, [book]);

  const canvasRef = useCanvas((ctx, w, h) => {
    if (!model) return;
    const { bids, asks, lo, hi, maxCum } = model;
    const x = (px: number) =>
      PAD.left + ((px - lo) / (hi - lo)) * (w - PAD.left - PAD.right);
    const y = (cum: number) =>
      PAD.top + (1 - cum / maxCum) * (h - PAD.top - PAD.bottom);
    const base = h - PAD.bottom;

    ctx.font = "10px 'IBM Plex Mono', monospace";

    const yStep = niceStep(maxCum, 3);
    ctx.strokeStyle = "#1c2430";
    ctx.fillStyle = "#566070";
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    for (let c = yStep; c <= maxCum; c += yStep) {
      const yy = y(c);
      ctx.beginPath();
      ctx.moveTo(PAD.left, yy);
      ctx.lineTo(w - PAD.right, yy);
      ctx.stroke();
      ctx.fillText(fmtCompact(c), PAD.left + 2, yy - 2);
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const xStep = niceStep(hi - lo, 5);
    for (let px = Math.ceil(lo / xStep) * xStep; px <= hi; px += xStep) {
      const lx = Math.min(Math.max(x(px), 24), w - 24);
      ctx.fillText(fmtPx(px), lx, base + 8);
    }

    const side = (
      steps: [number, number][], color: string, fill: string,
    ) => {
      ctx.beginPath();
      ctx.moveTo(x(steps[0][0]), base);
      ctx.lineTo(x(steps[0][0]), y(steps[0][1]));
      for (let i = 1; i < steps.length; i++) {
        ctx.lineTo(x(steps[i][0]), y(steps[i - 1][1]));
        ctx.lineTo(x(steps[i][0]), y(steps[i][1]));
      }
      const endX = x(steps[steps.length - 1][0]);
      ctx.lineTo(endX, y(steps[steps.length - 1][1]));
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.lineTo(endX, base);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 1;
    };
    side(model.bids, BID, "rgba(34,165,102,0.15)");
    side(model.asks, ASK, "rgba(226,81,76,0.15)");

    if (mid !== null) {
      const mx = x(mid);
      ctx.strokeStyle = "#3a4557";
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(mx, PAD.top);
      ctx.lineTo(mx, base);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#8b95a7";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(fmtPx(mid), mx, PAD.top - 3);
    }

    if (hover !== null) {
      const px = lo + ((hover - PAD.left) / (w - PAD.left - PAD.right)) * (hi - lo);
      const onBid = mid !== null ? px < mid : px < bids[0][0];
      const steps = onBid ? bids : asks;
      let cum: number | null = null;
      let at = steps[0][0];
      for (const [p, c] of steps) {
        if (onBid ? px <= p : px >= p) {
          cum = c;
          at = p;
        } else break;
      }
      if (cum !== null) {
        const hx = x(px);
        const hy = y(cum);
        ctx.strokeStyle = "#3a4557";
        ctx.beginPath();
        ctx.moveTo(hx, PAD.top);
        ctx.lineTo(hx, base);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(hx, hy, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = onBid ? BID : ASK;
        ctx.fill();
        ctx.strokeStyle = "#0a0d12";
        ctx.stroke();
        ctx.fillStyle = "#d7dee9";
        ctx.textAlign = hx > w / 2 ? "right" : "left";
        ctx.textBaseline = "bottom";
        const text = `${fmtCompact(cum)} ${onBid ? "≥" : "≤"} ${fmtPx(at)}`;
        ctx.fillText(text, hx + (hx > w / 2 ? -8 : 8), hy - 6);
      }
    }
  }, [model, mid, hover]);

  return (
    <div className="panel chart">
      <div className="panel-title">
        depth
        <span className="panel-note">
          <span className="key bid-key">bids</span>
          <span className="key ask-key">asks</span>
          cumulative
        </span>
      </div>
      <div
        className="chart-body"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(e.clientX - r.left);
        }}
        onMouseLeave={() => setHover(null)}
      >
        <canvas ref={canvasRef} />
        {!model && <div className="empty">waiting for data</div>}
      </div>
    </div>
  );
}
