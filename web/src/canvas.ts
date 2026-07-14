// Canvas plumbing shared by both charts: HiDPI backing-store scaling,
// redraw on container resize, redraw when the declared deps change. The
// draw callback always receives CSS-pixel coordinates.

import { useEffect, useRef } from "react";

export type DrawFn = (
  ctx: CanvasRenderingContext2D, w: number, h: number,
) => void;

export function useCanvas(draw: DrawFn, deps: unknown[]) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const renderRef = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.parentElement) return;
    const parent = canvas.parentElement;

    renderRef.current = () => {
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      if (w === 0 || h === 0) return;
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * dpr) ||
          canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      drawRef.current(ctx, w, h);
    };

    renderRef.current();
    const observer = new ResizeObserver(() => renderRef.current());
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    renderRef.current();
  }, deps);

  return canvasRef;
}

// 1-2-5 tick spacing so axis labels land on round prices and sizes.
export function niceStep(range: number, target: number): number {
  const raw = range / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) {
    if (raw <= m * mag) return m * mag;
  }
  return 10 * mag;
}
