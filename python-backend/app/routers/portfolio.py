from fastapi import APIRouter, HTTPException

from app.diversification import InvalidHoldings, check_portfolio

router = APIRouter()


@router.get("/api/portfolio/diversification")
def diversification(holdings: str = ""):
    try:
        return check_portfolio(holdings)
    except InvalidHoldings as error:
        raise HTTPException(status_code=400, detail=str(error))
    except Exception:
        raise HTTPException(status_code=503, detail="Market data is temporarily unavailable")
