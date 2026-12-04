"""
Pydantic schemas and data contracts for the 18-module NASDAQ (US100) Engine.
Defines every internal data structure, level representation, order parameters,
validation states, and output payloads.
"""

from typing import List, Optional, Dict, Any, Literal
from pydantic import BaseModel, Field
from datetime import datetime, timezone

# --- 1. Market Data & Candle Schemas ---

class Candle(BaseModel):
    timestamp: int                  # Unix epoch milliseconds or seconds
    open: float
    high: float
    low: float
    close: float
    volume: float = 0.0
    datetime_utc: Optional[str] = None

class TimeframeSeries(BaseModel):
    timeframe: str                  # 1W, 1D, 4H, 1H, 15M, 5M, 1M
    candles: List[Candle] = Field(default_factory=list)
    volume_type: Literal["EXCHANGE_FUTURES_VOLUME", "CFD_TICK_VOLUME", "UNAVAILABLE"] = "EXCHANGE_FUTURES_VOLUME"
    is_closed: bool = True
    last_updated_utc: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class LiveQuote(BaseModel):
    symbol: str
    bid: float
    ask: float
    mid: float
    spread: float
    timestamp_utc: str
    is_stale: bool = False
    source: str = "TRADINGVIEW"

class MarketDataValidationResult(BaseModel):
    passed: bool
    data_quality: Literal["PRIME", "DEGRADED", "OFFLINE"]
    checks_performed: Dict[str, bool] = Field(default_factory=dict)
    rejection_reasons: List[str] = Field(default_factory=list)
    latency_ms: float = 0.0
    spread_points: float = 0.0
    spread_acceptable: bool = True

# --- 2. Technical Indicators & Volume Profile Schemas ---

class IndicatorSet(BaseModel):
    ema20: float = 0.0
    ema50: float = 0.0
    ema200: float = 0.0
    vwap: float = 0.0
    rsi14: float = 50.0
    rsi_divergence: Literal["BULLISH_DIVERGENCE", "BEARISH_DIVERGENCE", "NONE"] = "NONE"
    macd_line: float = 0.0
    macd_signal: float = 0.0
    macd_hist: float = 0.0
    macd_divergence: Literal["BULLISH_DIVERGENCE", "BEARISH_DIVERGENCE", "NONE"] = "NONE"
    atr14: float = 0.0
    adx14: float = 20.0
    bb_upper: float = 0.0
    bb_middle: float = 0.0
    bb_lower: float = 0.0
    bb_width: float = 0.0
    rvol: float = 1.0

class VolumeProfileNode(BaseModel):
    price_level: float
    volume: float
    is_poc: bool = False
    is_vah: bool = False
    is_val: bool = False
    node_type: Literal["HVN", "LVN", "NORMAL"] = "NORMAL"

class VolumeProfileState(BaseModel):
    poc: float = 0.0
    vah: float = 0.0
    val: float = 0.0
    value_area_relation: Literal["ABOVE_VALUE", "INSIDE_VALUE", "BELOW_VALUE"] = "INSIDE_VALUE"
    profile_width: float = 0.0
    hvn_levels: List[float] = Field(default_factory=list)
    lvn_levels: List[float] = Field(default_factory=list)

class MarketProfileState(BaseModel):
    tpo_poc: float = 0.0
    tpo_vah: float = 0.0
    tpo_val: float = 0.0
    initial_balance_high: float = 0.0
    initial_balance_low: float = 0.0
    single_print_tails: List[Dict[str, float]] = Field(default_factory=list)
    profile_day_type: Literal["NORMAL_DAY", "TREND_DAY", "DOUBLE_DISTRIBUTION", "NEUTRAL_DAY", "EXPANSION_DAY"] = "NORMAL_DAY"

# --- 3. Market Structure & Liquidity Schemas ---

class FractalSwing(BaseModel):
    index: int
    swing_type: Literal["HIGH", "LOW"]
    price: float
    timestamp: int
    structural_label: Literal["HH", "HL", "LH", "LL", "UNCLEAR"] = "UNCLEAR"

class StructuralBreak(BaseModel):
    break_type: Literal["BOS", "CHOCH", "MSS"]
    direction: Literal["BULLISH", "BEARISH"]
    broken_level: float
    breakout_candle_index: int
    is_body_close: bool
    displacement_ratio: float
    rvol: float
    liquidity_swept_first: bool = False

