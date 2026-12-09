"""Bounded chart history, shared by coach benchmarks and validated stock holdings."""

from datetime import datetime, timedelta, timezone
import threading
import math
import pandas as pd
from fastapi import HTTPException
from app.price_cache import get_prices
from app.coach_market import BENCHMARKS
from concurrent.futures import ThreadPoolExecutor, TimeoutError

_lock = threading.RLock()
_cache = {}
_attempts = {}
_pending = {}
_workers = ThreadPoolExecutor(max_workers=4, thread_name_prefix="market-chart")
PERIODS = {"1d", "5d", "1mo", "6mo", "1y", "5y"}


def _now():
    return datetime.now(timezone.utc)


def _intraday(symbol):
    import yfinance as yf

    # Requested five-minute regular-session bars and retained the latest available trading day.
    frame = yf.Ticker(symbol).history(
        period="5d", interval="5m", auto_adjust=True, prepost=False, timeout=8
    )
    if frame.empty or "Close" not in frame:
        raise ValueError("Intraday prices are unavailable.")
    prices = frame["Close"].dropna()
    if prices.index.tz is None:
        raise ValueError("The exchange timezone could not be verified.")
    local = prices.index.tz_convert("America/New_York")
    return prices[local.date == local[-1].date()]


def benchmark_chart(symbol, period):
    # Restricted provider requests to known benchmarks and their existing supported chart periods.
    if symbol not in BENCHMARKS or period not in {"1d", "1mo", "1y", "5y"}:
        raise HTTPException(status_code=400, detail="Choose a supported benchmark and timeframe.")
    return _chart_history(symbol, period)


def stock_chart(raw_symbol, period):
    from app.stocks import normalize_symbol, verified_stock_prices

    # Reused the stock lookup's USD verification, unknown-symbol backoff and cache-cap protection.
    symbol = normalize_symbol(raw_symbol)
    if period not in PERIODS:
        raise HTTPException(status_code=400, detail="Choose a supported chart timeframe.")
    verified_stock_prices(symbol)
    return _chart_history(symbol, period)


def crypto_chart(raw_symbol, period):
    from app.quotes import _extra_coin_ticker, crypto_quote

    ticker = _extra_coin_ticker(raw_symbol.strip().upper())
    if period not in PERIODS:
        raise HTTPException(status_code=400, detail="Choose a supported chart timeframe.")
    # Applied the quote service's unknown-symbol backoff and new-coin request budget before history downloads.
    crypto_quote(raw_symbol)
    result = _chart_history(ticker, period, crypto=True)
    return dict(result, symbol=ticker.removesuffix("-USD"))


def _recent(symbol, period, crypto):
    if not crypto and period == "1d":
        return _intraday(symbol)
    import yfinance as yf

    # Kept regular stock sessions distinct from the continuous UTC crypto market.
    frame = yf.Ticker(symbol).history(period="5d", interval="5m" if period == "1d" else "15m",
                                     auto_adjust=True, prepost=False, timeout=8)
    if frame.empty or "Close" not in frame:
        raise ValueError("Intraday prices are unavailable.")
    prices = frame["Close"].dropna().sort_index()
    if prices.empty or prices.index.tz is None:
        raise ValueError("The exchange timezone could not be verified.")
    if crypto and period == "1d":
        prices = prices.loc[prices.index >= prices.index[-1] - pd.Timedelta(days=1)]
    return prices


def _chart_history(symbol, period, crypto=False):
    now = _now()
    key = (symbol, period, crypto)
    ttl = timedelta(minutes=5) if period in {"1d", "5d"} else timedelta(hours=24)
    with _lock:
        cached = _cache.get(key)
        if cached and now - cached[0] < ttl:
            return dict(cached[1], stale=False)
        future = _pending.get(key)
        if future is not None:
            pass
        # Coalesced concurrent requests and backed off failures without requerying Yahoo on every click.
        elif key in _attempts and now - _attempts[key] < timedelta(minutes=5):
            if cached and now - cached[0] < timedelta(hours=24):
                return dict(cached[1], stale=True)
            raise HTTPException(
                status_code=503,
                detail="This timeframe is temporarily unavailable. Please try again later.",
            )
        # Bounded retained chart snapshots and retry entries even as holdings changed across users.
        if future is None:
            if len(_pending) >= 8:
                raise HTTPException(status_code=429, detail="Chart requests are busy. Try again shortly.")
            if key not in _attempts and len(_attempts) >= 256:
                _attempts.pop(next(iter(_attempts)))
            _attempts[key] = now
            future = _workers.submit(_load_chart, symbol, period, crypto, now, cached)
            _pending[key] = future
            future.add_done_callback(lambda completed: _forget_chart(key, completed))
    # Waited outside the shared lock so unrelated carousel instruments could load concurrently.
    try:
        return future.result(timeout=10)
    except TimeoutError as failure:
        raise HTTPException(status_code=503, detail="This timeframe took too long. Try again shortly.") from failure
    finally:
        if future.done():
            with _lock:
                if _pending.get(key) is future:
                    _pending.pop(key, None)


def _forget_chart(key, future):
    # Released completed work even after its original HTTP caller timed out.
    with _lock:
        if _pending.get(key) is future:
            _pending.pop(key, None)


def _load_chart(symbol, period, crypto, now, cached):
    key = (symbol, period, crypto)
    try:
        prices = (
            _recent(symbol, period, crypto) if period in {"1d", "5d"} else get_prices(symbol, require_currency=True)
        )
        prices = prices.sort_index()
        prices = prices[~prices.index.duplicated(keep="last")]
        if period not in {"1d", "5d"} and not prices.empty:
            # Anchored calendar windows to the latest available close rather than pretending cached prices were live.
            offset = (
                pd.DateOffset(months=1)
                if period == "1mo"
                else pd.DateOffset(months=6)
                if period == "6mo"
                else pd.DateOffset(years=int(period[0]))
            )
            prices = prices.loc[prices.index >= prices.index[-1] - offset]
        points = []
        for date, price in prices.items():
            if not math.isfinite(float(price)) or price <= 0:
                continue
            stamp = (
                date.tz_convert("UTC").isoformat()
                if period in {"1d", "5d"}
                else date.date().isoformat()
            )
            points.append({"date": stamp, "close": float(price)})
        if len(points) < 2:
            raise ValueError("At least two price observations are needed for a chart.")
        result = dict(
            symbol=symbol,
            period=period,
            interval="5m" if period == "1d" else "15m" if period == "5d" else "1d",
            timezone="UTC" if crypto else "America/New_York",
            currency="USD",
            adjusted=True,
            # Retained five calendar years of continuous daily crypto observations.
            points=points[-(2000 if crypto else 1500):],
            fetched_at=now.isoformat(),
        )
        with _lock:
            if key not in _cache and len(_cache) >= 256:
                _cache.pop(next(iter(_cache)))
            _cache[key] = (now, result)
        return dict(result, stale=False)
    except Exception as error:
        # Retained a dated stale chart briefly when the provider failed instead of inventing replacement points.
        if cached and now - cached[0] < timedelta(hours=24):
            return dict(cached[1], stale=True)
        raise HTTPException(
            status_code=503,
            detail="This timeframe is temporarily unavailable. Please try again later.",
        ) from error
