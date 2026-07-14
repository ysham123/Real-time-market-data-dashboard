# Synthetic live ITCH 5.0 feed. Emits framed, spec-conformant bytes, and the
# server consumes them through itchlob's parser exactly as it would a recorded
# NASDAQ file — the wire format is the only contract between producer and
# consumer, so nothing downstream can accidentally depend on simulator state.
#
# Invariants the generator maintains, because an exchange output feed does:
#  - new bids price strictly below the best ask and new asks strictly above
#    the best bid, so the published book is never crossed
#  - aggressive flow executes resting orders at the touch in FIFO order,
#    which is where prints happen on a real venue
#  - flow direction carries slow-moving momentum (an AR(1) bias on aggressor
#    side), so the mid trends and mean-reverts instead of pinning to its
#    starting value

from __future__ import annotations

import heapq
import random
from collections import deque

from itchlob.itch_parser import (
    encode_add, encode_cancel, encode_delete, encode_execute,
    encode_execute_with_price, encode_replace,
)

TICK = 100  # one cent in ITCH fixed point (price * 10^4)

_LOTS = (1, 1, 1, 2, 2, 3, 4, 5, 8, 10)


class _Ladder:
    # price -> FIFO of resting refs, plus a lazily-pruned heap of candidate
    # best prices (negated for bids) — the same trick itchlob's book uses.
    __slots__ = ("sign", "levels", "heap")

    def __init__(self, sign: int) -> None:
        self.sign = sign
        self.levels: dict[int, deque[int]] = {}
        self.heap: list[int] = []

    def add(self, price: int, ref: int) -> None:
        level = self.levels.get(price)
        if level is None:
            self.levels[price] = deque((ref,))
            heapq.heappush(self.heap, self.sign * price)
        else:
            level.append(ref)

    def remove(self, price: int, ref: int) -> None:
        level = self.levels.get(price)
        if level is None:
            return
        try:
            level.remove(ref)
        except ValueError:
            return
        if not level:
            del self.levels[price]

    def best(self) -> int | None:
        while self.heap:
            price = self.sign * self.heap[0]
            if self.levels.get(price):
                return price
            heapq.heappop(self.heap)
        return None


