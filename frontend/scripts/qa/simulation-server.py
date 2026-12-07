"""Isolated real calculation service; never connected to user accounts or live market providers."""

import socket
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "python-backend"))
import numpy as np
import pandas as pd
import uvicorn
from fastapi import FastAPI
from app import market_model
from app.routers.simulate import router

dates = pd.date_range("1990-01-31", periods=400, freq="ME")
prices = pd.Series(100 * np.cumprod(1 + 0.005 + 0.035 * np.sin(np.arange(400) / 3)), index=dates)
for asset in market_model.BENCHMARKS:
    calibrated = market_model.calibrate_prices(prices, asset)
    calibrated.metadata["source"] = "Synthetic monthly observations for isolated audit"
    market_model._models[asset] = calibrated
market_model.warm_market = lambda *_args, **_kwargs: None
app = FastAPI()
app.include_router(router)


@app.get("/health")
def health():
    return {"ready": True}


sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
sock.bind(("127.0.0.1", 0))
print(f"AUDIT_PORT={sock.getsockname()[1]}", flush=True)
uvicorn.Server(uvicorn.Config(app, log_level="error", lifespan="off")).run(sockets=[sock])
