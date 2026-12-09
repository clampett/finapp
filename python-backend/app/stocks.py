"""Stock lookup by symbol, built on the price cache.

Any well-formed symbol can be looked up, but Yahoo is protected three ways:
symbols are format-checked before any network call, symbols Yahoo does not
know are remembered for a while, and the number of different symbols kept in
the cache is capped.
"""

import re
import threading
from datetime import datetime, timedelta, timezone

from app.market_data import get_ticker_stats
from app.names import lookup_name
from app.price_cache import NoPriceData, get_prices

# Suggested in the Investing tab before anyone types a symbol.
POPULAR_STOCKS = {
    "VOO": "Vanguard S&P 500 ETF",
    "AGG": "iShares Core U.S. Aggregate Bond ETF",
    "VXUS": "Vanguard Total International Stock ETF",
    "VNQ": "Vanguard Real Estate ETF",
    "AAPL": "Apple",
    "MSFT": "Microsoft",
    "GOOGL": "Alphabet (Google)",
    "AMZN": "Amazon",
    "NVDA": "NVIDIA",
    "TSLA": "Tesla",
    "JPM": "JPMorgan Chase",
    "KO": "Coca-Cola",
    "JNJ": "Johnson & Johnson",
    "SPY": "SPDR S&P 500 ETF Trust",
    "QQQ": "Invesco QQQ Trust",
    "DIA": "SPDR Dow Jones Industrial Average ETF",
    "IWM": "iShares Russell 2000 ETF",
    "BRK-B": "Berkshire Hathaway Class B",
    "META": "Meta Platforms",
    "AVGO": "Broadcom",
    "AMD": "Advanced Micro Devices",
    "ORCL": "Oracle",
    "CRM": "Salesforce",
    "PLTR": "Palantir Technologies",
    "V": "Visa",
    "MA": "Mastercard",
    "BAC": "Bank of America",
    "GS": "Goldman Sachs",
    "XOM": "Exxon Mobil",
    "CVX": "Chevron",
    "UNH": "UnitedHealth Group",
    "LLY": "Eli Lilly",
    "ABBV": "AbbVie",
    "COST": "Costco Wholesale",
    "WMT": "Walmart",
    "HD": "Home Depot",
    "PG": "Procter & Gamble",
    "DIS": "Walt Disney",
    "NFLX": "Netflix",
    "CAT": "Caterpillar",
    "GE": "GE Aerospace",
    "TLT": "iShares 20+ Year Treasury Bond ETF",
    "GLD": "SPDR Gold Shares",
    "VTI": "Vanguard Total Stock Market ETF",
    "BND": "Vanguard Total Bond Market ETF",
    "SCHD": "Schwab US Dividend Equity ETF",
    "XLK": "Technology Select Sector SPDR Fund",
    "XLF": "Financial Select Sector SPDR Fund",
    "XLE": "Energy Select Sector SPDR Fund",
    "XLV": "Health Care Select Sector SPDR Fund",
}

SYMBOL_PATTERN = re.compile(r"^[A-Z0-9][A-Z0-9.\-]{0,9}$")
# Enforced the shared cache limit transactionally in price_cache, including popular symbols.
UNKNOWN_TTL = timedelta(hours=1)  # how long a symbol Yahoo does not know is remembered
HISTORY_POINTS = 252  # about one year of trading days, for the chart
MIN_STATS_POINTS = 252  # under a year of prices is too short to annualize

_unknown_until: dict[str, datetime] = {}
_unknown_lock = threading.RLock()


class InvalidSymbol(ValueError):
    """The symbol is not a plausible ticker."""


class SymbolNotFound(LookupError):
    """Yahoo has no price history for the symbol."""


class TooManySymbols(RuntimeError):
    """The cache is full of other symbols."""


def normalize_symbol(raw: str) -> str:
    symbol = raw.strip().upper()
    if not SYMBOL_PATTERN.match(symbol):
        raise InvalidSymbol(
            "Symbols are 1 to 10 letters, numbers, dots, or dashes (for example AAPL)."
        )
    return symbol


def _fetch_ticker_dividend_data(symbol: str):
    import yfinance as yf

    ticker = yf.Ticker(symbol)
    divs = getattr(ticker, "dividends", None)
    info = getattr(ticker, "info", {})
    return divs, info


