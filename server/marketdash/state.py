# Per-symbol dashboard state: an itchlob OrderBook plus everything the book
# alone can't answer — a trade tape with aggressor attribution, a mid/last
# history for charts, and message-rate accounting. Snapshots are conflated:
# the feed applies every message as it arrives, but clients see the book at
# a fixed tick rate with the trades that happened in between.
#
# Executions in ITCH reference an order, not a price or side, so the state
# keeps its own ref -> (side, price, remaining) map from Add/Replace
# messages rather than reaching into the book's private order table. The
# aggressor of a print is the opposite of the resting side.

from __future__ import annotations

from collections import deque

from itchlob.itch_parser import (
    AddOrder, ItchMessage, OrderCancel, OrderDelete, OrderExecuted,
    OrderExecutedWithPrice, OrderReplace,
)
from itchlob.order_book import OrderBook

DEPTH = 16
HISTORY = 900
TAPE = 60


class SymbolState:
    def __init__(self, stock: str, midnight_ms: int) -> None:
        self.stock = stock
        self.book = OrderBook(stock)
        self.tape: deque[dict] = deque(maxlen=TAPE)
        self.history: deque[dict] = deque(maxlen=HISTORY)
        self.last: int | None = None
        self.open: int | None = None
        self.seq = 0
        self.total_msgs = 0
        self._msgs = 0
        self._rate = 0
        self._midnight_ms = midnight_ms
        self._refs: dict[int, list] = {}
        self._pending: list[dict] = []

    def apply(self, msg: ItchMessage) -> None:
        self.total_msgs += 1
        self._msgs += 1
        refs = self._refs
        if isinstance(msg, AddOrder):
            if msg.stock == self.stock:
                refs[msg.order_ref] = [msg.side, msg.price, msg.shares]
        elif isinstance(msg, OrderExecuted):
            rec = refs.get(msg.order_ref)
            if rec is not None:
                self._print(msg.timestamp, rec[1],
                            min(msg.shares, rec[2]), rec[0])
                self._consume(msg.order_ref, rec, msg.shares)
        elif isinstance(msg, OrderExecutedWithPrice):
            rec = refs.get(msg.order_ref)
            if rec is not None:
                if msg.printable == "Y":
                    self._print(msg.timestamp, msg.price,
                                min(msg.shares, rec[2]), rec[0])
                self._consume(msg.order_ref, rec, msg.shares)
        elif isinstance(msg, OrderCancel):
            rec = refs.get(msg.order_ref)
            if rec is not None:
                self._consume(msg.order_ref, rec, msg.shares)
        elif isinstance(msg, OrderDelete):
            refs.pop(msg.order_ref, None)
        elif isinstance(msg, OrderReplace):
            rec = refs.pop(msg.old_order_ref, None)
            if rec is not None:
                refs[msg.new_order_ref] = [rec[0], msg.price, msg.shares]
        self.book.apply(msg)

    def tick(self, now_ms: int, interval: float) -> dict:
        self.seq += 1
        bid, ask = self.book.best_bid(), self.book.best_ask()
        self._rate = int(self._msgs / interval)
        self._msgs = 0
        point = {"t": now_ms,
                 "mid": (bid[0] + ask[0]) // 2 if bid and ask else None,
                 "last": self.last}
        self.history.append(point)
        trades, self._pending = self._pending, []
        return {"type": "tick", "symbol": self.stock, "seq": self.seq,
                "bid": bid, "ask": ask, "book": self.book.depth(DEPTH),
                "trades": trades, "point": point, "stats": self._stats()}

    def snapshot(self) -> dict:
        bid, ask = self.book.best_bid(), self.book.best_ask()
        return {"type": "snapshot", "symbol": self.stock, "seq": self.seq,
                "bid": bid, "ask": ask, "book": self.book.depth(DEPTH),
                "tape": list(self.tape), "history": list(self.history),
                "open": self.open, "stats": self._stats()}

    def summary(self) -> dict:
        return {"symbol": self.stock, "last": self.last, "open": self.open,
                "volume": self.book.executed_volume}

    def _stats(self) -> dict:
        return {"volume": self.book.executed_volume,
                "open_orders": self.book.open_orders(),
                "rate": self._rate, "msgs": self.total_msgs}

    def _print(self, ts_ns: int, price: int, shares: int,
               resting_side: str) -> None:
        trade = {"t": self._midnight_ms + ts_ns // 1_000_000, "px": price,
                 "sz": shares, "side": "B" if resting_side == "S" else "S"}
        self._pending.append(trade)
        self.tape.appendleft(trade)
        self.last = price
        if self.open is None:
            self.open = price

    def _consume(self, ref: int, rec: list, shares: int) -> None:
        rec[2] -= min(shares, rec[2])
        if rec[2] == 0:
            del self._refs[ref]
