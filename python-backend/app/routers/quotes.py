from fastapi import APIRouter, HTTPException

from app.quotes import (
    InvalidSymbol,
    QuoteUnavailable,
    UnknownSymbol,
    all_crypto,
    all_currencies,
    crypto_quote,
    currency_quote,
)

router = APIRouter()


def _call(function, *args):
    try:
        return function(*args)
    except InvalidSymbol as e:
        raise HTTPException(status_code=400, detail=str(e))
    except UnknownSymbol as e:
        raise HTTPException(status_code=404, detail=str(e))
    except QuoteUnavailable as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception:
        raise HTTPException(status_code=503, detail="Market data is temporarily unavailable")


@router.get("/api/crypto")
def crypto_list():
    return _call(all_crypto)


@router.get("/api/crypto/{symbol}")
def crypto(symbol: str):
    return _call(crypto_quote, symbol)


@router.get("/api/crypto/{symbol}/chart")
def crypto_history(symbol: str, period: str = "1mo"):
    from app.benchmark_chart import crypto_chart

    # Preserved validated chart errors instead of replacing unsupported ranges with a generic outage.
    try:
        return crypto_chart(symbol, period)
    except HTTPException:
        raise
    except InvalidSymbol as error:
        raise HTTPException(status_code=400, detail=str(error))
    except UnknownSymbol as error:
        raise HTTPException(status_code=404, detail=str(error))
    except QuoteUnavailable as error:
        raise HTTPException(status_code=503, detail=str(error))
    except Exception:
        raise HTTPException(status_code=503, detail="Market data is temporarily unavailable")


@router.get("/api/currencies")
def currency_list():
    return _call(all_currencies)


@router.get("/api/currencies/{code}")
def currency(code: str):
    return _call(currency_quote, code)
