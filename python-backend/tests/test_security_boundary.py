import asyncio
import json
import pytest
from app.security import MAX_BODY_BYTES, RequestSecurityMiddleware
from app import price_cache
import pandas as pd

async def invoke(middleware, chunks=None, headers=None, path="/api/simulate"):
    chunks = list(chunks or [b"{}"])
    async def receive():
        return {"type":"http.request", "body":chunks.pop(0), "more_body":bool(chunks)}
    result=[]
    async def send(message): result.append(message)
    await middleware({"type":"http","path":path,"method":"POST","headers":headers or []}, receive, send)
    return result

async def app(scope, receive, send):
    await receive()
    await send({"type":"http.response.start","status":200,"headers":[]})
    await send({"type":"http.response.body","body":b"ok"})

@pytest.mark.parametrize("chunks,headers", [([b"x"*(MAX_BODY_BYTES+1)],[]),([b"x"*MAX_BODY_BYTES,b"x"],[]),([b"{}"],[(b"content-length",str(MAX_BODY_BYTES+1).encode())])])
def test_rejected_oversized_fixed_and_chunked_requests_before_app(chunks,headers):
    result=asyncio.run(invoke(RequestSecurityMiddleware(app),chunks,headers))
    assert result[0]["status"]==413

def test_internal_token_required_and_no_financial_body_logged(monkeypatch):
    monkeypatch.setenv("FINAPP_INTERNAL_API_TOKEN","private-service-key"*2)
    middleware=RequestSecurityMiddleware(app)
    assert asyncio.run(invoke(middleware))[0]["status"]==403
    assert asyncio.run(invoke(middleware,headers=[(b"x-finapp-internal",("private-service-key"*2).encode())]))[0]["status"]==200

def test_production_refused_missing_internal_token(monkeypatch):
    monkeypatch.setenv("FINAPP_ENV","production")
    monkeypatch.delenv("FINAPP_INTERNAL_API_TOKEN",raising=False)
    with pytest.raises(RuntimeError): RequestSecurityMiddleware(app)

def test_compute_saturation_rejected_without_unbounded_queue_and_recovered():
    async def exercise():
        release=asyncio.Event()
        async def slow(scope,receive,send):
            await release.wait()
            await app(scope,receive,send)
        middleware=RequestSecurityMiddleware(slow)
        first=asyncio.create_task(invoke(middleware)); second=asyncio.create_task(invoke(middleware))
        await asyncio.sleep(0)
        assert (await invoke(middleware))[0]["status"]==503
        release.set(); await first; await second
        assert middleware.active==0
        assert (await invoke(middleware))[0]["status"]==200
    asyncio.run(exercise())

@pytest.mark.parametrize("payload", ["AAPL' OR '1'='1", "x'; DROP TABLE prices;--", "' UNION SELECT 1,2,3--", "'; DELETE FROM fetch_log;--"])
def test_sqlite_bound_parameters_preserved_tables_and_exact_ticker(payload,tmp_path,monkeypatch):
    monkeypatch.setenv("PRICE_CACHE_DB",str(tmp_path/"security.db"))
    prices=pd.Series([100.0,101.0],index=pd.to_datetime(["2026-12-11","2026-12-12"]))
    prices.attrs["currency"]="USD"
    monkeypatch.setattr(price_cache,"_download",lambda ticker:prices)
    price_cache._refresh("SAFE")
    price_cache._refresh(payload)
    assert len(price_cache._load(payload))==2
    assert len(price_cache._load("SAFE"))==2
    with price_cache._connect() as connection:
        assert connection.execute("SELECT COUNT(*) FROM prices").fetchone()[0]==4
        assert connection.execute("SELECT COUNT(*) FROM fetch_log").fetchone()[0]==2