class MTFConflictState(BaseModel):
    classification: Literal[
        "ALIGNED",
        "COUNTERTREND_PULLBACK",
        "LOWER_TIMEFRAME_REVERSAL",
        "MAJOR_TREND_REVERSAL",
        "MIXED",
        "INSUFFICIENT_DATA"
    ]
    dominant_bias: Literal["BULLISH", "BEARISH", "NEUTRAL"]
    timeframe_biases: Dict[str, str] = Field(default_factory=dict)
    permitted_directions: List[Literal["BUY", "SELL"]] = Field(default_factory=list)
    recommended_strategies: List[str] = Field(default_factory=list)
    confidence_modifier: float = 0.0
    reasoning: str = ""

class LiquidityPool(BaseModel):
    id: str
    name: str                       # PDH, PDL, PWH, PWL, PMH, PML, ASH, ASL, LNH, LNL, EQH, EQL
    pool_type: Literal["BSL", "SSL", "EQH", "EQL", "SESSION", "PERIODIC"]
    price: float
    upper_bound: float
    lower_bound: float
    touch_count: int = 1
    resting_volume_estimate: float = 0.0
    swept: bool = False
    swept_at_timestamp: Optional[int] = None
    reclaimed: bool = False
    interaction_type: Literal["UNTOUCHED", "SWEEP_RECLAIM", "BREAKOUT_ACCEPTANCE", "FAILED_SWEEP"] = "UNTOUCHED"

# --- 4. Smart Money Concepts (SMC) & Order Flow Schemas ---

class FairValueGap(BaseModel):
    id: str
    timeframe: str
    direction: Literal["BULLISH", "BEARISH"]
    top: float
    bottom: float
    midpoint: float                 # 50% Consequent Encroachment (CE)
    size_points: float
    candle_index: int
    created_at_utc: str
    mitigated: bool = False
    mitigation_pct: float = 0.0
    displacement_score: float = 0.0
    htf_alignment: bool = True
    overlaps_order_block: bool = False
    in_discount_or_premium: bool = True
    freshness_score: float = 100.0
    composite_quality_score: float = 0.0  # 0 to 100

class OrderBlock(BaseModel):
    id: str
    timeframe: str
    polarity: Literal["BULLISH", "BEARISH"]
    ob_type: Literal["ORDER_BLOCK", "BREAKER_BLOCK", "MITIGATION_BLOCK", "REJECTION_BLOCK"]
    high: float
    low: float
    proximal_boundary: float
    distal_boundary: float
    midpoint: float
    caused_bos: bool = True
    created_fvg: bool = True
    prior_sweep_confirmed: bool = True
    quality_score: float = 0.0
    mitigated: bool = False
    grade: Literal["GRADE_A_PLUS", "GRADE_A", "GRADE_B", "INVALID"] = "GRADE_B"

class OrderFlowState(BaseModel):
    cumulative_delta_15m: float = 0.0
    cumulative_delta_1h: float = 0.0
    delta_divergence: Literal["BULLISH_ABSORPTION", "BEARISH_ABSORPTION", "CONCORDANT", "NONE"] = "NONE"
    absorption_detected: bool = False
    absorption_level: Optional[float] = None
    absorption_side: Literal["BID", "ASK", "NONE"] = "NONE"
    failed_auction_detected: bool = False
    failed_auction_level: Optional[float] = None
    volume_imbalance_ratio: float = 1.0

# --- 5. Macro, Sector, News & Session Schemas ---

class TreasuryYieldsState(BaseModel):
    us02y: float = 0.0
    us10y: float = 0.0
    us30y: float = 0.0
    us10y_change_1h: float = 0.0
    us10y_change_24h: float = 0.0
    curve_2s10s_bps: float = 0.0
    curve_2s30s_bps: float = 0.0
    real_yield_proxy: float = 0.0
    yield_momentum: Literal["SURGING", "RISING", "FALLING", "COLLAPSING", "NEUTRAL"] = "NEUTRAL"
    tech_duration_pressure: Literal["HEAVY_HEADWIND", "MILD_HEADWIND", "NEUTRAL", "STRONG_TAILWIND"] = "NEUTRAL"

