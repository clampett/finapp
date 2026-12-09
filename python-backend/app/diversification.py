"""Portfolio diversification check.

The browser sends each holding with its dollar value (shares times price). This module looks up
what kind of investment each one is, works out how the money is spread, and explains anything
lopsided in plain English. It never says what to buy or sell.
"""

import math
import re
import threading
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime, timedelta, timezone

from app.stocks import InvalidSymbol, normalize_symbol

MAX_HOLDINGS = 25
SINGLE_HOLDING_LIMIT = 0.25  # one stock above this share of the portfolio is flagged
SECTOR_LIMIT = 0.40  # one sector above this share of the portfolio is flagged
MIN_HOLDINGS = 5  # fewer holdings than this is flagged
RETRY_AFTER = timedelta(minutes=10)  # how long a symbol Yahoo failed on is left alone
MAX_PROFILES = 500  # bounds the in-memory caches
PROFILE_WAIT_SECONDS = 8  # stays under the 12 second limit of the Java proxy

TYPES = ["Stocks", "Bonds", "International", "Real estate"]

# Known without asking Yahoo, so the popular funds always work. Funds have no single sector
# because each one already holds hundreds of companies.
KNOWN_PROFILES = {
    "VOO": {"type": "Stocks", "sector": None},
    "AGG": {"type": "Bonds", "sector": None},
    "VXUS": {"type": "International", "sector": None},
    "VNQ": {"type": "Real estate", "sector": None},
}

_profiles: dict[str, dict] = {}
_retry_at: dict[str, datetime] = {}
_lock = threading.Lock()
_pool = ThreadPoolExecutor(max_workers=6, thread_name_prefix="diversification")


class InvalidHoldings(ValueError):
    """The holdings text could not be read."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def parse_holdings(raw: str) -> list[tuple[str, float]]:
    """Reads 'AAPL:1500.50,VOO:800' into [('AAPL', 1500.5), ('VOO', 800.0)]."""
    parts = [part for part in (raw or "").split(",") if part.strip()]
    if not parts:
        raise InvalidHoldings("Add at least one holding to check.")
    totals: dict[str, float] = {}
    for part in parts:
        symbol, separator, amount = part.partition(":")
        if not separator:
            raise InvalidHoldings("Each holding needs a symbol and a value, like AAPL:1500.")
        try:
            value = float(amount)
        except ValueError:
            raise InvalidHoldings(f"'{amount.strip()}' is not a number.")
        if not math.isfinite(value) or value <= 0:
            raise InvalidHoldings("Each holding's value must be more than zero.")
        try:
            symbol = normalize_symbol(symbol)
        except InvalidSymbol as error:
            raise InvalidHoldings(str(error))
        totals[symbol] = totals.get(symbol, 0.0) + value  # the same stock twice is one holding
    if len(totals) > MAX_HOLDINGS:
        raise InvalidHoldings(f"Check up to {MAX_HOLDINGS} holdings at a time.")
    return list(totals.items())


def classify(info: dict) -> dict | None:
    """Turns Yahoo's description of a security into a type and a sector, or None if it has none."""
    kind = str(info.get("quoteType") or "").upper()
    if not kind:
        return None
    if kind in ("ETF", "MUTUALFUND"):
        category = str(info.get("category") or "").lower()
        if any(word in category for word in ("bond", "treasury", "fixed income", "government")):
            return {"type": "Bonds", "sector": None}
        if "real estate" in category:
            return {"type": "Real estate", "sector": None}
        if any(word in category for word in ("foreign", "world", "emerging", "europe", "pacific")):
            return {"type": "International", "sector": None}
        return {"type": "Stocks", "sector": None}
    sector = info.get("sector") or None
    country = info.get("country")
    if sector == "Real Estate":
        return {"type": "Real estate", "sector": sector}
    if country and country != "United States":
        return {"type": "International", "sector": sector}
    return {"type": "Stocks", "sector": sector}


def _fetch_info(ticker: str) -> dict:
    import yfinance as yf  # imported here so the tests can run without it

    return yf.Ticker(ticker).info


def _profile(ticker: str) -> dict | None:
    if ticker in KNOWN_PROFILES:
        return KNOWN_PROFILES[ticker]
    now = _now()
    with _lock:
        if ticker in _profiles:
            return _profiles[ticker]
        if _retry_at.get(ticker, now) > now:
            return None  # Yahoo failed recently, so do not ask again yet
    try:
        profile = classify(_fetch_info(ticker))
    except Exception:
        profile = None
    with _lock:
        table = _profiles if profile else _retry_at
        if ticker not in table and len(table) >= MAX_PROFILES:
            table.pop(next(iter(table)))
        if profile:
            _profiles[ticker] = profile
            _retry_at.pop(ticker, None)
        else:
            _retry_at[ticker] = _now() + RETRY_AFTER
    return profile


def _share(part: float, total: float) -> float:
    return round(part / total * 100, 1)


