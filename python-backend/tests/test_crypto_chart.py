from datetime import datetime, timedelta, timezone
from threading import Event
import pandas as pd
import pytest
from fastapi import HTTPException
from app import benchmark_chart as chart
from app import quotes, stocks
from app.routers import quotes as router


@pytest.fixture
def source(monkeypatch):
    state = {"now": datetime(2026, 12, 9, tzinfo=timezone.utc), "calls": [], "verified": [], "fail": False}
    monkeypatch.setattr(chart, "_cache", {})
    monkeypatch.setattr(chart, "_attempts", {})
    monkeypatch.setattr(chart, "_pending", {})
    monkeypatch.setattr(chart, "_now", lambda: state["now"])

    def prices(symbol, require_currency=True):
        state["calls"].append(symbol)
        if state["fail"]:
            raise ConnectionError("No provider")
        return pd.Series(range(100, 2300), index=pd.date_range(end="2026-12-09", periods=2200))

    monkeypatch.setattr(chart, "get_prices", prices)
    def recent(symbol, period, crypto):
        if state["fail"]:
            raise ConnectionError("No provider")
        return pd.Series([100., 102.], index=pd.date_range("2026-12-09T10:00Z", periods=2, freq="5min"))
    monkeypatch.setattr(chart, "_recent", recent)
    monkeypatch.setattr(quotes, "crypto_quote", lambda symbol: state["verified"].append(symbol) or {"symbol": symbol})
    return state


@pytest.mark.parametrize("period", ["1mo", "6mo", "1y", "5y"])
def test_crypto_calendar_windows_returned_only_real_usd_closes(source, period):
    result = chart.crypto_chart("btc", period)
    assert result["symbol"] == "BTC" and result["currency"] == "USD"
    assert result["timezone"] == "UTC" and result["interval"] == "1d"
    assert result["points"][-1] == {"date": "2026-12-09", "close": 2299}
    assert 2 <= len(result["points"]) <= 2000
    if period == "5y":
        assert 1800 < len(result["points"]) < 1840
    assert source["calls"] == ["BTC-USD"]
    assert source["verified"] == ["btc"]


@pytest.mark.parametrize("period,interval", [("1d", "5m"), ("5d", "15m")])
def test_crypto_intraday_ranges_used_utc_observations(source, monkeypatch, period, interval):
    calls = []
    def recent(symbol, requested, crypto):
        calls.append((symbol, requested, crypto))
        return pd.Series([99., 101.], index=pd.date_range("2026-12-09T10:00Z", periods=2, freq="5min"))
    monkeypatch.setattr(chart, "_recent", recent)
    result = chart.crypto_chart("ETH", period)
    assert calls == [("ETH-USD", period, True)]
    assert result["interval"] == interval and result["points"][0]["date"].endswith("+00:00")


def test_crypto_validation_and_unknown_symbols_did_not_download_history(source, monkeypatch):
    with pytest.raises(quotes.InvalidSymbol):
        chart.crypto_chart("https://example.com", "1d")
    with pytest.raises(HTTPException) as failure:
        chart.crypto_chart("BTC", "1h")
    assert failure.value.status_code == 400
    def unknown(symbol):
        raise quotes.UnknownSymbol("No such coin")
    monkeypatch.setattr(quotes, "crypto_quote", unknown)
    with pytest.raises(HTTPException) as failure:
        router.crypto_history("MISSING", "1d")
    assert failure.value.status_code == 404 and source["calls"] == []


def test_crypto_stale_cache_kept_original_fetch_time_then_expired(source):
    first = chart.crypto_chart("BTC", "1mo")
    # Expired the normal day cache while retaining a recent chart snapshot for an intraday outage.
    chart._cache[("BTC-USD", "1d", True)] = (source["now"], first)
    source["now"] += timedelta(minutes=6)
    source["fail"] = True
    stale = chart.crypto_chart("BTC", "1d")
    assert stale["stale"] and stale["fetched_at"] == first["fetched_at"]
    source["now"] += timedelta(days=2)
    with pytest.raises(HTTPException):
        chart.crypto_chart("BTC", "1d")


def test_stock_and_crypto_chart_contexts_did_not_share_intraday_snapshots(source, monkeypatch):
    monkeypatch.setattr(stocks, "verified_stock_prices", lambda symbol: None)
    monkeypatch.setattr(chart, "_recent", lambda symbol, period, crypto: pd.Series(
        [10. if crypto else 100., 20. if crypto else 200.],
        index=pd.date_range("2026-12-09T10:00Z", periods=2, freq="5min")))
    stock = chart.stock_chart("BTC-USD", "1d")
    coin = chart.crypto_chart("BTC", "1d")
    assert stock["points"][0]["close"] == 100.
    assert coin["points"][0]["close"] == 10.


def test_completed_chart_work_released_pending_slot_after_caller_timeout(source, monkeypatch):
    entered, release, finished = Event(), Event(), Event()
    released = Event()
    original = chart._load_chart
    def delayed(*args):
        entered.set()
        assert release.wait(2)
        result = original(*args)
        finished.set()
        return result
    monkeypatch.setattr(chart, "_load_chart", delayed)
    with chart._lock:
        future = chart._workers.submit(delayed, "BTC-USD", "1mo", True, source["now"], None)
        key = ("BTC-USD", "1mo", True)
        chart._pending[key] = future
        def done(completed):
            chart._forget_chart(key, completed)
            released.set()
        future.add_done_callback(done)
    assert entered.wait(2)
    release.set()
    future.result(timeout=3)
    assert released.wait(2)
    with chart._lock:
        assert key not in chart._pending
