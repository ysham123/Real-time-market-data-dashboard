// Wire types for the /ws feed. Prices are ITCH fixed point (price * 10^4)
// end to end; formatting to decimal happens only at render time.

export type Side = "B" | "S";

export type Level = [price: number, shares: number];

export interface Trade {
  t: number;
  px: number;
  sz: number;
  side: Side; // aggressor
}

export interface Point {
  t: number;
  mid: number | null;
  last: number | null;
}

export interface Stats {
  volume: number;
  open_orders: number;
  rate: number;
  msgs: number;
}

export interface BookDepth {
  bids: Level[];
  asks: Level[];
}

export interface TickMsg {
  type: "tick";
  symbol: string;
  seq: number;
  bid: Level | null;
  ask: Level | null;
  book: BookDepth;
  trades: Trade[];
  point: Point;
  stats: Stats;
}

export interface SnapshotMsg {
  type: "snapshot";
  symbol: string;
  seq: number;
  bid: Level | null;
  ask: Level | null;
  book: BookDepth;
  tape: Trade[];
  history: Point[];
  open: number | null;
  stats: Stats;
}

export interface SummaryRow {
  symbol: string;
  last: number | null;
  open: number | null;
  volume: number;
}

export interface SummaryMsg {
  type: "summary";
  symbols: SummaryRow[];
}

export type ServerMsg = TickMsg | SnapshotMsg | SummaryMsg;