class MacroContextState(BaseModel):
    vix: float = 0.0
    vix_change_pct: float = 0.0
    vix_spike_alert: bool = False
    dxy: float = 0.0
    dxy_change_1h: float = 0.0
    fedwatch_expectation: Literal["DOVISH_PIVOT", "ON_HOLD", "HAWKISH_REPRICING", "NEUTRAL"] = "NEUTRAL"
    credit_spread_state: Literal["RISK_ON_COMPRESSION", "NORMAL", "STRESS_WIDENING"] = "NORMAL"
    spx_change_pct: float = 0.0
    rut_change_pct: float = 0.0
    sox_change_pct: float = 0.0
    mega_cap_weighted_impulse: float = 0.0  # -100 to +100
    rolling_correlation_us10y_us100_20: float = 0.0
    rolling_correlation_vix_us100_20: float = 0.0
    risk_sentiment: Literal["RISK_ON", "RISK_OFF", "NEUTRAL"] = "NEUTRAL"

class MarketBreadthState(BaseModel):
    constituents_analyzed: int = 0
    advancing_count: int = 0
    declining_count: int = 0
    unchanged_count: int = 0
    advance_decline_ratio: float = 1.0
    up_volume_pct: float = 50.0
    pct_above_vwap: float = 50.0
    pct_above_ema20: float = 50.0
    pct_above_sma50: float = 50.0
    pct_above_sma200: float = 50.0
    qqq_change_pct: float = 0.0
    qqqe_change_pct: float = 0.0
    equal_vs_cap_spread_pct: float = 0.0
    soxx_change_pct: float = 0.0
    vxn: float = 0.0
    vxn_change_pct: float = 0.0
    mega_cap_participation: Literal["BULLISH", "BEARISH", "MIXED"] = "MIXED"
    mega_cap_divergence: bool = False
    semiconductor_strength: Literal["BULLISH", "BEARISH", "NEUTRAL"] = "NEUTRAL"
    volume_participation: Literal["STRONG_BUYING", "STRONG_SELLING", "WEAK", "NEUTRAL"] = "NEUTRAL"
    breadth_assessment: Literal["STRONG_BULLISH", "BULLISH", "MIXED", "WEAK", "BEARISH", "STRONG_BEARISH"] = "MIXED"
    breadth_score: float = 50.0
    summary: str = ""

class NewsEvent(BaseModel):
    title: str
    impact: Literal["EXTREME", "HIGH", "MEDIUM", "LOW"]
    timestamp_utc: str
    minutes_to_event: int
    forecast: Optional[str] = None
    previous: Optional[str] = None
    actual: Optional[str] = None
    surprise_direction: Literal["HOT_HAWKISH", "COLD_DOVISH", "IN_LINE", "PENDING"] = "PENDING"
    is_blackout_active: bool = False

class NewsAlert(BaseModel):
    severity: Literal[
        "WARNING_60M", "IMMINENT_30M", "BLACKOUT_ACTIVE",
        "POST_RELEASE_VOLATILITY", "CALENDAR_OFFLINE",
        "MAG8_EARNINGS_ALERT", "NEWS_SHOCK_RISK"
    ]
    event_title: str
    minutes_to_event: int
    nasdaq_bias_impact: Literal["BULLISH_NASDAQ", "BEARISH_NASDAQ", "VOLATILITY_RISK", "NEUTRAL"] = "VOLATILITY_RISK"
    message: str

class NewsHeadlineItem(BaseModel):
    headline: str
    source: str
    published_at_utc: str
    url: Optional[str] = None
    related_symbols: List[str] = Field(default_factory=list)
    sentiment: Literal["BULLISH", "BEARISH", "NEUTRAL"] = "NEUTRAL"
    impact_score: float = 0.0
    category: Literal["FED_MACRO", "TECH_MAG8", "GEOPOLITICAL_SHOCK", "EARNINGS", "GENERAL"] = "GENERAL"

class EarningsRiskEvent(BaseModel):
    symbol: str
    date: str
    hour: str = ""
    eps_estimate: Optional[float] = None
    is_today: bool = False

