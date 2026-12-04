"""
NASDAQ (US100) Engine Configuration.
Defines instrument parameters, data warm-ups, lookback windows, session specifications,
thresholds, and strict safety limits for institutional analysis.
"""

from typing import Dict, List, Any

# Primary & Secondary Symbol Mappings across data providers and execution venues
SYMBOL_MAP = {
    "CASH_INDEX": "^NDX",            # Yahoo Finance cash index
    "FUTURES": "NQ=F",               # Yahoo Finance E-mini futures
    "TV_FUTURES": "CME_MINI:NQ1!",    # TradingView continuous contract
    "TV_CASH": "NASDAQ:NDX",         # TradingView cash index
    "TV_CFD": "OANDA:NAS100USD",     # TradingView high-liquidity CFD quote
    "BROKER_CFD": "US100",           # Standard CFD broker ticker (Deriv / MT5)
    "BROKER_CFD_ALT": "USTEC",       # Alternate broker symbol
}

# Contract Specifications (Broker-dependent, default for US100 CFD)
CONTRACT_SPEC = {
    "symbol": "US100",
    "contract_size": 1.0,            # 1 index point = $1 per 1.0 lot
    "tick_size": 0.25,               # Quarter-point tick
    "tick_value": 0.25,              # Value per tick per 1.0 lot in USD
    "min_lot": 0.01,
    "max_lot": 50.0,
    "lot_step": 0.01,
}

# Multi-Timeframe Rolling Lookback and Warm-Up Windows
# Lookbacks expanded to ensure mathematical validity of 200 EMA, Market Profile, and Volume Profile
TIMEFRAME_LOOKBACKS: Dict[str, Dict[str, int]] = {
    "1W": {"active": 104, "warmup": 200, "total": 304, "interval_sec": 604800},
    "1D": {"active": 180, "warmup": 250, "total": 430, "interval_sec": 86400},
    "4H": {"active": 240, "warmup": 250, "total": 490, "interval_sec": 14400},
    "1H": {"active": 300, "warmup": 250, "total": 550, "interval_sec": 3600},
    "15M": {"active": 300, "warmup": 200, "total": 500, "interval_sec": 900},
    "5M": {"active": 240, "warmup": 200, "total": 440, "interval_sec": 300},
    "1M": {"active": 200, "warmup": 150, "total": 350, "interval_sec": 60},
}

# Mega-Cap Constituents tracked for Sector & Breadth Intelligence (~48.5% index weighting)
MEGA_CAP_CONSTITUENTS = {
    "NVDA": {"weight": 0.090, "sector": "Semiconductors"},
    "MSFT": {"weight": 0.085, "sector": "Software"},
    "AAPL": {"weight": 0.085, "sector": "Consumer Electronics"},
    "AMZN": {"weight": 0.055, "sector": "E-Commerce / Cloud"},
    "META": {"weight": 0.048, "sector": "Social Media / AI"},
    "AVGO": {"weight": 0.045, "sector": "Semiconductors"},
    "GOOGL": {"weight": 0.045, "sector": "Internet / Search"},
    "TSLA": {"weight": 0.032, "sector": "Automotive / Clean Energy"},
}

# Related Indices and Macro Tickers
MACRO_TICKERS = {
    "SOX": "^SOX",                   # PHLX Semiconductor Sector Index
    "SPX": "^GSPC",                  # S&P 500 Index
    "RUT": "^RUT",                   # Russell 2000 Index
    "VIX": "^VIX",                   # CBOE Volatility Index
    "DXY": "DX-Y.NYB",               # US Dollar Index
    "US02Y": "^IRX",                 # 2-Year Treasury proxy / yield
    "US10Y": "^TNX",                 # 10-Year Treasury Yield (TNX is yield * 10)
    "US30Y": "^TYX",                 # 30-Year Treasury Yield
}

# Trading Sessions in Eastern Time (America/New_York)
# Mapped dynamically with DST to local Kenyan time (Africa/Nairobi)
SESSIONS_ET = {
    "ASIAN": {"start": "18:00", "end": "03:00", "description": "Overnight range and liquidity pool creation"},
    "LONDON": {"start": "03:00", "end": "08:00", "description": "European liquidity expansion & pre-market drive"},
    "NY_PREMARKET": {"start": "08:00", "end": "09:30", "description": "Macro releases (08:30 ET) & pre-open sweeps"},
    "NY_OPEN_ORB": {"start": "09:30", "end": "10:30", "description": "Cash open high-volume window & ORB formation"},
    "NY_MORNING": {"start": "10:30", "end": "12:00", "description": "Primary institutional trend expansion"},
    "NY_MIDDAY": {"start": "12:00", "end": "14:30", "description": "Consolidation / lower participation window"},
    "NY_POWER_HOUR": {"start": "14:30", "end": "16:00", "description": "Institutional rebalancing & close liquidity"},
}

# Opening Range Breakout Window Settings (ET)
ORB_CONFIG = {
    "range_start": "09:30",
    "range_end_15m": "09:45",
    "range_end_30m": "10:00",
    "trading_cutoff": "11:30",
    "min_range_atr_ratio": 0.40,
    "max_range_atr_ratio": 2.20,
}

# News Intelligence & Blackout Config (Minutes before / after)
NEWS_CONFIG = {
    "pre_event_blackout_minutes": 25,
    "post_event_blackout_minutes": 15,
    "high_impact_keywords": [
        "CPI", "CORE CPI", "PCE", "CORE PCE", "NON-FARM", "NFP",
        "UNEMPLOYMENT RATE", "FOMC", "FED INTEREST RATE", "FED CHAIR POWELL",
        "GDP", "PPI", "RETAIL SALES", "ISM MANUFACTURING", "ISM SERVICES"
    ],
}

# 11-Point Data Reliability & Latency Thresholds
DATA_VALIDATION_RULES = {
    "max_price_staleness_seconds": 60,
    "max_spread_normal_session": 2.50,       # Max points spread for NY session
    "max_spread_overnight_session": 5.00,    # Max points spread for Asian session
    "max_spread_sl_pct": 0.15,               # Spread cannot exceed 15% of SL distance
    "bad_tick_atr_multiplier": 4.5,          # Discard outlier spikes > 4.5x 1M ATR
    "min_warmup_candles_ema200": 200,
}

# Confidence Score Weights (100-Point Rubric)
CONFIDENCE_WEIGHTS = {
    "htf_alignment": 15,
    "market_structure": 15,
    "liquidity_analysis": 15,
    "fvg_ob_quality": 15,
    "entry_confirmation": 15,
    "macro_and_fundamentals": 10,
    "volume_and_momentum": 5,
    "session_and_volatility": 5,
    "news_conditions": 5,
}

# Execution & Risk Limits
RISK_RULES = {
    "default_risk_pct": 1.0,                 # 1% equity risk per trade
    "max_risk_pct": 2.0,                     # Hard ceiling
    "max_open_trades_us100": 2,              # Max concurrent US100 positions
    "max_combined_correlated_risk_r": 2.0,   # Max 2.0R across correlated assets
    "max_daily_drawdown_pct": 3.0,           # Daily loss circuit breaker (-3.0R)
    "max_weekly_drawdown_pct": 6.0,          # Weekly loss circuit breaker (-6.0R)
    "consecutive_loss_risk_halving": 2,      # Halve risk after 2 consecutive losses
    "consecutive_loss_lockout": 3,           # Cooldown after 3 consecutive losses
    "min_rr_scalp": 1.5,
    "min_rr_day_trading": 2.0,
    "min_rr_swing": 2.2,
    "auto_execution_enabled": False,         # Safety lock: must remain False until verified
}