def get_dividend_info(symbol: str, latest_price: float = 0.0) -> dict:
    try:
        divs, info = _fetch_ticker_dividend_data(symbol)
        if divs is not None and not divs.empty:
            valid_divs = divs[divs > 0]
            if not valid_divs.empty:
                last_date = valid_divs.index[-1]
                last_dt = (
                    last_date.to_pydatetime()
                    if hasattr(last_date, "to_pydatetime")
                    else last_date
                )
                if last_dt.tzinfo is not None:
                    last_dt = last_dt.astimezone(timezone.utc)
                else:
                    last_dt = last_dt.replace(tzinfo=timezone.utc)

                now = datetime.now(timezone.utc)
                if (now - last_dt).days <= 550:
                    latest_payout = round(float(valid_divs.iloc[-1]), 4)
                    one_year_ago = now - timedelta(days=370)
                    last_year_payouts = [
                        d
                        for d in valid_divs.index
                        if (
                            d.to_pydatetime().astimezone(timezone.utc)
                            if (hasattr(d, "to_pydatetime") and d.tzinfo)
                            else d.replace(tzinfo=timezone.utc)
                        )
                        >= one_year_ago
                    ]
                    count = len(last_year_payouts)

                    if count >= 10:
                        freq = "monthly"
                        rate = round(latest_payout * 12, 4)
                    elif count in (3, 4, 5):
                        freq = "quarterly"
                        rate = round(latest_payout * 4, 4)
                    elif count == 2:
                        freq = "semiannual"
                        rate = round(latest_payout * 2, 4)
                    elif count == 1:
                        freq = "annual"
                        rate = round(latest_payout, 4)
                    else:
                        if len(valid_divs) >= 2:
                            diffs = [
                                (valid_divs.index[i] - valid_divs.index[i - 1]).days
                                for i in range(max(1, len(valid_divs) - 4), len(valid_divs))
                            ]
                            median_days = sum(diffs) / len(diffs) if diffs else 90
                            if median_days <= 45:
                                freq = "monthly"
                                rate = round(latest_payout * 12, 4)
                            elif median_days <= 120:
                                freq = "quarterly"
                                rate = round(latest_payout * 4, 4)
                            elif median_days <= 220:
                                freq = "semiannual"
                                rate = round(latest_payout * 2, 4)
                            else:
                                freq = "annual"
                                rate = round(latest_payout, 4)
                        else:
                            freq = "quarterly"
                            rate = round(latest_payout * 4, 4)

                    div_yield = (
                        round((rate / latest_price) * 100, 2) if latest_price > 0 else None
                    )
                    return {
                        "pays_dividend": True,
                        "dividend_per_share": latest_payout,
                        "dividend_frequency": freq,
                        "dividend_rate": rate,
                        "dividend_yield": div_yield,
                    }

        if info and isinstance(info, dict):
            rate = info.get("dividendRate")
            last_val = info.get("lastDividendValue")
            yield_val = info.get("dividendYield") or info.get("trailingAnnualDividendYield")
            if rate and float(rate) > 0:
                rate_f = float(rate)
                per_share = (
                    float(last_val)
                    if last_val and float(last_val) > 0
                    else round(rate_f / 4, 4)
                )
                ratio = rate_f / per_share if per_share > 0 else 4
                if 10.5 <= ratio <= 13.5:
                    freq = "monthly"
                elif 1.8 <= ratio <= 2.5:
                    freq = "semiannual"
                elif 0.8 <= ratio <= 1.2:
                    freq = "annual"
                else:
                    freq = "quarterly"

                y_pct = (
                    round(float(yield_val) * 100, 2)
                    if yield_val
                    else (
                        round((rate_f / latest_price) * 100, 2)
                        if latest_price > 0
                        else None
                    )
                )
                return {
                    "pays_dividend": True,
                    "dividend_per_share": round(per_share, 4),
                    "dividend_frequency": freq,
                    "dividend_rate": round(rate_f, 4),
                    "dividend_yield": y_pct,
                }
    except Exception:
        pass

    return {
        "pays_dividend": False,
        "dividend_per_share": None,
        "dividend_frequency": None,
        "dividend_rate": None,
        "dividend_yield": None,
    }


def verified_stock_prices(raw_symbol: str):
    symbol = normalize_symbol(raw_symbol)
    now = datetime.now(timezone.utc)

    # Protected negative-cache edits from concurrent carousel and direct-lookup requests.
    with _unknown_lock:
        for key, expiry in list(_unknown_until.items()):
            if expiry <= now:
                _unknown_until.pop(key, None)
        expires = _unknown_until.get(symbol)
        if expires and expires > now:
            raise SymbolNotFound(f"No price data found for '{symbol}'.")

    try:
        prices = get_prices(symbol, require_currency=True)
    except NoPriceData:
        with _unknown_lock:
            if len(_unknown_until) >= 200:
                _unknown_until.pop(next(iter(_unknown_until)), None)
            _unknown_until[symbol] = now + UNKNOWN_TTL
        raise SymbolNotFound(f"No price data found for '{symbol}'.")

    return prices


def lookup_stock(raw_symbol: str) -> dict:
    symbol = normalize_symbol(raw_symbol)
    prices = verified_stock_prices(symbol)
    # Reused bounded USD verification without requiring dividend/news requests for chart-only browsing.
    # Required an elapsed calendar year as well as sufficient observations before annualizing.
    enough_history = (
        len(prices) >= MIN_STATS_POINTS and (prices.index[-1] - prices.index[0]).days >= 365
    )
    if enough_history:
        stats = get_ticker_stats(symbol, prices=prices)
    else:  # a recent listing: show the price, but don't annualize a few weeks
        stats = {"cagr": None, "expected_annual_return": None, "annual_volatility": None}

    latest_price = round(float(prices.iloc[-1]), 2)
    div_info = get_dividend_info(symbol, latest_price)

    recent = prices.tail(HISTORY_POINTS)
    return {
        "symbol": symbol,
        "name": POPULAR_STOCKS.get(symbol) or lookup_name(symbol),
        "currency": prices.attrs["currency"],
        "stats_start_date": stats.get("start_date"),
        "stats_end_date": stats.get("end_date"),
        "latest_price": latest_price,
        "latest_date": prices.index[-1].date().isoformat(),
        **div_info,
        **{key: stats[key] for key in ("cagr", "expected_annual_return", "annual_volatility")},
        "history": [
            {"date": day.date().isoformat(), "close": round(float(close), 2)}
            for day, close in recent.items()
        ],
    }
