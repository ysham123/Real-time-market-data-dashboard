export function fmtPx(px: number): string {
  const decimals = px % 100 === 0 ? 2 : 4;
  return (px / 10_000).toFixed(decimals);
}

export function fmtSz(sz: number): string {
  return sz.toLocaleString("en-US");
}

export function fmtCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString("en-US");
}

export function fmtTime(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  const ml = String(d.getMilliseconds()).padStart(3, "0");
  return `${hh}:${mm}:${ss}.${ml}`;
}

export function fmtClock(ms: number): string {
  return fmtTime(ms).slice(0, 8);
}

export function fmtPct(now: number, base: number): string {
  const pct = ((now - base) / base) * 100;
  const sign = pct >= 0 ? "+" : "";
  return `${sign}${pct.toFixed(2)}%`;
}
