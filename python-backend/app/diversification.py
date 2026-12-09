"""Portfolio diversification check.

The browser sends each holding with its dollar value (shares times price). This module looks up
what kind of investment each one is, works out how the money is spread, and explains anything
lopsided in plain English. It never says what to buy or sell.
"""

import math
import threading
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime, timedelta, timezone

from app.stocks import InvalidSymbol, normalize_symbol

MAX_HOLDINGS = 25
MAX_INPUT_LENGTH = 4096
MAX_VALUE = 1e15
PROFILE_TTL = timedelta(hours=24)
MAX_PENDING = 32
SINGLE_HOLDING_LIMIT = 0.25  # one stock above this share of the portfolio is flagged
SECTOR_LIMIT = 0.40  # one sector above this share of the portfolio is flagged
MIN_HOLDINGS = 5  # fewer holdings than this is flagged
RETRY_AFTER = timedelta(minutes=10)  # how long a symbol Yahoo failed on is left alone
MAX_PROFILES = 500  # bounds the in-memory caches
PROFILE_WAIT_SECONDS = 8  # stays under the 12 second limit of the Java proxy

TYPES = ["Stocks", "Bonds", "International", "Real estate", "Other", "Unclassified"]

# Preserved explicit profiles for common funds without treating every fund as multi-sector.
KNOWN_PROFILES = {
    "VOO": {"type": "Stocks", "sector": None, "fund": True},
    "AGG": {"type": "Bonds", "sector": None, "fund": True},
    "VXUS": {"type": "International", "sector": None, "fund": True},
    "VNQ": {"type": "Real estate", "sector": "Real Estate", "fund": True},
}

_profiles: dict[str, dict] = {}
_profile_expiry: dict[str, datetime] = {}
_pending: dict = {}
_retry_at: dict[str, datetime] = {}
_lock = threading.Lock()
_pool = ThreadPoolExecutor(max_workers=6, thread_name_prefix="diversification")


