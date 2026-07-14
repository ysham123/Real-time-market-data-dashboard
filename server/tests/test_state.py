# Trade attribution and conflation against small scripted byte streams,
# where every expected value can be worked out by hand.

import io

from itchlob.itch_parser import (
    encode_add, encode_delete, encode_execute, encode_execute_with_price,
    encode_replace, iter_messages,
)

from marketdash.state import SymbolState


def _apply(state, chunk):
    for msg in iter_messages(io.BytesIO(chunk)):
        state.apply(msg)


def test_execution_attributed_to_resting_order():
    state = SymbolState("AAPL", midnight_ms=0)
    _apply(state, b"".join([
        encode_add(1_000_000, 1, "B", 300, "AAPL", 149_9900),
        encode_add(1_000_000, 2, "S", 200, "AAPL", 150_0100),
        encode_execute(2_000_000, 2, 200, 1),
    ]))
    assert len(state.tape) == 1
    trade = state.tape[0]
    assert trade == {"t": 2, "px": 150_0100, "sz": 200, "side": "B"}
    assert state.last == 150_0100
    assert state.open == 150_0100
    assert state.book.executed_volume == 200


def test_nonprintable_execution_not_on_tape():
    state = SymbolState("AAPL", midnight_ms=0)
    _apply(state, b"".join([
        encode_add(0, 1, "B", 300, "AAPL", 149_9900),
        encode_execute_with_price(0, 1, 100, 1, "N", 150_0000),
        encode_execute_with_price(0, 1, 100, 2, "Y", 150_0000),
    ]))
    assert len(state.tape) == 1
    assert state.tape[0]["side"] == "S"
    assert state.book.executed_volume == 100


def test_replace_rekeys_attribution():
    state = SymbolState("AAPL", midnight_ms=0)
    _apply(state, b"".join([
        encode_add(0, 1, "S", 300, "AAPL", 150_0100),
        encode_replace(0, 1, 2, 500, 150_0300),
        encode_execute(0, 2, 500, 1),
    ]))
    assert state.tape[0]["px"] == 150_0300
    assert state.tape[0]["side"] == "B"
    assert not state._refs


def test_full_execution_and_delete_release_refs():
    state = SymbolState("AAPL", midnight_ms=0)
    _apply(state, b"".join([
        encode_add(0, 1, "B", 100, "AAPL", 149_9900),
        encode_add(0, 2, "S", 100, "AAPL", 150_0100),
        encode_execute(0, 1, 100, 1),
        encode_delete(0, 2),
    ]))
    assert not state._refs
    assert state.book.open_orders() == 0


def test_tick_flushes_pending_trades():
    state = SymbolState("AAPL", midnight_ms=0)
    _apply(state, b"".join([
        encode_add(0, 1, "B", 300, "AAPL", 149_9900),
        encode_execute(0, 1, 100, 1),
    ]))
    tick = state.tick(now_ms=1_000, interval=0.1)
    assert len(tick["trades"]) == 1
    assert tick["stats"]["rate"] == 20
    assert tick["point"]["last"] == 149_9900
    assert state.history[-1] is tick["point"]
    assert state.tick(now_ms=1_100, interval=0.1)["trades"] == []


def test_other_symbol_adds_ignored():
    state = SymbolState("AAPL", midnight_ms=0)
    _apply(state, b"".join([
        encode_add(0, 1, "B", 300, "MSFT", 149_9900),
        encode_execute(0, 1, 100, 1),
    ]))
    assert not state._refs
    assert len(state.tape) == 0
    assert state.book.open_orders() == 0
