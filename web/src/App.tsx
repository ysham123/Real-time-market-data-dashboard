import { useMarketFeed } from "./feed";
import { fmtPct, fmtPx } from "./format";
import { DepthChart } from "./components/DepthChart";
import { Ladder } from "./components/Ladder";
import { PriceChart } from "./components/PriceChart";
import { StatsBar } from "./components/StatsBar";
import { Tape } from "./components/Tape";

const STATUS_TEXT = {
  connecting: "connecting",
  live: "live",
  down: "reconnecting",
} as const;

export default function App() {
  const { status, summary, view, select } = useMarketFeed("AAPL");
  const active = view?.symbol ?? "AAPL";
  const bid = view?.bid ?? null;
  const ask = view?.ask ?? null;
  const spread = bid && ask ? ask[0] - bid[0] : null;
  const mid = bid && ask ? Math.round((bid[0] + ask[0]) / 2) : null;

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          itch-lob<span className="brand-live">/live</span>
        </div>
        <nav className="tabs">
          {summary.map((row) => {
            const change = row.last !== null && row.open !== null
              ? fmtPct(row.last, row.open)
              : null;
            return (
              <button
                key={row.symbol}
                className={`tab${row.symbol === active ? " active" : ""}`}
                onClick={() => select(row.symbol)}
              >
                <span className="tab-symbol">{row.symbol}</span>
                <span className="tab-last">
                  {row.last !== null ? fmtPx(row.last) : "—"}
                </span>
                <span
                  className={`tab-chg${change?.startsWith("-") ? " down" : " up"}`}
                >
                  {change ?? ""}
                </span>
              </button>
            );
          })}
        </nav>
        <div className={`conn ${status}`}>
          <span className="conn-dot" />
          {STATUS_TEXT[status]}
        </div>
      </header>

      <StatsBar view={view} />

      <main className="grid">
        <Ladder
          book={view?.book ?? { bids: [], asks: [] }}
          spread={spread}
          mid={mid}
        />
        <div className="center">
          <PriceChart history={view?.history ?? []} />
          <DepthChart book={view?.book ?? { bids: [], asks: [] }} mid={mid} />
        </div>
        <Tape trades={view?.tape ?? []} />
      </main>

      <footer className="foot">
        synthetic NASDAQ TotalView-ITCH 5.0 · decoded by itchlob · conflated
        at 10Hz · prices fixed point ×10⁻⁴
      </footer>
    </div>
  );
}
