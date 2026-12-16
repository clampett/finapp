import os
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from app.security import RequestSecurityMiddleware
from fastapi.middleware.cors import CORSMiddleware
from app.routers import coach_market, news, portfolio, quotes, simulate, stocks
from contextlib import asynccontextmanager
from app.market_model import warm_market
from app.news_service import news as news_service


@asynccontextmanager
async def lifespan(app):
    # Warmed free history and news in the background instead of making the first
    # user action wait for remote providers; cached headlines and forecasts ready at boot.
    warm_market()
    news_service.get()
    yield


app = FastAPI(lifespan=lifespan, docs_url=None if os.getenv("FINAPP_ENV") == "production" else "/docs", redoc_url=None if os.getenv("FINAPP_ENV") == "production" else "/redoc")
app.add_middleware(RequestSecurityMiddleware)

@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, error: RequestValidationError):
    # Omitted submitted financial values from validation responses.
    return JSONResponse(status_code=422, content={"detail": [{"loc": item["loc"], "msg": item["msg"], "type": item["type"]} for item in error.errors()]})

# Restricted browser-origin access to the local frontend. Normal dashboard calls
# were forwarded through Express and Spring Boot before reaching this service.
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("FINAPP_ALLOWED_ORIGINS", "http://localhost:8080").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register the simulate router
app.include_router(simulate.router)
app.include_router(stocks.router)
app.include_router(quotes.router)
app.include_router(coach_market.router)
app.include_router(news.router)
app.include_router(portfolio.router)
