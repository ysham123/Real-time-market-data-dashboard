// WebSocket feed client. One socket, one subscribed symbol at a time; the
// server sends a full snapshot on subscribe and conflated ticks after.
// Ticks for a symbol we no longer want (racing a symbol switch) are
// dropped, so a stale book can never render under the new symbol's header.

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BookDepth, Level, Point, ServerMsg, Stats, SummaryRow, Trade,
} from "./protocol";

const MAX_HISTORY = 900;
const MAX_TAPE = 60;

export type FeedStatus = "connecting" | "live" | "down";

export interface SymbolView {
  symbol: string;
  bid: Level | null;
  ask: Level | null;
  book: BookDepth;
  tape: Trade[];
  history: Point[];
  open: number | null;
  stats: Stats;
}

export function useMarketFeed(initial: string) {
  const [status, setStatus] = useState<FeedStatus>("connecting");
  const [summary, setSummary] = useState<SummaryRow[]>([]);
  const [view, setView] = useState<SymbolView | null>(null);
  const wanted = useRef(initial);
  const sockRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let disposed = false;
    let retryMs = 500;
    let timer: number | undefined;

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const sock = new WebSocket(`${proto}://${location.host}/ws`);
      sockRef.current = sock;

      sock.onopen = () => {
        retryMs = 500;
        setStatus("live");
        sock.send(JSON.stringify({ op: "subscribe", symbol: wanted.current }));
      };

      sock.onmessage = (ev) => {
        const msg = JSON.parse(ev.data) as ServerMsg;
        if (msg.type === "summary") {
          setSummary(msg.symbols);
        } else if (msg.type === "snapshot") {
          if (msg.symbol !== wanted.current) return;
          setView({
            symbol: msg.symbol, bid: msg.bid, ask: msg.ask, book: msg.book,
            tape: msg.tape, history: msg.history, open: msg.open,
            stats: msg.stats,
          });
        } else {
          setView((prev) => {
            if (!prev || prev.symbol !== msg.symbol) return prev;
            if (msg.symbol !== wanted.current) return prev;
            const history = prev.history.length >= MAX_HISTORY
              ? [...prev.history.slice(1), msg.point]
              : [...prev.history, msg.point];
            const tape = msg.trades.length
              ? [...msg.trades.slice().reverse(), ...prev.tape].slice(0, MAX_TAPE)
              : prev.tape;
            return {
              ...prev, bid: msg.bid, ask: msg.ask, book: msg.book,
              stats: msg.stats, history, tape,
            };
          });
        }
      };

      sock.onclose = () => {
        sockRef.current = null;
        if (disposed) return;
        setStatus("down");
        timer = window.setTimeout(connect, retryMs);
        retryMs = Math.min(retryMs * 2, 5000);
      };

      sock.onerror = () => sock.close();
    };

    connect();
    return () => {
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      sockRef.current?.close();
    };
  }, []);

  const select = useCallback((symbol: string) => {
    if (symbol === wanted.current) return;
    wanted.current = symbol;
    setView(null);
    const sock = sockRef.current;
    if (sock !== null && sock.readyState === WebSocket.OPEN) {
      sock.send(JSON.stringify({ op: "subscribe", symbol }));
    }
  }, []);

  return { status, summary, view, select };
}
