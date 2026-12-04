/**
 * Independent TypeScript definitions and interfaces for the NASDAQ (US100) Engine.
 * Covers all 18 modules, Market Regimes, 13-step confirmation audits,
 * Liquidity constructs (PDH/L, PWH/L, PMH/L, Sessions), SMC POIs, and Macro telemetry.
 */

export type NasdaqMarketCondition =
  | 'TRENDING'
  | 'RANGING'
  | 'ACCUMULATION'
  | 'DISTRIBUTION'
  | 'VOLATILITY_EXPANSION'
  | 'VOLATILITY_CONTRACTION'
  | 'NEWS_DRIVEN'
  | 'LOW_LIQUIDITY'
  | 'EXHAUSTION'
  | 'REVERSAL_CONDITIONS';

export type NasdaqStrategyType =
  | 'TREND_CONTINUATION'
  | 'REVERSAL'
  | 'ORB_BREAKOUT'
  | 'SWING'
  | 'WAIT';

export type LiquidityPoolType =
  | 'BSL'
  | 'SSL'
  | 'EQH'
  | 'EQL'
  | 'SESSION'
  | 'PERIODIC';

export interface NasdaqLiquidityPool {
  id: string;
  name: string;
  pool_type: LiquidityPoolType;
  price: number;
  upper_bound: number;
  lower_bound: number;
  touch_count: number;
  resting_volume_estimate: number;
  swept: boolean;
  reclaimed: boolean;
  interaction_type: 'UNTOUCHED' | 'SWEEP_RECLAIM' | 'BREAKOUT_ACCEPTANCE' | 'FAILED_SWEEP';
}

export interface NasdaqFairValueGap {
  id: string;
  timeframe: string;
  direction: 'BULLISH' | 'BEARISH';
  top: number;
  bottom: number;
  midpoint: number;
  size_points: number;
  candle_index: number;
  created_at_utc: string;
  mitigated: boolean;
  mitigation_pct: number;
  displacement_score: number;
  htf_alignment: boolean;
  overlaps_order_block: boolean;
  in_discount_or_premium: boolean;
  freshness_score: number;
  composite_quality_score: number;
}

export interface NasdaqOrderBlock {
  id: string;
  timeframe: string;
  polarity: 'BULLISH' | 'BEARISH';
  ob_type: 'ORDER_BLOCK' | 'BREAKER_BLOCK' | 'MITIGATION_BLOCK' | 'REJECTION_BLOCK';
  high: number;
  low: number;
  proximal_boundary: number;
  distal_boundary: number;
  midpoint: number;
  caused_bos: boolean;
  created_fvg: boolean;
  prior_sweep_confirmed: boolean;
  quality_score: number;
  mitigated: boolean;
  grade: 'GRADE_A_PLUS' | 'GRADE_A' | 'GRADE_B' | 'INVALID';
}

export interface NasdaqSessionContext {
  active_session: string;
  is_rth_open: boolean;
  time_et: string;
  time_eat: string;
  dst_active: boolean;
  is_holiday_or_early_close: boolean;
  orb_high?: number | null;
  orb_low?: number | null;
  orb_established: boolean;
}

export interface NasdaqMarketRegime {
  condition: NasdaqMarketCondition;
  trend_direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  volatility_tier: 'LOW' | 'NORMAL' | 'HIGH' | 'EXTREME';
  atr_percentile: number;
  preferred_strategy: NasdaqStrategyType;
  transition_detected: boolean;
  transition_from?: string | null;
  transition_to?: string | null;
  transition_confidence: number;
}

export interface NasdaqTreasuryYields {
  us02y: number;
  us10y: number;
  us30y: number;
  us10y_change_1h: number;
  curve_2s10s_bps: number;
  curve_2s30s_bps: number;
  real_yield_proxy: number;
  yield_momentum: 'SURGING' | 'RISING' | 'FALLING' | 'COLLAPSING' | 'NEUTRAL';
  tech_duration_pressure: 'HEAVY_HEADWIND' | 'MILD_HEADWIND' | 'NEUTRAL' | 'STRONG_TAILWIND';
}

export interface NasdaqMacroContext {
  vix: number;
  vix_change_pct: number;
  vix_spike_alert: boolean;
  dxy: number;
  dxy_change_1h: number;
  spx_change_pct: number;
  rut_change_pct: number;
  sox_change_pct: number;
  mega_cap_weighted_impulse: number;
  risk_sentiment: 'RISK_ON' | 'RISK_OFF' | 'NEUTRAL';
  rolling_correlation_us10y_us100_20: number;
  rolling_correlation_vix_us100_20: number;
}