class FinnhubNewsIntelligence(BaseModel):
    feed_status: Literal["LIVE", "NO_API_KEY", "OFFLINE"] = "LIVE"
    headlines_analyzed: int = 0
    nasdaq_relevant_count: int = 0
    net_sentiment_score: float = 0.0
    sentiment_bias: Literal["BULLISH_CATALYST", "BEARISH_SHOCK", "MIXED", "NEUTRAL"] = "NEUTRAL"
    geopolitical_or_shock_risk: bool = False
    mag8_earnings_today: bool = False
    upcoming_mag8_earnings: List[EarningsRiskEvent] = Field(default_factory=list)
    top_headlines: List[NewsHeadlineItem] = Field(default_factory=list)
    summary: str = ""

class SessionContext(BaseModel):
    active_session: str             # ASIAN, LONDON, NY_PREMARKET, NY_OPEN_ORB, NY_MORNING, etc.
    is_rth_open: bool               # Regular Trading Hours (09:30-16:00 ET)
    time_et: str
    time_eat: str
    dst_active: bool
    is_holiday_or_early_close: bool = False
    orb_high: Optional[float] = None
    orb_low: Optional[float] = None
    orb_established: bool = False

# --- 6. Market Regime & Transition Schemas ---

class MarketRegime(BaseModel):
    condition: Literal[
        "TRENDING", "RANGING", "ACCUMULATION", "DISTRIBUTION",
        "VOLATILITY_EXPANSION", "VOLATILITY_CONTRACTION",
        "NEWS_DRIVEN", "LOW_LIQUIDITY", "EXHAUSTION", "REVERSAL_CONDITIONS"
    ]
    trend_direction: Literal["BULLISH", "BEARISH", "NEUTRAL"]
    volatility_tier: Literal["LOW", "NORMAL", "HIGH", "EXTREME"]
    atr_percentile: float = 50.0
    preferred_strategy: Literal["TREND_CONTINUATION", "REVERSAL", "ORB_BREAKOUT", "SWING", "WAIT"]
    transition_detected: bool = False
    transition_from: Optional[str] = None
    transition_to: Optional[str] = None
    transition_confidence: float = 0.0

# --- 7. Strategy, Confirmation & Signal Schemas ---

class CandidateSetup(BaseModel):
    strategy_name: str
    direction: Literal["BUY", "SELL", "WAIT"]
    htf_bias: Literal["BULLISH", "BEARISH", "NEUTRAL"]
    target_liquidity: str
    entry_zone_high: float
    entry_zone_low: float
    suggested_entry: float
    suggested_stop_loss: float
    suggested_tp1: float
    suggested_tp2: float
    suggested_tp3: Optional[float] = None
    order_type: Literal["BUY_LIMIT", "SELL_LIMIT", "BUY_STOP", "SELL_STOP", "MARKET_BUY", "MARKET_SELL", "WAIT"]
    primary_poi_id: str
    poi_type: Literal["FVG", "ORDER_BLOCK", "BREAKER", "ORB_RETEST", "LIQUIDITY_RECLAIM"]
    confluence_factors: List[str] = Field(default_factory=list)

class ConfirmationSequenceStep(BaseModel):
    step_number: int
    name: str
    status: Literal["PASS", "FAIL", "PENDING"]
    detail: str

class SignalQualityAudit(BaseModel):
    setup_quality_score: float = 0.0        # 0 to 100
    execution_quality_score: float = 0.0    # 0 to 100
    market_confidence_score: float = 0.0    # 0 to 100
    composite_confidence_score: float = 0.0 # 0 to 100
    signal_grade: Literal["GRADE_A_PLUS", "GRADE_A", "GRADE_B", "GRADE_C", "NO_TRADE"] = "NO_TRADE"
    risk_eligibility_status: Literal["APPROVED", "REJECTED"] = "REJECTED"
    challenger_gate_results: Dict[str, bool] = Field(default_factory=dict)
    rejection_verdicts: List[str] = Field(default_factory=list)

class ExecutionQualityAudit(BaseModel):
    status: Literal["EXECUTABLE", "DEGRADED", "EXPIRED", "REJECTED"]
    executable_entry_price: float
    live_spread_pts: float
    expected_slippage_pts: float
    total_cost_pts: float
    entry_distance_pts: float
    entry_distance_atr: float
    stop_distance_pts: float
    gross_rr_tp1: float
    net_rr_tp1: float
    execution_score: float = 0.0
    rejection_reasons: List[str] = Field(default_factory=list)

