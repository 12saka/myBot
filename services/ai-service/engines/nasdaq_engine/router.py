"""
FastAPI Router for the independent NASDAQ (US100) Engine.
Mounted under /engines/nasdaq/* in main.py.
Enforces X-AI-API-Key authentication and serves thread-safe cached snapshots
to prevent blocking workers or triggering upstream rate limits.
"""

import math
import os
import time
import threading
import traceback
from typing import Any, Dict, Tuple
from fastapi import APIRouter, HTTPException, Query, Header, Depends
from .schemas import NasdaqEngineOverviewResponse
from .main import NasdaqEngineOrchestrator
from .backtesting.accuracy_audit_engine import NasdaqAccuracyAuditEngine
from .data.market_data import MarketDataEngine

router = APIRouter(
    prefix="/engines/nasdaq",
    tags=["NASDAQ (US100) Quantitative Engine"]
)

orchestrator = NasdaqEngineOrchestrator()
audit_engine = NasdaqAccuracyAuditEngine()
replay_data_engine = MarketDataEngine()

SNAPSHOT_TTL_SECONDS = 20.0
AUDIT_TTL_SECONDS = 900.0
_snapshot_lock = threading.Lock()
_snapshot_cache: Dict[Tuple[float, float], Tuple[float, NasdaqEngineOverviewResponse]] = {}
_audit_lock = threading.Lock()
_audit_cache: Tuple[float, dict] | None = None


def verify_ai_api_key(x_ai_api_key: str = Header(default="", alias="X-AI-API-Key")) -> str:
    expected = os.getenv("AI_SERVICE_API_KEY", "internal-secret-key")
    if not x_ai_api_key or x_ai_api_key != expected:
        raise HTTPException(status_code=401, detail="Unauthorized: invalid or missing X-AI-API-Key")
    return x_ai_api_key


@router.get("/health")
def nasdaq_engine_health():
    return {
        "status": "healthy",
        "engine": "NASDAQ-100 (US100) Institutional Engine",
        "version": "2.0.0",
        "architecture_modules": 18,
        "snapshot_ttl_seconds": SNAPSHOT_TTL_SECONDS
    }


def _sanitize_non_finite(obj: Any) -> Any:
    """Recursively replaces NaN/Inf floats with 0.0 so FastAPI JSON encoding never raises ValueError."""
    if isinstance(obj, float):
        return 0.0 if (math.isnan(obj) or math.isinf(obj)) else obj
    if isinstance(obj, dict):
        return {k: _sanitize_non_finite(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_sanitize_non_finite(v) for v in obj]
    return obj


@router.get("/overview", response_model=NasdaqEngineOverviewResponse)
def get_nasdaq_overview(
    account_equity: float = Query(default=10000.0, gt=0.0, description="Account equity in USD for contract-aware lot sizing"),
    risk_pct: float = Query(default=1.0, gt=0.0, le=5.0, description="Risk percentage per trade"),
    force_refresh: bool = Query(default=False, description="Bypass snapshot cache and execute live pipeline immediately"),
    _api_key: str = Depends(verify_ai_api_key)
):
    """
    Returns full institutional NASDAQ-100 telemetry, multi-timeframe structure,
    liquidity pools, SMC zones, macro gauges, news alerts, 13-step confirmation audit,
    and active signal (with UTC/ET/EAT publication timestamps).
    Uses a 20-second thread-safe snapshot cache to avoid redundant live polling.
    """
    cache_key = (round(account_equity, 2), round(risk_pct, 2))
    now_ts = time.monotonic()

    if not force_refresh:
        cached = _snapshot_cache.get(cache_key)
        if cached and (now_ts - cached[0]) <= SNAPSHOT_TTL_SECONDS:
            return cached[1]

    with _snapshot_lock:
        # Double-check inside lock so concurrent callers share the fresh snapshot
        if not force_refresh:
            cached = _snapshot_cache.get(cache_key)
            if cached and (time.monotonic() - cached[0]) <= SNAPSHOT_TTL_SECONDS:
                return cached[1]
        try:
            snapshot = orchestrator.run_pipeline(account_equity=account_equity, risk_pct=risk_pct)
            clean_payload = _sanitize_non_finite(snapshot.model_dump())
            validated = NasdaqEngineOverviewResponse.model_validate(clean_payload)
            _snapshot_cache[cache_key] = (time.monotonic(), validated)
            return validated
        except Exception as e:
            traceback.print_exc()
            raise HTTPException(status_code=500, detail=f"NASDAQ Engine pipeline error: {type(e).__name__}: {str(e)}")


@router.get("/accuracy-audit")
def get_nasdaq_accuracy_audit(
    force_refresh: bool = Query(default=False, description="Force fresh multi-regime walk-forward audit"),
    _api_key: str = Depends(verify_ai_api_key)
):
    """
    Runs the full 10-area institutional signal accuracy & calibration audit on real
    60-day NQ=F data (instrument basis, candle integrity, multi-scenario cost stress test,
    setup & regime breakdowns, walk-forward OOS folds, and Brier confidence calibration).
    """
    global _audit_cache
    now_ts = time.monotonic()
    if not force_refresh and _audit_cache and (now_ts - _audit_cache[0]) <= AUDIT_TTL_SECONDS:
        return _audit_cache[1]

    with _audit_lock:
        if not force_refresh and _audit_cache and (time.monotonic() - _audit_cache[0]) <= AUDIT_TTL_SECONDS:
            return _audit_cache[1]
        try:
            report = audit_engine.run_full_audit()
            _audit_cache = (time.monotonic(), report)
            return report
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"NASDAQ accuracy audit error: {str(e)}")


@router.get("/replay-bars")
def get_nasdaq_replay_bars(
    resolution: str = Query(default="5m", description="Bar resolution: 1m, 5m, or 15m"),
    _api_key: str = Depends(verify_ai_api_key)
):
    """
    Returns completed real NQ=F OHLC bars for deterministic signal lifecycle replay
    (real entry fills, TP1/TP2, SL, MAE/MFE, and realized R).
    """
    if resolution not in ("1m", "5m", "15m"):
        raise HTTPException(status_code=400, detail="resolution must be 1m, 5m, or 15m")
    period = "1d" if resolution == "1m" else ("5d" if resolution == "5m" else "15d")
    bar_ms = 60_000 if resolution == "1m" else (300_000 if resolution == "5m" else 900_000)
    try:
        candles = replay_data_engine.fetch_yahoo_candles("NQ=F", resolution, period)
        now_ms = int(time.time() * 1000)
        completed = []
        for c in candles:
            t_ms = int(c.timestamp) if c.timestamp > 1e11 else int(c.timestamp * 1000)
            if (t_ms + bar_ms) <= now_ms and c.high >= c.low and c.low > 1000:
                completed.append({
                    "time": t_ms,
                    "open": float(c.open),
                    "high": float(c.high),
                    "low": float(c.low),
                    "close": float(c.close),
                })
        return {
            "symbol": "NQ=F",
            "resolution": resolution,
            "barMs": bar_ms,
            "spread": 0.75,
            "bars": completed,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"NASDAQ replay bars error: {str(e)}")