export interface ConfirmationSequenceStep {
  step_number: number;
  name: string;
  status: 'PASS' | 'FAIL' | 'PENDING';
  detail: string;
}

export interface SignalQualityAudit {
  setup_quality_score: number;
  execution_quality_score: number;
  market_confidence_score: number;
  composite_confidence_score: number;
  signal_grade: 'GRADE_A_PLUS' | 'GRADE_A' | 'GRADE_B' | 'GRADE_C' | 'NO_TRADE';
  risk_eligibility_status: 'APPROVED' | 'REJECTED';
  challenger_gate_results: Record<string, boolean>;
  rejection_verdicts: string[];
}

export interface NasdaqExecutionQualityAudit {
  status: 'EXECUTABLE' | 'DEGRADED' | 'EXPIRED' | 'REJECTED';
  executable_entry_price: number;
  live_spread_pts: number;
  expected_slippage_pts: number;
  total_cost_pts: number;
  entry_distance_pts: number;
  entry_distance_atr: number;
  stop_distance_pts: number;
  gross_rr_tp1: number;
  net_rr_tp1: number;
  execution_score: number;
  rejection_reasons: string[];
}

export interface NasdaqExecutableSignal {
  id: string;
  symbol: string;
  direction: 'BUY' | 'SELL' | 'WAIT';
  order_type: 'BUY_LIMIT' | 'SELL_LIMIT' | 'BUY_STOP' | 'SELL_STOP' | 'MARKET_BUY' | 'MARKET_SELL' | 'WAIT';
  entry_price: number;
  stop_loss: number;
  take_profit_1: number;
  take_profit_2: number;
  take_profit_3?: number | null;
  stop_loss_points: number;
  tp1_points: number;
  risk_reward_tp1: number;
  risk_reward_tp2: number;
  expected_value_r: number;
  recommended_lots: number;
  risk_budget_usd: number;
  expires_at_utc: string;
  invalidation_level: number;
  invalidation_condition: string;
  strategy: string;
  signal_grade: string;
  composite_score: number;
  confluence_reasons: string[];
  created_at_utc: string;
  published_at_utc?: string;
  published_at_et?: string;
  published_at_eat?: string;
  lifecycle_status?: 'ACTIVE' | 'FILLED' | 'CANCELLED' | 'EXPIRED';
  lifecycle_reason?: string | null;
  quality_audit?: SignalQualityAudit | null;
  execution_quality?: NasdaqExecutionQualityAudit | null;
}

export interface NasdaqNewsEvent {
  title: string;
  impact: 'EXTREME' | 'HIGH' | 'MEDIUM' | 'LOW';
  timestamp_utc: string;
  minutes_to_event: number;
  forecast?: string | null;
  previous?: string | null;
  actual?: string | null;
  surprise_direction?: 'HOT_HAWKISH' | 'COLD_DOVISH' | 'IN_LINE' | 'PENDING';
  is_blackout_active: boolean;
}

export interface NasdaqNewsAlert {
  severity:
    | 'WARNING_60M'
    | 'IMMINENT_30M'
    | 'BLACKOUT_ACTIVE'
    | 'POST_RELEASE_VOLATILITY'
    | 'CALENDAR_OFFLINE'
    | 'MAG8_EARNINGS_ALERT'
    | 'NEWS_SHOCK_RISK';
  event_title: string;
  minutes_to_event: number;
  nasdaq_bias_impact: 'BULLISH_NASDAQ' | 'BEARISH_NASDAQ' | 'VOLATILITY_RISK' | 'NEUTRAL';
  message: string;
}

export interface NasdaqNewsHeadline {
  headline: string;
  source: string;
  published_at_utc: string;
  url?: string | null;
  related_symbols: string[];
  sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  impact_score: number;
  category: 'FED_MACRO' | 'TECH_MAG8' | 'GEOPOLITICAL_SHOCK' | 'EARNINGS' | 'GENERAL';
}

export interface NasdaqEarningsRiskEvent {
  symbol: string;
  date: string;
  hour: string;
  eps_estimate?: number | null;
  is_today: boolean;
}

export interface NasdaqFinnhubNewsIntelligence {
  feed_status: 'LIVE' | 'NO_API_KEY' | 'OFFLINE';
  headlines_analyzed: number;
  nasdaq_relevant_count: number;
  net_sentiment_score: number;
  sentiment_bias: 'BULLISH_CATALYST' | 'BEARISH_SHOCK' | 'MIXED' | 'NEUTRAL';
  geopolitical_or_shock_risk: boolean;
  mag8_earnings_today: boolean;
  upcoming_mag8_earnings: NasdaqEarningsRiskEvent[];
  top_headlines: NasdaqNewsHeadline[];
  summary: string;
}