def _ranked(totals: dict[str, float], total: float) -> list[dict]:
    ordered = sorted(totals.items(), key=lambda item: item[1], reverse=True)
    return [{"name": name, "percent": _share(value, total)} for name, value in ordered]


def analyze(positions: list[dict]) -> dict:
    """positions: dicts with symbol, value, type, sector (None for funds) and known."""
    total = sum(p["value"] for p in positions)
    count = len(positions)
    weights = {p["symbol"]: p["value"] / total for p in positions}

    by_type = {name: 0.0 for name in TYPES}
    by_sector: dict[str, float] = {}
    funds = 0.0
    for p in positions:
        by_type[p["type"]] += p["value"]
        if p["sector"]:
            by_sector[p["sector"]] = by_sector.get(p["sector"], 0.0) + p["value"]
        elif p["known"]:
            funds += p["value"]  # a fund spreads itself over many sectors
    if funds:
        by_sector["Diversified funds"] = funds

    warnings = []
    penalty = 0

    # One company is risky, so single stocks are checked. Funds already hold many companies.
    single = [
        p
        for p in sorted(positions, key=lambda p: p["value"], reverse=True)
        if p["sector"] and weights[p["symbol"]] > SINGLE_HOLDING_LIMIT
    ]
    for p in single:
        share = weights[p["symbol"]]
        warnings.append(
            {
                "level": "high" if share > 0.5 else "medium",
                "code": "single_holding",
                "message": (
                    f"{p['symbol']} is {share * 100:.0f}% of your portfolio. If it drops, your "
                    f"whole portfolio takes most of the hit."
                ),
            }
        )
    if single:
        top = weights[single[0]["symbol"]]
        penalty += min(35, round((top - SINGLE_HOLDING_LIMIT) * 60))

    sector_shares = {
        name: value / total for name, value in by_sector.items() if name != "Diversified funds"
    }
    if sector_shares:
        name, share = max(sector_shares.items(), key=lambda item: item[1])
        if share > SECTOR_LIMIT:
            warnings.append(
                {
                    "level": "medium",
                    "code": "sector",
                    "message": (
                        f"{share * 100:.0f}% of your portfolio is in {name}. Companies in the "
                        f"same sector tend to rise and fall together."
                    ),
                }
            )
            penalty += min(20, round((share - SECTOR_LIMIT) * 40))

    if count < MIN_HOLDINGS:
        warnings.append(
            {
                "level": "medium",
                "code": "few_holdings",
                "message": (
                    f"You hold {count} {'investment' if count == 1 else 'investments'}. "
                    f"Spreading money over at least {MIN_HOLDINGS} lowers the risk from any one."
                ),
            }
        )
        penalty += (MIN_HOLDINGS - count) * 5

    if by_type["Bonds"] == 0:
        warnings.append(
            {
                "level": "info",
                "code": "no_bonds",
                "message": (
                    "You have no bonds. Bonds usually move differently from stocks and can "
                    "steady a portfolio."
                ),
            }
        )
        penalty += 10
    if by_type["International"] == 0:
        warnings.append(
            {
                "level": "info",
                "code": "no_international",
                "message": (
                    "You have nothing outside the U.S. International investments can do well "
                    "when U.S. stocks do not."
                ),
            }
        )
        penalty += 10

    score = max(0, 100 - penalty)
    if score >= 75:
        rating = "Well diversified"
    elif score >= 50:
        rating = "Moderately diversified"
    else:
        rating = "Concentrated"
    return {
        "score": score,
        "rating": rating,
        "total_value": round(total, 2),
        "holdings": [
            {
                "symbol": p["symbol"],
                "percent": _share(p["value"], total),
                "type": p["type"],
                "sector": p["sector"] or ("Fund" if p["known"] else None),
            }
            for p in sorted(positions, key=lambda p: p["value"], reverse=True)
        ],
        "by_type": [
            {"name": name, "percent": _share(value, total)}
            for name, value in by_type.items()
            if value
        ],
        "by_sector": _ranked(by_sector, total),
        "warnings": warnings,
        "unclassified": [p["symbol"] for p in positions if not p["known"]],
    }


def check_portfolio(raw: str) -> dict:
    holdings = parse_holdings(raw)
    futures = {symbol: _pool.submit(_profile, symbol) for symbol, _ in holdings}
    wait(list(futures.values()), timeout=PROFILE_WAIT_SECONDS)
    positions = []
    for symbol, value in holdings:
        future = futures[symbol]
        profile = future.result() if future.done() and not future.exception() else None
        # A symbol Yahoo could not describe is counted as a plain stock and listed as unclassified.
        positions.append(
            {
                "symbol": symbol,
                "value": value,
                "type": profile["type"] if profile else "Stocks",
                "sector": profile["sector"] if profile else None,
                "known": profile is not None,
            }
        )
    return analyze(positions)