class InvalidHoldings(ValueError):
    """The holdings text could not be read."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def parse_holdings(raw: str) -> list[tuple[str, float]]:
    """Reads 'AAPL:1500.50,VOO:800' into [('AAPL', 1500.5), ('VOO', 800.0)]."""
    # Rejected oversized requests and arithmetic overflow before scheduling provider work.
    if len(raw or "") > MAX_INPUT_LENGTH:
        raise InvalidHoldings("The holdings request is too large.")
    parts = [part for part in (raw or "").split(",") if part.strip()]
    if len(parts) > 100:
        raise InvalidHoldings("Combine duplicate lots before checking holdings.")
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
        if not math.isfinite(value) or value <= 0 or value > MAX_VALUE:
            raise InvalidHoldings(
                "Each holding's value must be more than zero and no greater than 1,000 trillion USD."
            )
        try:
            symbol = normalize_symbol(symbol)
        except InvalidSymbol as error:
            raise InvalidHoldings(str(error))
        totals[symbol] = totals.get(symbol, 0.0) + value  # the same stock twice is one holding
    if len(totals) > MAX_HOLDINGS:
        raise InvalidHoldings(f"Check up to {MAX_HOLDINGS} holdings at a time.")
    if sum(totals.values()) > MAX_VALUE:
        raise InvalidHoldings("The total portfolio value is too large.")
    return list(totals.items())


def classify(info: dict) -> dict | None:
    """Turns Yahoo's description of a security into a type and a sector, or None if it has none."""
    kind = str(info.get("quoteType") or "").upper()
    if kind not in ("EQUITY", "ETF", "MUTUALFUND"):
        return None
    if kind in ("ETF", "MUTUALFUND"):
        category = str(info.get("category") or "").lower()
        if any(word in category for word in ("bond", "treasury", "fixed income", "government")):
            return {"type": "Bonds", "sector": None, "fund": True}
        if "real estate" in category:
            return {"type": "Real estate", "sector": "Real Estate", "fund": True}
        # Preserved sector concentration for thematic funds; did not assume every ETF was broad.
        sectors = {
            "technology": "Technology",
            "financial": "Financial Services",
            "health": "Healthcare",
            "energy": "Energy",
            "utilities": "Utilities",
            "consumer cyclical": "Consumer Cyclical",
            "consumer defensive": "Consumer Defensive",
            "industrials": "Industrials",
            "basic materials": "Basic Materials",
            "communications": "Communication Services",
        }
        sector = next((name for word, name in sectors.items() if word in category), None)
        if any(
            word in category
            for word in (
                "commodity",
                "commodities",
                "precious metal",
                "digital asset",
                "single stock",
                "single-stock",
                "trading",
            )
        ):
            return {"type": "Other", "sector": sector, "fund": True, "concentrated": True}
        if any(word in category for word in ("foreign", "world", "emerging", "europe", "pacific")):
            return {"type": "International", "sector": sector, "fund": True}
        if not sector and not any(
            word in category
            for word in (
                "large",
                "mid-cap",
                "mid cap",
                "small",
                "total stock",
                "equity income",
                "allocation",
            )
        ):
            return None
        return {"type": "Stocks", "sector": sector, "fund": True}
    sector = info.get("sector") or None
    country = info.get("country")
    if not sector or not country:
        return None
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
        if ticker in _profiles and _profile_expiry.get(ticker, now) > now:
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
            oldest = next(iter(table))
            table.pop(oldest)
            _profile_expiry.pop(oldest, None)
        if profile:
            _profiles[ticker] = profile
            _profile_expiry[ticker] = _now() + PROFILE_TTL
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
    unknown = 0.0
    for p in positions:
        by_type[p["type"]] += p["value"]
        if p["sector"]:
            by_sector[p["sector"]] = by_sector.get(p["sector"], 0.0) + p["value"]
        elif p.get("fund"):
            funds += p["value"]
        else:
            unknown += p["value"]
    if funds:
        by_sector["Funds (no sector look-through)"] = funds
    if unknown:
        by_sector["Unknown sector"] = unknown

    warnings = []
    penalty = 0

    # Checked individual and specialized positions separately from broader fund wrappers.
    single = [
        p
        for p in sorted(positions, key=lambda p: p["value"], reverse=True)
        if (not p.get("fund") or p.get("concentrated"))
        and weights[p["symbol"]] > SINGLE_HOLDING_LIMIT
    ]
    for p in single:
        share = weights[p["symbol"]]
        warnings.append(
            {
                "level": "high" if share > 0.5 else "medium",
                "code": "single_holding",
                "message": (
                    f"{p['symbol']} is {share * 100:.0f}% of the included portfolio. "
                    "Changes in this position have a substantial effect on the total."
                ),
            }
        )
    if single:
        top = weights[single[0]["symbol"]]
        penalty += min(35, round((top - SINGLE_HOLDING_LIMIT) * 60))

    sector_shares = {
        name: value / total
        for name, value in by_sector.items()
        if name not in ("Funds (no sector look-through)", "Unknown sector")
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

    if count < MIN_HOLDINGS and not any(p.get("fund") for p in positions):
        warnings.append(
            {
                "level": "medium",
                "code": "few_holdings",
                "message": (
                    f"You hold {count} {'investment' if count == 1 else 'investments'}. "
                    "Holding count alone does not measure underlying diversification or correlation."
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
                    "No bond allocation was identified. This check does not determine an appropriate asset mix."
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
                    "No international allocation was identified. Funds may have overseas exposure that this check cannot see."
                ),
            }
        )
        penalty += 10

    score = max(0, 100 - penalty)
    if single and weights[single[0]["symbol"]] > 0.5:
        score = min(score, 49)
    if any(share > SECTOR_LIMIT for share in sector_shares.values()):
        score = min(score, 74)
    if any(not p["known"] for p in positions):
        score = None
        rating = "Incomplete classification"
    elif score >= 75:
        rating = "Well diversified"
    elif score >= 50:
        rating = "Moderately diversified"
    else:
        rating = "Concentrated"
    return {
        "score": score,
        "rating": rating,
        "total_value": total,
        "holdings": [
            {
                "symbol": p["symbol"],
                "percent": _share(p["value"], total),
                "type": p["type"],
                "sector": p["sector"] or ("Fund" if p.get("fund") else None),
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
    # Shared in-flight work and bounded the executor queue across simultaneous public requests.
    futures = {}
    ready = {}
    now = _now()
    with _lock:
        for symbol, _ in holdings:
            if symbol in KNOWN_PROFILES:
                ready[symbol] = KNOWN_PROFILES[symbol]
                continue
            if symbol in _profiles and _profile_expiry.get(symbol, now) > now:
                ready[symbol] = _profiles[symbol]
                continue
            if _retry_at.get(symbol, now) > now:
                continue
            if symbol not in _pending and len(_pending) < MAX_PENDING:
                _pending[symbol] = _pool.submit(_profile, symbol)
            if symbol in _pending:
                futures[symbol] = _pending[symbol]
    wait(list(futures.values()), timeout=PROFILE_WAIT_SECONDS)
    with _lock:
        for symbol, future in list(_pending.items()):
            if future.done():
                _pending.pop(symbol, None)
    positions = []
    for symbol, value in holdings:
        future = futures.get(symbol)
        profile = ready.get(symbol)
        if profile is None and future and future.done() and not future.exception():
            profile = future.result()
        # Preserved missing classifications explicitly instead of fabricating stock exposure.
        positions.append(
            {
                "symbol": symbol,
                "value": value,
                "type": profile["type"] if profile else "Unclassified",
                "fund": profile.get("fund", False) if profile else False,
                "concentrated": profile.get("concentrated", False) if profile else False,
                "sector": profile["sector"] if profile else None,
                "known": profile is not None,
            }
        )
    return analyze(positions)
