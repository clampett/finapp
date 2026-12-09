from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException

from app import diversification as div
from app.routers import portfolio as portfolio_router


@pytest.fixture
def yahoo(monkeypatch):
    # A fake Yahoo that describes a few symbols and counts how often it is asked.
    state = {
        "calls": [],
        "down": False,
        "now": datetime(2026, 12, 9, tzinfo=timezone.utc),
        "info": {
            "AAPL": {"quoteType": "EQUITY", "sector": "Technology", "country": "United States"},
            "MSFT": {"quoteType": "EQUITY", "sector": "Technology", "country": "United States"},
            "NVDA": {"quoteType": "EQUITY", "sector": "Technology", "country": "United States"},
            "JPM": {
                "quoteType": "EQUITY",
                "sector": "Financial Services",
                "country": "United States",
            },
            "TSM": {"quoteType": "EQUITY", "sector": "Technology", "country": "Taiwan"},
            "BND": {"quoteType": "ETF", "category": "Intermediate Core Bond"},
        },
    }

    def fake_fetch(ticker):
        state["calls"].append(ticker)
        if state["down"]:
            raise ConnectionError("yahoo is down")
        return state["info"].get(ticker, {})

    monkeypatch.setattr(div, "_fetch_info", fake_fetch)
    monkeypatch.setattr(div, "_now", lambda: state["now"])
    monkeypatch.setattr(div, "_profiles", {})
    monkeypatch.setattr(div, "_retry_at", {})
    monkeypatch.setattr(div, "_profile_expiry", {})
    monkeypatch.setattr(div, "_pending", {})
    return state


def stock(symbol, value, sector="Technology", kind="Stocks"):
    return {"symbol": symbol, "value": value, "type": kind, "sector": sector, "known": True}


def fund(symbol, value, kind="Stocks"):
    return {
        "symbol": symbol,
        "value": value,
        "type": kind,
        "sector": None,
        "known": True,
        "fund": True,
    }


def codes(result):
    return [warning["code"] for warning in result["warnings"]]


def test_holdings_text_is_read_and_repeats_are_added_together():
    assert div.parse_holdings("aapl:100, VOO:50.5 ,AAPL:25") == [("AAPL", 125.0), ("VOO", 50.5)]


@pytest.mark.parametrize(
    "raw", ["", "  ,", "AAPL", "AAPL:abc", "AAPL:0", "AAPL:-5", "AAPL:nan", "$$$:10"]
)
def test_unreadable_holdings_are_rejected(raw):
    with pytest.raises(div.InvalidHoldings):
        div.parse_holdings(raw)


def test_too_many_holdings_are_rejected():
    raw = ",".join(f"S{i}:10" for i in range(div.MAX_HOLDINGS + 1))
    with pytest.raises(div.InvalidHoldings):
        div.parse_holdings(raw)


def test_yahoo_descriptions_become_types_and_sectors():
    equity = {"quoteType": "EQUITY", "sector": "Healthcare", "country": "United States"}
    assert div.classify(equity) == {"type": "Stocks", "sector": "Healthcare"}
    assert div.classify({**equity, "country": "Japan"})["type"] == "International"
    assert div.classify({**equity, "sector": "Real Estate"})["type"] == "Real estate"
    assert div.classify({"quoteType": "ETF", "category": "Long Government"})["type"] == "Bonds"
    assert div.classify({"quoteType": "ETF", "category": "Foreign Large Blend"})["type"] == (
        "International"
    )
    assert div.classify({"quoteType": "ETF", "category": "Real Estate"})["type"] == "Real estate"
    assert div.classify({"quoteType": "ETF", "category": "Large Blend"}) == {
        "type": "Stocks",
        "sector": None,
        "fund": True,
    }
    assert div.classify({}) is None


