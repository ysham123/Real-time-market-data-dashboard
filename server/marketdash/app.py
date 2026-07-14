# FastAPI server. Two long-lived tasks drive everything: the feed task
# generates ITCH bytes per symbol and applies them through itchlob's parser
# at the configured message rate; the broadcast task snapshots each book at
# a fixed 10Hz and fans the JSON out to subscribers.
#
# Each client gets a small latest-wins queue and a dedicated sender task, so
# a slow consumer drops stale ticks instead of applying backpressure to the
# broadcast loop — conflation end to end, never head-of-line blocking.

from __future__ import annotations

import asyncio
import io
import json
import random
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles

from itchlob.itch_parser import iter_messages

from .sim import Sim
from .state import SymbolState

FEED_HZ = 50
TICK_HZ = 10
QUEUE_DEPTH = 8

# symbol -> (starting mid in price * 10^4, target messages/second)
SYMBOLS = {
    "AAPL": (189_5000, 2600),
    "NVDA": (132_2500, 3400),
    "TSLA": (244_1000, 1900),
    "SPY": (552_3000, 1300),
}


def _dumps(obj: dict) -> str:
    return json.dumps(obj, separators=(",", ":"))


class Client:
    def __init__(self, sock: WebSocket) -> None:
        self.sock = sock
        self.queue: asyncio.Queue[str] = asyncio.Queue(maxsize=QUEUE_DEPTH)

    def push(self, text: str) -> None:
        if self.queue.full():
            try:
                self.queue.get_nowait()
            except asyncio.QueueEmpty:
                pass
        self.queue.put_nowait(text)

    async def run(self) -> None:
        try:
            while True:
                await self.sock.send_text(await self.queue.get())
        except Exception:
            pass


@dataclass
class Pipe:
    sim: Sim
    state: SymbolState
    rate: int
    clients: set[Client] = field(default_factory=set)


class Hub:
    def __init__(self, symbols: dict[str, tuple[int, int]]) -> None:
        lt = time.localtime()
        midnight = time.mktime(
            (lt.tm_year, lt.tm_mon, lt.tm_mday, 0, 0, 0,
             lt.tm_wday, lt.tm_yday, lt.tm_isdst))
        self.midnight_ns = int(midnight * 1_000_000_000)
        self.clients: set[Client] = set()
        self.pipes: dict[str, Pipe] = {}
        for i, (symbol, (mid, rate)) in enumerate(symbols.items()):
            sim = Sim(symbol, mid, seed=101 + i)
            state = SymbolState(symbol, self.midnight_ns // 1_000_000)
            self._apply(state, sim.prime())
            self.pipes[symbol] = Pipe(sim, state, rate)

    def summary(self) -> dict:
        return {"type": "summary",
                "symbols": [p.state.summary() for p in self.pipes.values()]}

    @staticmethod
    def _apply(state: SymbolState, chunk: bytes) -> None:
        for msg in iter_messages(io.BytesIO(chunk)):
            state.apply(msg)

    async def feed(self) -> None:
        rng = random.Random(1)
        interval = 1 / FEED_HZ
        while True:
            ts = time.time_ns() - self.midnight_ns
            for pipe in self.pipes.values():
                base = pipe.rate / FEED_HZ
                n = max(0, int(rng.gauss(base, base * 0.5)))
                if rng.random() < 0.02:
                    n *= 4
                if n:
                    # spread the batch's timestamps across the interval so
                    # prints don't all land on the same nanosecond
                    gap = int(interval * 1_000_000_000) // n
                    chunk = b"".join(pipe.sim.step(ts + j * gap)
                                     for j in range(n))
                    self._apply(pipe.state, chunk)
            await asyncio.sleep(interval)

    async def broadcast(self) -> None:
        interval = 1 / TICK_HZ
        frame = 0
        while True:
            now_ms = int(time.time() * 1000)
            for pipe in self.pipes.values():
                payload = pipe.state.tick(now_ms, interval)
                if pipe.clients:
                    text = _dumps(payload)
                    for client in list(pipe.clients):
                        client.push(text)
            frame += 1
            if frame % TICK_HZ == 0 and self.clients:
                text = _dumps(self.summary())
                for client in list(self.clients):
                    client.push(text)
            await asyncio.sleep(interval)


hub = Hub(SYMBOLS)


@asynccontextmanager
async def _lifespan(app: FastAPI):
    tasks = [asyncio.create_task(hub.feed()),
             asyncio.create_task(hub.broadcast())]
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()


app = FastAPI(lifespan=_lifespan)


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "symbols": list(hub.pipes)}


@app.get("/api/symbols")
def symbols() -> dict:
    return hub.summary()


@app.websocket("/ws")
async def ws(sock: WebSocket) -> None:
    await sock.accept()
    client = Client(sock)
    hub.clients.add(client)
    sender = asyncio.create_task(client.run())
    pipe = None
    client.push(_dumps(hub.summary()))
    try:
        while True:
            raw = await sock.receive_text()
            try:
                req = json.loads(raw)
            except ValueError:
                continue
            if req.get("op") == "subscribe":
                target = hub.pipes.get(req.get("symbol"))
                if target is None:
                    continue
                if pipe is not None:
                    pipe.clients.discard(client)
                pipe = target
                pipe.clients.add(client)
                client.push(_dumps(pipe.state.snapshot()))
    except WebSocketDisconnect:
        pass
    finally:
        sender.cancel()
        hub.clients.discard(client)
        if pipe is not None:
            pipe.clients.discard(client)


_dist = Path(__file__).resolve().parents[2] / "web" / "dist"
if _dist.is_dir():
    app.mount("/", StaticFiles(directory=_dist, html=True), name="web")
