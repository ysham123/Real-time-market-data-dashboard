# The simulator's output is only consumed as bytes, so the tests hold it to
# the same standard a recorded feed would meet: every frame decodes, the
# reconstructed book is never crossed, and the simulator's own idea of the
# open orders matches what itchlob rebuilds from the wire.

import io

from itchlob.itch_parser import iter_messages
from itchlob.order_book import OrderBook

from marketdash.sim import Sim


def _stream(sim, steps):
    chunk = bytearray(sim.prime())
    for i in range(steps):
        chunk += sim.step(i)
    return bytes(chunk)


def test_book_never_crossed():
    sim = Sim("AAPL", mid=150_0000, seed=3)
    book = OrderBook("AAPL")
    for msg in iter_messages(io.BytesIO(_stream(sim, 20_000))):
        book.apply(msg)
        bid, ask = book.best_bid(), book.best_ask()
        if bid is not None and ask is not None:
            assert bid[0] < ask[0]


def test_reconstruction_matches_sim_state():
    sim = Sim("NVDA", mid=132_0000, seed=11)
    book = OrderBook("NVDA")
    for msg in iter_messages(io.BytesIO(_stream(sim, 30_000))):
        book.apply(msg)
    assert book.open_orders() == sim.open_orders()
    best_bid, best_ask = book.best_bid(), book.best_ask()
    assert best_bid is not None and best_ask is not None
    assert best_bid[0] == sim._bids.best()
    assert best_ask[0] == sim._asks.best()
    assert book.executed_volume > 0


def test_feed_has_realistic_shape():
    sim = Sim("SPY", mid=550_0000, seed=5)
    book = OrderBook("SPY")
    for msg in iter_messages(io.BytesIO(_stream(sim, 30_000))):
        book.apply(msg)
    depth = book.depth(10)
    assert len(depth["bids"]) == 10
    assert len(depth["asks"]) == 10
    assert all(shares > 0 for _, shares in depth["bids"] + depth["asks"])


def test_deterministic_for_seed():
    a = _stream(Sim("TSLA", mid=244_0000, seed=9), 5_000)
    b = _stream(Sim("TSLA", mid=244_0000, seed=9), 5_000)
    assert a == b