class Sim:
    def __init__(self, stock: str, mid: int, seed: int = 7,
                 lot: int = 100) -> None:
        self.stock = stock
        self._rng = random.Random(seed)
        self._lot = lot
        self._last = mid
        self._bias = 0.0
        self._bids = _Ladder(-1)
        self._asks = _Ladder(1)
        self._orders: dict[int, list] = {}  # ref -> [side, price, shares]
        self._count = {"B": 0, "S": 0}
        self._live: list[int] = []
        self._pos: dict[int, int] = {}
        self._ref = 0
        self._match = 0

    def open_orders(self) -> int:
        return len(self._orders)

    def prime(self, per_side: int = 120) -> bytes:
        out = bytearray()
        for _ in range(per_side):
            out += self._add(0, "B")
            out += self._add(0, "S")
        return bytes(out)

    def step(self, ts: int) -> bytes:
        rng = self._rng
        self._bias = 0.98 * self._bias + rng.gauss(0.0, 0.045)
        thin = "B" if self._count["B"] <= self._count["S"] else "S"
        if self._count[thin] < 150:
            return self._add(ts, thin)
        add_p = 0.46 if len(self._live) < 900 else 0.30
        roll = rng.random()
        if roll < add_p:
            return self._add(ts)
        if roll < add_p + 0.06:
            return self._aggress(ts)
        if roll < add_p + 0.07:
            return self._cross(ts)
        if roll < add_p + 0.23:
            return self._cancel(ts)
        if roll < add_p + 0.41:
            return self._delete(ts)
        return self._replace(ts)

    # Passive orders anchor one tick inside the opposite touch and rest a
    # geometric number of ticks behind it, the way quotes chase the contra
    # side on a real venue. That closes the spread back down after a sweep
    # clears a level, keeps depth decaying away from the touch, and — since
    # a bid can never reach the best ask — keeps the book uncrossed by
    # construction.

    def _price(self, side: str) -> int:
        off = min(int(self._rng.expovariate(0.30)), 60)
        if side == "B":
            ask = self._asks.best()
            anchor = ask - TICK if ask is not None else self._last - TICK
            return max(TICK, anchor - off * TICK)
        bid = self._bids.best()
        anchor = bid + TICK if bid is not None else self._last + TICK
        return anchor + off * TICK

    def _size(self) -> int:
        return self._rng.choice(_LOTS) * self._lot

    def _add(self, ts: int, side: str | None = None) -> bytes:
        if side is None:
            side = "B" if self._rng.random() < 0.5 else "S"
        self._ref += 1
        price = self._price(side)
        shares = self._size()
        self._track(self._ref, side, price, shares)
        return encode_add(ts, self._ref, side, shares, self.stock, price)

    # Aggressive size is set relative to the touch queue, not in absolute
    # shares: most orders take a partial fill out of the head, a fair share
    # clear the level exactly, and a few sweep into the levels behind it.
    # Level clears are what move the price.

    def _aggress(self, ts: int) -> bytes:
        rng = self._rng
        bias = max(-0.38, min(0.38, self._bias))
        buy = rng.random() < 0.5 + bias
        contra = self._asks if buy else self._bids
        resting = "S" if buy else "B"
        price = contra.best()
        if price is None:
            return b""
        touch = sum(self._orders[ref][2] for ref in contra.levels[price])
        roll = rng.random()
        if roll < 0.66:
            want = self._size()
        elif roll < 0.93:
            want = touch
        else:
            want = touch + self._size() * rng.choice((2, 4, 8))
        out = bytearray()
        while want > 0 and self._count[resting] > 12:
            price = contra.best()
            if price is None:
                break
            ref = contra.levels[price][0]
            order = self._orders[ref]
            take = min(want, order[2])
            want -= take
            order[2] -= take
            self._match += 1
            out += encode_execute(ts, ref, take, self._match)
            self._last = price
            if order[2] == 0:
                self._drop(ref)
        return bytes(out)

    # Executions at a price other than the display price ("C" messages) print
    # at the midpoint, the way crosses and midpoint pegs report; a share is
    # non-printable and exercises the volume-exclusion path downstream.

    def _cross(self, ts: int) -> bytes:
        ref = self._pick()
        if ref is None:
            return b""
        order = self._orders[ref]
        take = min(self._lot, order[2])
        bid, ask = self._bids.best(), self._asks.best()
        if bid is not None and ask is not None:
            price = (bid + ask) // 2 // TICK * TICK
        else:
            price = order[1]
        printable = "Y" if self._rng.random() < 0.7 else "N"
        self._match += 1
        out = encode_execute_with_price(ts, ref, take, self._match,
                                        printable, price)
        order[2] -= take
        if order[2] == 0:
            self._drop(ref)
        if printable == "Y":
            self._last = price
        return out

    def _cancel(self, ts: int) -> bytes:
        ref = self._pick()
        if ref is None:
            return b""
        order = self._orders[ref]
        take = min(self._size(), order[2])
        order[2] -= take
        if order[2] == 0:
            self._drop(ref)
        return encode_cancel(ts, ref, take)

    def _delete(self, ts: int) -> bytes:
        ref = self._pick()
        if ref is None:
            return b""
        self._drop(ref)
        return encode_delete(ts, ref)

    def _replace(self, ts: int) -> bytes:
        ref = self._pick()
        if ref is None:
            return b""
        side = self._orders[ref][0]
        self._drop(ref)
        self._ref += 1
        price = self._price(side)
        shares = self._size()
        self._track(self._ref, side, price, shares)
        return encode_replace(ts, ref, self._ref, shares, price)

    def _pick(self) -> int | None:
        if not self._live:
            return None
        return self._live[self._rng.randrange(len(self._live))]

    def _track(self, ref: int, side: str, price: int, shares: int) -> None:
        self._orders[ref] = [side, price, shares]
        (self._bids if side == "B" else self._asks).add(price, ref)
        self._count[side] += 1
        self._pos[ref] = len(self._live)
        self._live.append(ref)

    def _drop(self, ref: int) -> None:
        side, price, _ = self._orders.pop(ref)
        (self._bids if side == "B" else self._asks).remove(price, ref)
        self._count[side] -= 1
        i = self._pos.pop(ref)
        last = self._live.pop()
        if last != ref:
            self._live[i] = last
            self._pos[last] = i
