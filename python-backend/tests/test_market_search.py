from collections import deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Event

import pytest
from fastapi import HTTPException
from app import market_search as search
from app.routers import stocks as router


@pytest.fixture
def source(monkeypatch):
    state = {"calls": [], "now": datetime(2026, 12, 9, tzinfo=timezone.utc), "fail": False}
    monkeypatch.setattr(search, "_cache", {})
    monkeypatch.setattr(search, "_pending", {})
    monkeypatch.setattr(search, "_attempts", deque())
    monkeypatch.setattr(search, "_now", lambda: state["now"])

    def provider(query):
        state["calls"].append(query)
        if state["fail"]:
            raise ConnectionError("Provider offline")
        return [
            {"symbol": "NVDA", "shortname": "NVIDIA", "quoteType": "EQUITY", "exchange": "NMS"},
            {"symbol": "SPY", "shortname": "SPDR S&P 500 ETF", "quoteType": "ETF", "exchange": "PCX"},
            {"symbol": "BTC-USD", "shortname": "Bitcoin USD", "quoteType": "CRYPTOCURRENCY", "exchange": "CCC"},
        ]

    monkeypatch.setattr(search, "_provider_search", provider)
    return state


def test_company_name_discovery_returned_us_equities_etfs_and_usd_crypto(source):
    result = search.search_symbols("nvidia")
    assert {(row["symbol"], row["kind"]) for row in result} == {
        ("NVDA", "stock"), ("SPY", "stock"), ("BTC", "crypto")
    }
    assert all(row["currency"] == "USD" for row in result)


def test_invalid_inputs_never_reached_the_provider(source):
    for query in ["", "  ", "https://example.com", "../secret", "a" * 81, "<script>", "a\x00b", None]:
        with pytest.raises(search.InvalidSearch):
            search.search_symbols(query)
    assert source["calls"] == []


def test_discovery_filtered_unsupported_exchanges_types_and_bad_symbols():
    rows = [
        {"symbol": "SHOP.TO", "shortname": "Shopify", "quoteType": "EQUITY", "exchange": "TOR"},
        {"symbol": "BTC-EUR", "shortname": "Bitcoin EUR", "quoteType": "CRYPTOCURRENCY", "exchange": "CCC"},
        {"symbol": "^GSPC", "shortname": "Index", "quoteType": "INDEX", "exchange": "SNP"},
        {"symbol": "A/B", "shortname": "Invalid", "quoteType": "EQUITY", "exchange": "NYQ"},
        {"symbol": "AAPL", "shortname": "Bad\nname", "quoteType": "EQUITY", "exchange": "NMS"},
        {"symbol": "AAPL", "shortname": "Apple", "quoteType": "EQUITY", "exchange": "NMS", "currency": {}},
        None,
    ]
    assert search._clean(rows) == []


def test_search_cache_reused_normalized_queries_and_expired(source):
    search.search_symbols("NVIDIA")
    search.search_symbols(" nvidia ")
    assert len(source["calls"]) == 1
    source["now"] += timedelta(minutes=16)
    search.search_symbols("Nvidia")
    assert len(source["calls"]) == 2


def test_parallel_searches_shared_one_provider_lookup(source, monkeypatch):
    entered, release = Event(), Event()
    original = search._provider_search

    def blocked(query):
        entered.set()
        assert release.wait(2)
        return original(query)

    monkeypatch.setattr(search, "_provider_search", blocked)
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = [pool.submit(search.search_symbols, "nvidia") for _ in range(8)]
        assert entered.wait(2)
        release.set()
        results = [future.result(timeout=3) for future in futures]
    assert len(source["calls"]) == 1
    assert all(result == results[0] for result in results)


def test_provider_outage_retained_local_discovery_without_fabricating_a_price(source):
    source["fail"] = True
    result = search.search_symbols("Apple")
    assert result[0]["symbol"] == "AAPL" and "price" not in result[0]
    with pytest.raises(search.SearchUnavailable):
        search.search_symbols("Unknown company xyz")


def test_search_budget_and_cache_stayed_bounded(source):
    for index in range(search.MAX_SEARCHES_PER_MINUTE):
        search.search_symbols(f"Company {index}")
    with pytest.raises(search.SearchBusy):
        search.search_symbols("One more unknown company")
    assert len(source["calls"]) == search.MAX_SEARCHES_PER_MINUTE
    assert search.search_symbols("Apple")[0]["symbol"] == "AAPL"
    assert len(search._cache) <= search.MAX_CACHED_SEARCHES


def test_route_exposed_search_before_dynamic_tickers_and_preserved_validation(source):
    paths = [route.path for route in router.router.routes]
    assert paths.index("/api/stocks/search") < paths.index("/api/stocks/{symbol}")
    assert router.stock_search("nvidia")[0]["currency"] == "USD"
    with pytest.raises(HTTPException) as failure:
        router.stock_search("<bad>")
    assert failure.value.status_code == 400