def test_one_stock_is_flagged_as_the_whole_portfolio():
    result = div.analyze([stock("TSLA", 1000, "Consumer Cyclical")])
    assert codes(result) == [
        "single_holding",
        "sector",
        "few_holdings",
        "no_bonds",
        "no_international",
    ]
    assert result["warnings"][0]["level"] == "high"
    assert result["score"] < 20
    assert result["rating"] == "Concentrated"


def test_a_spread_out_portfolio_has_no_warnings():
    result = div.analyze(
        [
            fund("VOO", 200, "Stocks"),
            fund("AGG", 200, "Bonds"),
            fund("VXUS", 200, "International"),
            fund("VNQ", 200, "Real estate"),
            stock("AAPL", 200),
        ]
    )
    assert result["warnings"] == []
    assert result["score"] == 100
    assert result["rating"] == "Well diversified"


def test_a_sector_over_the_limit_is_flagged_even_when_no_stock_is():
    result = div.analyze(
        [
            stock("AAPL", 200),
            stock("MSFT", 200),
            stock("NVDA", 200),
            stock("JPM", 200, "Financial Services"),
            fund("AGG", 100, "Bonds"),
            fund("VXUS", 100, "International"),
        ]
    )
    assert "single_holding" not in codes(result)
    assert codes(result) == ["sector"]
    assert result["by_sector"][0] == {"name": "Technology", "percent": 60.0}


def test_a_fund_is_not_flagged_for_being_big():
    result = div.analyze([fund("VOO", 1000)])
    assert "single_holding" not in codes(result)
    assert "few_holdings" not in codes(result)
    assert result["by_sector"] == [{"name": "Funds (no sector look-through)", "percent": 100.0}]


def test_percentages_and_the_biggest_holding_first():
    result = div.analyze([stock("AAPL", 100), stock("MSFT", 300, "Technology")])
    assert [(h["symbol"], h["percent"]) for h in result["holdings"]] == [
        ("MSFT", 75.0),
        ("AAPL", 25.0),
    ]
    assert result["total_value"] == 400.0


def test_each_symbol_is_looked_up_once_and_remembered(yahoo):
    first = div.check_portfolio("AAPL:100,JPM:100,BND:100")
    div.check_portfolio("AAPL:50")
    assert sorted(yahoo["calls"]) == ["AAPL", "BND", "JPM"]
    assert {h["symbol"]: h["type"] for h in first["holdings"]}["BND"] == "Bonds"


def test_popular_funds_need_no_lookup(yahoo):
    result = div.check_portfolio("VOO:100,AGG:100,VXUS:100,VNQ:100")
    assert yahoo["calls"] == []
    assert [item["name"] for item in result["by_type"]] == [
        "Stocks",
        "Bonds",
        "International",
        "Real estate",
    ]


def test_yahoo_being_down_still_gives_an_answer(yahoo):
    yahoo["down"] = True
    result = div.check_portfolio("AAPL:100,ZZZZ:100")
    assert result["unclassified"] == ["AAPL", "ZZZZ"]
    assert result["score"] is None
    assert result["by_type"] == [{"name": "Unclassified", "percent": 100.0}]


def test_a_failed_lookup_is_retried_after_a_wait(yahoo):
    yahoo["down"] = True
    div.check_portfolio("AAPL:100")
    div.check_portfolio("AAPL:100")
    assert yahoo["calls"] == ["AAPL"]
    yahoo["down"] = False
    yahoo["now"] += div.RETRY_AFTER + timedelta(seconds=1)
    assert div.check_portfolio("AAPL:100")["unclassified"] == []


def test_the_route_reports_bad_input_as_400(yahoo):
    with pytest.raises(HTTPException) as caught:
        portfolio_router.diversification("AAPL:abc")
    assert caught.value.status_code == 400
    with pytest.raises(HTTPException) as caught:
        portfolio_router.diversification("")
    assert caught.value.status_code == 400
    assert portfolio_router.diversification("AAPL:100")["holdings"][0]["symbol"] == "AAPL"