export interface NasdaqMTFConflictState {
  classification:
    | 'ALIGNED'
    | 'COUNTERTREND_PULLBACK'
    | 'LOWER_TIMEFRAME_REVERSAL'
    | 'MAJOR_TREND_REVERSAL'
    | 'MIXED'
    | 'INSUFFICIENT_DATA';
  dominant_bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  timeframe_biases: Record<string, string>;
  permitted_directions: Array<'BUY' | 'SELL'>;
  recommended_strategies: string[];
  confidence_modifier: number;
  reasoning: string;
}

export interface NasdaqMarketBreadthState {
  constituents_analyzed: number;
  advancing_count: number;
  declining_count: number;
  unchanged_count: number;
  advance_decline_ratio: number;
  up_volume_pct: number;
  pct_above_vwap: number;
  pct_above_ema20: number;
  pct_above_sma50: number;
  pct_above_sma200: number;
  qqq_change_pct: number;
  qqqe_change_pct: number;
  equal_vs_cap_spread_pct: number;
  soxx_change_pct: number;
  vxn: number;
  vxn_change_pct: number;
  mega_cap_participation: 'BULLISH' | 'BEARISH' | 'MIXED';
  mega_cap_divergence: boolean;
  semiconductor_strength: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  volume_participation: 'STRONG_BUYING' | 'STRONG_SELLING' | 'WEAK' | 'NEUTRAL';
  breadth_assessment: 'STRONG_BULLISH' | 'BULLISH' | 'MIXED' | 'WEAK' | 'BEARISH' | 'STRONG_BEARISH';
  breadth_score: number;
  summary: string;
}

export interface NasdaqPostNewsStabilityCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface NasdaqPostNewsRecoveryState {
  stage:
    | 'NORMAL'
    | 'STAGE_1_NEWS_BLACKOUT'
    | 'STAGE_2_POST_NEWS_RECOVERY'
    | 'STAGE_3_MARKET_REASSESSMENT'
    | 'STAGE_4_CONFIRMED_SIGNAL';
  event_title?: string | null;
  minutes_since_release?: number | null;
  pre_news_price?: number | null;
  news_high?: number | null;
  news_low?: number | null;
  news_range_pts?: number | null;
  volatility_ratio?: number | null;
  setup_type:
    | 'NONE'
    | 'POST_NEWS_BREAKOUT_CONTINUATION'
    | 'POST_NEWS_REVERSAL'
    | 'POST_NEWS_CONSOLIDATION_BREAKOUT';
  allowed_directions: string[];
  trading_permitted: boolean;
  anti_chase_distance_atr: number;
  summary: string;
  stability_checks: NasdaqPostNewsStabilityCheck[];
}

export interface NasdaqEngineOverviewData {
  timestamp_utc: string;
  symbol: 'US100' | 'NQ';
  current_price: number;
  bid: number;
  ask: number;
  spread: number;
  data_quality: 'PRIME' | 'DEGRADED' | 'OFFLINE';
  session: NasdaqSessionContext;
  regime: NasdaqMarketRegime;
  macro: NasdaqMacroContext;
  yields: NasdaqTreasuryYields;
  order_flow: {
    cumulative_delta_15m: number;
    delta_divergence: string;
    absorption_detected: boolean;
    absorption_side: string;
  };
  volume_profile?: {
    poc: number;
    vah: number;
    val: number;
    value_area_relation: 'ABOVE_VALUE' | 'INSIDE_VALUE' | 'BELOW_VALUE';
    profile_width: number;
    hvn_levels: number[];
    lvn_levels: number[];
  } | null;
  mtf_conflict?: NasdaqMTFConflictState | null;
  market_breadth?: NasdaqMarketBreadthState | null;
  active_signal?: NasdaqExecutableSignal | null;
  nearest_liquidity_pools: NasdaqLiquidityPool[];
  active_fvgs: NasdaqFairValueGap[];
  active_order_blocks: NasdaqOrderBlock[];
  confirmation_checklist: ConfirmationSequenceStep[];
  calendar_events?: NasdaqNewsEvent[];
  news_alerts?: NasdaqNewsAlert[];
  news_intelligence?: NasdaqFinnhubNewsIntelligence | null;
  post_news_recovery?: NasdaqPostNewsRecoveryState | null;
  calendar_feed_status?: 'LIVE' | 'OFFLINE';
  is_news_blackout?: boolean;
}
