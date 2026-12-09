"""Bounded public symbol discovery; prices and currencies were verified again on lookup."""

import re
import threading
from collections import deque
from concurrent.futures import ThreadPoolExecutor, TimeoutError
from datetime import datetime, timedelta, timezone

from app.stocks import POPULAR_STOCKS, SYMBOL_PATTERN

_lock = threading.RLock()
_workers = ThreadPoolExecutor(max_workers=2, thread_name_prefix="market-search")
_cache = {}
_pending = {}
_attempts = deque()
SEARCH_TTL = timedelta(minutes=15)
MAX_SEARCHES_PER_MINUTE = 30
MAX_CACHED_SEARCHES = 128
US_EXCHANGES = {"NMS", "NGM", "NCM", "NAS", "NASDAQ", "NYQ", "NYSE", "ASE", "AMEX", "PCX", "NYSEARCA", "BTS", "BATS", "PNK", "OQB", "OQX", "OTC", "OTCMKTS"}
QUERY = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 .&'()\-]{0,79}$")
COIN = re.compile(r"^[A-Z0-9]{1,15}-USD$")


class InvalidSearch(ValueError):
    pass


class SearchBusy(RuntimeError):
    pass


class SearchUnavailable(RuntimeError):
    pass


def _now():
    return datetime.now(timezone.utc)


def _provider_search(query):
    import yfinance as yf

    return yf.Search(query, max_results=20, news_count=0, lists_count=0, include_cb=False,
                     recommended=0, timeout=5).quotes


def _local(query):
    lowered = query.casefold()
    return [{"symbol": symbol, "name": name, "kind": "stock", "exchange": "US", "currency": "USD"}
            for symbol, name in POPULAR_STOCKS.items()
            if lowered in symbol.casefold() or lowered in name.casefold()][:20]


def _clean(rows):
    found = {}
    if not isinstance(rows, list):
        return []
    for row in rows[:50]:
        if not isinstance(row, dict):
            continue
        symbol = row.get("symbol", "")
        name = row.get("shortname") or row.get("longname") or symbol
        exchange = row.get("exchange", "")
        kind = row.get("quoteType")
        if not all(isinstance(value, str) for value in [symbol, name, exchange, kind]):
            continue
        if row.get("currency") is not None and row.get("currency") != "USD":
            continue
        symbol, exchange = symbol.upper(), exchange.upper()
        if kind == "CRYPTOCURRENCY" and COIN.fullmatch(symbol):
            symbol, kind = symbol.removesuffix("-USD"), "crypto"
        elif kind in {"EQUITY", "ETF"} and exchange in US_EXCHANGES and SYMBOL_PATTERN.fullmatch(symbol):
            kind = "stock"
        else:
            continue
        if any(ord(character) < 32 for character in name):
            continue
        found[(kind, symbol)] = {"symbol": symbol, "name": name[:120], "kind": kind,
                                  "exchange": exchange, "currency": "USD"}
    return list(found.values())[:20]


def _search(query, key):
    try:
        rows = _clean(_provider_search(query))
        combined = {(row["kind"], row["symbol"]): row for row in rows}
        for row in _local(query):
            combined.setdefault((row["kind"], row["symbol"]), row)
        result = list(combined.values())[:20]
        with _lock:
            if key not in _cache and len(_cache) >= MAX_CACHED_SEARCHES:
                _cache.pop(next(iter(_cache)))
            _cache[key] = (_now(), result)
        return result
    except Exception as failure:
        local = _local(query)
        if local:
            return local
        raise SearchUnavailable("Symbol search is temporarily unavailable. Try an exact ticker.") from failure


def search_symbols(raw):
    if not isinstance(raw, str):
        raise InvalidSearch("Enter a company name, stock ticker or coin name.")
    query = " ".join(raw.strip().split())
    if not QUERY.fullmatch(query):
        raise InvalidSearch("Use 1–80 letters, numbers, spaces, dots or dashes for symbol search.")
    key, now = query.casefold(), _now()
    # Coalesced identical lookups and bounded unique provider requests without downloading price histories during search.
    with _lock:
        saved = _cache.get(key)
        if saved and now - saved[0] < SEARCH_TTL:
            return [dict(row) for row in saved[1]]
        future = _pending.get(key)
        if future is None:
            while _attempts and now - _attempts[0] >= timedelta(minutes=1):
                _attempts.popleft()
            if len(_pending) >= 2 or len(_attempts) >= MAX_SEARCHES_PER_MINUTE:
                local = _local(query)
                if local:
                    return local
                raise SearchBusy("Symbol searches are busy. Wait a moment and try again.")
            _attempts.append(now)
            future = _workers.submit(_search, query, key)
            _pending[key] = future
            future.add_done_callback(lambda completed: _forget(key, completed))
    try:
        return [dict(row) for row in future.result(timeout=7)]
    except TimeoutError as failure:
        raise SearchUnavailable("Symbol search took too long. Try an exact ticker.") from failure


def _forget(key, future):
    with _lock:
        if _pending.get(key) is future:
            _pending.pop(key, None)