class ExecutableSignal(BaseModel):
    id: str
    symbol: str = "US100"
    direction: Literal["BUY", "SELL", "WAIT"]
    order_type: Literal["BUY_LIMIT", "SELL_LIMIT", "BUY_STOP", "SELL_STOP", "MARKET_BUY", "MARKET_SELL", "WAIT"]
    entry_price: float
    stop_loss: float
    take_profit_1: float
    take_profit_2: float
    take_profit_3: Optional[float] = None
    stop_loss_points: float
    tp1_points: float
    risk_reward_tp1: float
    risk_reward_tp2: float
    expected_value_r: float = 0.0
    recommended_lots: float = 0.01
    risk_budget_usd: float = 100.0
    expires_at_utc: str
    invalidation_level: float
    invalidation_condition: str
    strategy: str
    signal_grade: str
    composite_score: float
    confluence_reasons: List[str] = Field(default_factory=list)
    created_at_utc: str
    published_at_utc: str = ""
    published_at_et: str = ""
    published_at_eat: str = ""
    lifecycle_status: Literal["ACTIVE", "FILLED", "CANCELLED", "EXPIRED"] = "ACTIVE"
    lifecycle_reason: Optional[str] = None
    quality_audit: Optional[SignalQualityAudit] = None
    execution_quality: Optional[ExecutionQualityAudit] = None

class PostNewsStabilityCheck(BaseModel):
    name: str
    passed: bool
    detail: str

class PostNewsRecoveryState(BaseModel):
    stage: Literal[
        "NORMAL",
        "STAGE_1_NEWS_BLACKOUT",
        "STAGE_2_POST_NEWS_RECOVERY",
        "STAGE_3_MARKET_REASSESSMENT",
        "STAGE_4_CONFIRMED_SIGNAL",
    ] = "NORMAL"
    event_title: Optional[str] = None
    minutes_since_release: Optional[float] = None
    pre_news_price: Optional[float] = None
    news_high: Optional[float] = None
    news_low: Optional[float] = None
    news_range_pts: Optional[float] = None
    volatility_ratio: Optional[float] = None
    setup_type: Literal[
        "NONE",
        "POST_NEWS_BREAKOUT_CONTINUATION",
        "POST_NEWS_REVERSAL",
        "POST_NEWS_CONSOLIDATION_BREAKOUT",
    ] = "NONE"
    allowed_directions: List[str] = Field(default_factory=list)
    trading_permitted: bool = True
    anti_chase_distance_atr: float = 0.0
    summary: str = ""
    stability_checks: List[PostNewsStabilityCheck] = Field(default_factory=list)

# --- 8. Comprehensive Overview Response Schema ---

class NasdaqEngineOverviewResponse(BaseModel):
    timestamp_utc: str
    symbol: str = "US100"
    current_price: float
    bid: float
    ask: float
    spread: float
    data_quality: Literal["PRIME", "DEGRADED", "OFFLINE"]
    session: SessionContext
    regime: MarketRegime
    macro: MacroContextState
    yields: TreasuryYieldsState
    order_flow: OrderFlowState
    volume_profile: Optional[VolumeProfileState] = None
    mtf_conflict: Optional[MTFConflictState] = None
    market_breadth: Optional[MarketBreadthState] = None
    active_signal: Optional[ExecutableSignal] = None
    candidate_setups: List[CandidateSetup] = Field(default_factory=list)
    nearest_liquidity_pools: List[LiquidityPool] = Field(default_factory=list)
    active_fvgs: List[FairValueGap] = Field(default_factory=list)
    active_order_blocks: List[OrderBlock] = Field(default_factory=list)
    confirmation_checklist: List[ConfirmationSequenceStep] = Field(default_factory=list)
    calendar_events: List[NewsEvent] = Field(default_factory=list)
    news_alerts: List[NewsAlert] = Field(default_factory=list)
    news_intelligence: Optional[FinnhubNewsIntelligence] = None
    post_news_recovery: Optional[PostNewsRecoveryState] = None
    calendar_feed_status: Literal["LIVE", "OFFLINE"] = "LIVE"
    is_news_blackout: bool = False
