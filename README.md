<p align="center">
  <img src=".github/assets/banner.svg" alt="Market Data Dashboard — Real-time L2/L3 order-book terminal over itch-lob" width="100%" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Frontend-React_%2B_TypeScript-0F172A?style=flat-square&logo=react&logoColor=06B6D4" alt="React + TypeScript" />
  <img src="https://img.shields.io/badge/Server-FastAPI_WebSocket-0F172A?style=flat-square&logo=fastapi&logoColor=10B981" alt="FastAPI" />
  <a href="https://github.com/ysham123/itchlob"><img src="https://img.shields.io/badge/Engine-itch--lob_(ITCH_5.0)-0F172A?style=flat-square" alt="itch-lob" /></a>
</p>

<p align="center">
  <a href="#quickstart">Quickstart</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#simulator">Simulator</a> ·
  <a href="#design-notes">Design notes</a> ·
  <a href="https://github.com/ysham123/itchlob">itch-lob Engine</a>
</p>

---

Real-time market data dashboard built on top of [`itch-lob`](https://github.com/ysham123/itchlob) (NASDAQ TotalView-ITCH 5.0 feed handler + L3 order book): a Python service generates a live, spec-conformant ITCH 5.0 byte stream, consumes it through `itchlob`'s parser into its L3 order book, and serves conflated book snapshots over WebSocket to a custom React terminal UI — L2 ladder, time & sales, mid-price, and cumulative depth charts.

<p align="center">
  <img src="docs/dashboard.png" width="900" alt="Real-time market data dashboard showing L2 ladder, time & sales, and depth charts" />
</p>

```mermaid
flowchart LR
    SIM["sim.py<br/>ITCH 5.0 byte frames"] --> PARSE["itchlob.itch_parser<br/>+ L3 OrderBook"]
    PARSE --> STATE["state.py<br/>10 Hz conflated snapshots"]
    STATE -->|"FastAPI /ws"| UI["React + TypeScript Terminal<br/>Ladder · Tape · Price · Depth"]
```

```
server/marketdash/      Python service
  sim.py                  live ITCH 5.0 feed generator (framed bytes)
  state.py                book + tape + history per symbol, conflation
  app.py                  FastAPI: feed loop, 10Hz broadcast, /ws, static UI
server/tests/           sim invariants + trade attribution
web/                    React + TypeScript UI (Vite, no chart libraries)
  src/feed.ts             WebSocket client, reconnect, symbol switching
  src/components/         Ladder, Tape, PriceChart, DepthChart, StatsBar
```

## Quickstart

Requires the `itch-lob` repo checked out as a sibling directory.

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -e ../itch-lob -e "./server[dev]"
pytest server                     # 10 tests

cd web && npm install && npm run build && cd ..
python -m marketdash              # http://127.0.0.1:8000
```

For UI development, run `npm run dev` in `web/` alongside the server; Vite
proxies `/api` and `/ws` to port 8000.

## Architecture

The simulator and the consumer share nothing but the wire format. `sim.py`
emits length-prefixed ITCH frames (`A`/`E`/`C`/`X`/`D`/`U`), and the server
decodes them with `itchlob.itch_parser` and applies them to
`itchlob.order_book.OrderBook`, exactly as it would replay a recorded feed
file. Nothing downstream can accidentally depend on simulator internals,
and the parser/book get exercised end to end.

Two tasks per process:

- **feed loop** (50Hz) — generates a Gaussian-sized batch of messages per
  symbol per interval (with occasional 4x bursts), timestamps spread across
  the interval, and applies them to the per-symbol state. Default rates are
  1.3k–3.4k msgs/s per symbol.
- **broadcast loop** (10Hz) — snapshots each book (16 levels, best bid/ask,
  stats) plus the trades that printed since the last tick, and fans the
  JSON out to that symbol's subscribers. Once a second it sends a summary
  of all symbols to everyone.

Clients see a *conflated* view: every message mutates the book, but the
wire carries at most ten book states a second, and each client has a small
latest-wins queue with a dedicated sender task — a slow consumer drops
stale ticks instead of backpressuring the broadcast loop or other clients.
Trades are never dropped by conflation itself (they ride inside ticks),
only by a full queue.

The protocol is snapshot-plus-ticks per symbol: `subscribe` returns a full
snapshot (book, 60-print tape, 90s of mid history), then ticks apply on
top. Ticks racing a symbol switch are discarded client-side by symbol.

## Simulator

The generator keeps its own ladder so it can honor the invariants an
exchange output feed has:

- passive orders anchor one tick inside the opposite touch with a
  geometric depth tail, so the book is never crossed by construction and
  the spread closes back down after a sweep
- aggressive flow executes resting orders at the touch in FIFO order,
  sized relative to the touch queue (partial fill of the head, exact level
  clear, or multi-level sweep) — level clears are what move the price
- aggressor direction carries slow-moving AR(1) momentum, so the mid
  trends and mean-reverts instead of pinning
- `C` executions print at the midpoint, some non-printable, exercising the
  volume-exclusion path

Tests replay the stream through itchlob and assert the book is never
crossed, that itchlob's reconstruction agrees with the simulator's own
state (open orders, both touches), and that the stream is deterministic
per seed.

## Design notes

- **Integer prices end to end.** ITCH fixed point (price × 10⁴) from
  generator to WebSocket JSON; the UI divides only at render time.
- **Trade attribution lives beside the book, not inside it.** ITCH
  executions reference an order, not a side or price, so `state.py` keeps
  its own ref → (side, price, remaining) map from Add/Replace messages
  rather than reaching into the book's private order table. A print's
  aggressor is the opposite of its resting side.
- **Full-depth snapshots over deltas.** At 16 levels × 10Hz a snapshot is
  a few hundred bytes; delta encoding would add sequencing and gap-repair
  complexity for no measurable win at this scale.
- **No chart libraries.** Both charts are hand-rolled canvas with HiDPI
  scaling, 1-2-5 axis ticks, and crosshair hover readouts.

## Troubleshooting

On macOS, if `import itchlob` fails inside the venv even though pip shows
it installed: some setups (iCloud Desktop sync) set the `hidden` file flag
on freshly written files, and Python ≥ 3.11 skips hidden `.pth` files,
which editable installs rely on. `chflags -R nohidden .venv` fixes it, or
run with `PYTHONPATH=server:../itch-lob/src` instead.
