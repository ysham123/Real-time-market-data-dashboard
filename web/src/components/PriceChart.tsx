// Midpoint over the trailing window, one point per conflation tick. Single
// series, so the panel title names it and no legend is needed; hover gets
// a crosshair and a time/price readout.

import { useMemo, useState } from "react";
import { niceStep, useCanvas } from "../canvas";
import { fmtClock, fmtPx } from "../format";
import type { Point } from "../protocol";

const PAD = { top: 14, right: 62, bottom: 24, left: 10 };

interface Props {
  history: Point[];
}

export function PriceChart({ history }: Props) {
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);

  const pts = useMemo(
    () => history.filter((p): p is Point & { mid: number } => p.mid !== null),
    [history],
  );

  const frame = useMemo(() => {
    if (pts.length < 2) return null;
    const t0 = pts[0].t;
    const t1 = pts[pts.length - 1].t;
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      if (p.mid < lo) lo = p.mid;
      if (p.mid > hi) hi = p.mid;
    }
    const padPx = Math.max((hi - lo) * 0.12, 300);
    return { t0, t1: Math.max(t1, t0 + 1), lo: lo - padPx, hi: hi + padPx };
  }, [pts]);

  const hovered = useMemo(() => {
    if (!hover || !frame) return null;
    return (w: number) => {
      const span = w - PAD.left - PAD.right;
      const t = frame.t0 +
        ((hover.x - PAD.left) / Math.max(1, span)) * (frame.t1 - frame.t0);
      let best = pts[0];
      for (const p of pts) {
        if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
      }
      return best;
    };
  }, [hover, frame, pts]);

  const canvasRef = useCanvas((ctx, w, h) => {
    if (!frame) return;
    const { t0, t1, lo, hi } = frame;
    const x = (t: number) =>
      PAD.left + ((t - t0) / (t1 - t0)) * (w - PAD.left - PAD.right);
    const y = (px: number) =>
      PAD.top + ((hi - px) / (hi - lo)) * (h - PAD.top - PAD.bottom);

    ctx.font = "10px 'IBM Plex Mono', monospace";

    const step = niceStep(hi - lo, 4);
    ctx.strokeStyle = "#1c2430";
    ctx.fillStyle = "#566070";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (let px = Math.ceil(lo / step) * step; px <= hi; px += step) {
      const yy = y(px);
      ctx.beginPath();
      ctx.moveTo(PAD.left, yy);
      ctx.lineTo(w - PAD.right + 4, yy);
      ctx.stroke();
      ctx.fillText(fmtPx(px), w - PAD.right + 8, yy);
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const tStep = niceStep(t1 - t0, 5);
    for (let t = Math.ceil(t0 / tStep) * tStep; t <= t1; t += tStep) {
      ctx.fillText(fmtClock(t), x(t), h - PAD.bottom + 8);
    }

    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const xx = x(pts[i].t);
      const yy = y(pts[i].mid);
      if (i === 0) ctx.moveTo(xx, yy);
      else ctx.lineTo(xx, yy);
    }
    ctx.strokeStyle = "#c08125";
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.stroke();

    ctx.lineTo(x(pts[pts.length - 1].t), h - PAD.bottom);
    ctx.lineTo(x(pts[0].t), h - PAD.bottom);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, PAD.top, 0, h - PAD.bottom);
    grad.addColorStop(0, "rgba(192,129,37,0.16)");
    grad.addColorStop(1, "rgba(192,129,37,0)");
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 1;

    const lastPt = pts[pts.length - 1];
    const ty = y(lastPt.mid);
    ctx.fillStyle = "#0a0d12";
    ctx.strokeStyle = "#c08125";
    const label = fmtPx(lastPt.mid);
    const tw = ctx.measureText(label).width + 10;
    ctx.beginPath();
    ctx.roundRect(w - PAD.right + 2, ty - 8, tw, 16, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#c08125";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, w - PAD.right + 7, ty);

    if (hovered) {
      const p = hovered(w);
      const hx = x(p.t);
      const hy = y(p.mid);
      ctx.strokeStyle = "#3a4557";
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, PAD.top);
      ctx.lineTo(hx, h - PAD.bottom);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(hx, hy, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = "#c08125";
      ctx.fill();
      ctx.strokeStyle = "#0a0d12";
      ctx.stroke();
    }
  }, [frame, pts, hovered]);

  const readout = hovered && frame
    ? hovered(canvasRef.current?.parentElement?.clientWidth ?? 0)
    : null;

  return (
    <div className="panel chart">
      <div className="panel-title">
        mid price
        <span className="panel-note">
          {readout
            ? `${fmtClock(readout.t)} · ${fmtPx(readout.mid)}`
            : "trailing window · 10Hz"}
        </span>
      </div>
      <div
        className="chart-body"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover({ x: e.clientX - r.left, y: e.clientY - r.top });
        }}
        onMouseLeave={() => setHover(null)}
      >
        <canvas ref={canvasRef} />
        {pts.length < 2 && <div className="empty">waiting for data</div>}
      </div>
    </div>
  );
}