@pytest.mark.parametrize(
    "raw", ["AAPL:1e309", "AAPL:1e308,AAPL:1e308", "AAPL:1e15,MSFT:1", "AAPL:1," * 101, "A" * 4097]
)
def test_request_limits_rejected_before_provider_work(raw):
    with pytest.raises(div.InvalidHoldings):
        div.parse_holdings(raw)


def test_sector_and_specialized_funds_are_not_assumed_broad():
    assert div.classify({"quoteType": "ETF", "category": "Technology"}) == {
        "type": "Stocks",
        "sector": "Technology",
        "fund": True,
    }
    assert div.classify({"quoteType": "ETF", "category": "Commodities Focused"})["type"] == "Other"
    assert div.classify({"quoteType": "ETF"}) is None
    assert div.classify({"quoteType": "EQUITY", "country": "United States"}) is None
    assert div.classify({"quoteType": "CURRENCY"}) is None
    result = div.analyze([dict(fund("XLK", 100), sector="Technology")])
    assert "sector" in codes(result)
    assert result["score"] < 75
    assert result["by_sector"] == [{"name": "Technology", "percent": 100.0}]


def test_missing_sector_equity_is_not_reported_as_a_fund():
    result = div.analyze(
        [dict(stock("UNKNOWN", 100), known=False, sector=None, type="Unclassified")]
    )
    assert result["score"] is None
    assert result["holdings"][0]["sector"] is None
    assert result["by_sector"] == [{"name": "Unknown sector", "percent": 100.0}]


def test_dominant_single_stock_cannot_receive_well_diversified_rating():
    result = div.analyze(
        [stock("AAPL", 900), fund("AGG", 50, "Bonds"), fund("VXUS", 50, "International")]
    )
    assert result["score"] < 50
    assert result["rating"] == "Concentrated"


def test_profile_cache_expired_and_refetched(yahoo):
    div.check_portfolio("AAPL:100")
    yahoo["now"] += div.PROFILE_TTL + timedelta(seconds=1)
    div.check_portfolio("AAPL:200")
    assert yahoo["calls"] == ["AAPL", "AAPL"]


def test_saturated_queue_retained_known_profiles_without_scheduling(yahoo, monkeypatch):
    from concurrent.futures import Future

    monkeypatch.setattr(div, "_pending", {str(i): Future() for i in range(div.MAX_PENDING)})
    monkeypatch.setattr(div, "PROFILE_WAIT_SECONDS", 0)
    result = div.check_portfolio("VOO:100,AAPL:100")
    assert result["unclassified"] == ["AAPL"]
    assert len(div._pending) == div.MAX_PENDING
    assert yahoo["calls"] == []


def test_concurrent_requests_shared_provider_lookup(yahoo, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event

    entered, release = Event(), Event()

    def fetch(symbol):
        yahoo["calls"].append(symbol)
        entered.set()
        assert release.wait(3)
        return yahoo["info"][symbol]

    monkeypatch.setattr(div, "_fetch_info", fetch)
    monkeypatch.setattr(div, "PROFILE_WAIT_SECONDS", 0.01)
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(div.check_portfolio, "AAPL:100")
        assert entered.wait(3)
        second = pool.submit(div.check_portfolio, "AAPL:200")
        first.result()
        second.result()
        assert yahoo["calls"] == ["AAPL"]
        release.set()
    for future in list(div._pending.values()):
        future.result(timeout=3)


def test_specialized_fund_concentration_was_not_exempt(yahoo):
    yahoo["info"]["GLD"] = {"quoteType": "ETF", "category": "Commodities Focused"}
    result = div.check_portfolio("GLD:1000")
    assert "single_holding" in codes(result)
    assert result["score"] < 50
    assert (
        div.classify({"quoteType": "ETF", "category": "Foreign Technology"})["sector"]
        == "Technology"
    )


def test_positive_subcent_total_was_not_rounded_to_zero():
    result = div.analyze([fund("VOO", 0.001)])
    assert result["total_value"] == 0.001
    assert result["holdings"][0]["percent"] == 100.0
