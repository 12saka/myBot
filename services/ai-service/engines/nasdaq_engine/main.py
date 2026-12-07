"""
Master Pipeline Orchestrator for the NASDAQ (US100) Engine.
Integrates all 18 modules into a deterministic execution pipeline:
Market Data -> 11-Point Quality Check -> Multi-Timeframe -> Structure ->
Liquidity -> SMC / Order Flow -> Macro -> Regime -> Strategy ->
13-Step Confirmation -> Signal Quality Validator -> Risk Validation -> Signal Generation.
"""

from typing import Optional, Dict, Any, List
from datetime import datetime, timezone, timedelta
from concurrent.futures import ThreadPoolExecutor
import zoneinfo
from .schemas import (
    NasdaqEngineOverviewResponse, ExecutableSignal, CandidateSetup,
    FairValueGap, OrderBlock, LiquidityPool, LiveQuote
)
from .data.market_data import MarketDataEngine
from .data.data_validator import DataQualityValidator
from .technical.indicators import TechnicalIndicatorsEngine
from .technical.market_structure import MarketStructureEngine
from .technical.mtf_conflict_resolver import MTFConflictResolver
from .technical.liquidity import LiquidityIntelligenceEngine
from .technical.fvg import SmartMoneyConceptsEngine
from .technical.order_flow import OrderFlowEngine
from .fundamentals.treasury_yields import MacroIntelligenceEngine
from .fundamentals.live_macro_fetcher import LiveMacroAndNewsFetcher
from .fundamentals.market_breadth import MarketBreadthEngine
from .fundamentals.finnhub_news_engine import FinnhubNewsEngine
from .fundamentals.post_news_recovery import PostNewsRecoveryEngine
from .market_context.session_engine import SessionAndRegimeEngine
from .strategies.strategy_selector import StrategySelector
from .signals.confirmation import StrategyAndSignalOrchestrator
from .signals.entry_expiration import EntryExpirationEngine
from .signals.execution_quality import ExecutionQualityEngine
from .risk.position_sizing import PositionSizingEngine

class NasdaqEngineOrchestrator:
    def __init__(self):
        self.data_engine = MarketDataEngine()
        self.data_validator = DataQualityValidator()
        self.indicators_engine = TechnicalIndicatorsEngine()
        self.structure_engine = MarketStructureEngine(swing_lookback=3)
        self.liquidity_engine = LiquidityIntelligenceEngine()
        self.smc_engine = SmartMoneyConceptsEngine()
        self.macro_engine = MacroIntelligenceEngine()
        self.live_macro_fetcher = LiveMacroAndNewsFetcher()
        self.breadth_engine = MarketBreadthEngine()
        self.finnhub_news = FinnhubNewsEngine()
        self.strategy_selector = StrategySelector()
        self.orchestrator = StrategyAndSignalOrchestrator()
        self.position_sizing = PositionSizingEngine()
        self._active_pending_signal: Optional[ExecutableSignal] = None

    @staticmethod
    def _compute_htf_consensus(trend_1w: str, trend_1d: str, trend_4h: str, trend_1h: str) -> str:
        """
        Weighted multi-timeframe bias consensus (1W: 1, 1D: 3, 4H: 3, 1H: 2).
        Returns BULLISH, BEARISH, or NEUTRAL deterministically.
        """
        weights = [(trend_1w, 1), (trend_1d, 3), (trend_4h, 3), (trend_1h, 2)]
        bull = sum(w for t, w in weights if t == "BULLISH")
        bear = sum(w for t, w in weights if t == "BEARISH")
        if bull >= 5 and bull >= bear + 2:
            return "BULLISH"
        if bear >= 5 and bear >= bull + 2:
            return "BEARISH"
        return "NEUTRAL"

    def run_pipeline(self, account_equity: float = 10000.0, risk_pct: float = 1.0) -> NasdaqEngineOverviewResponse:
        now_dt = datetime.now(timezone.utc)
        now_utc_str = now_dt.isoformat()
        tz_ny = zoneinfo.ZoneInfo("America/New_York")
        tz_eat = zoneinfo.ZoneInfo("Africa/Nairobi")
        now_et_str = now_dt.astimezone(tz_ny).strftime("%Y-%m-%d %H:%M:%S ET")
        now_eat_str = now_dt.astimezone(tz_eat).strftime("%Y-%m-%d %H:%M:%S EAT")

        # Stage 1 & 2: Concurrent Live Market Data, 7-Timeframe Series, Macro & Calendar Ingestion
        # Fetch 1H (60d) once and deterministically resample into 4H to avoid redundant API calls.
        with ThreadPoolExecutor(max_workers=4) as pool:
            f_quote = pool.submit(self.data_engine.fetch_tradingview_quote)
            f_1w = pool.submit(self.data_engine.get_timeframe_series, "1W")
            f_1d = pool.submit(self.data_engine.get_timeframe_series, "1D")
            f_1h = pool.submit(self.data_engine.get_timeframe_series, "1H")
            f_15m = pool.submit(self.data_engine.get_timeframe_series, "15M")
            f_5m = pool.submit(self.data_engine.get_timeframe_series, "5M")
            f_1m = pool.submit(self.data_engine.get_timeframe_series, "1M")
            f_macro = pool.submit(self.live_macro_fetcher.fetch_live_macro_and_sector)
            f_breadth = pool.submit(self.breadth_engine.fetch_live_breadth)
            f_cal = pool.submit(self.live_macro_fetcher.fetch_live_economic_calendar)
            f_finnhub = pool.submit(self.finnhub_news.fetch_live_news_intelligence)

            live_quote = f_quote.result()
            if not live_quote:
                raise RuntimeError("Live NASDAQ market data feed unavailable. Signal generation blocked by Data Quality Gate.")

            tf_1w = f_1w.result()
            tf_1d = f_1d.result()
            tf_1h = f_1h.result()
            tf_4h_candles = self.data_engine.resample_candles(tf_1h.candles, bucket_seconds=4 * 3600)
            tf_4h = tf_1h.model_copy(update={"timeframe": "4H", "candles": tf_4h_candles})
            tf_15m = f_15m.result()
            tf_5m = f_5m.result()
            tf_1m = f_1m.result()
            yields, macro = f_macro.result()
            try:
                market_breadth = f_breadth.result()
            except Exception as _breadth_err:
                print(f"[NASDAQ-Engine] Breadth feed degraded: {_breadth_err}")
                market_breadth = None
            try:
                calendar_events, is_news_blackout, calendar_alerts, calendar_feed_status = f_cal.result()
            except Exception as _cal_err:
                print(f"[NASDAQ-Engine] Calendar feed degraded: {_cal_err}")
                calendar_events, is_news_blackout, calendar_alerts, calendar_feed_status = [], False, [], "OFFLINE"
            try:
                news_intel, finnhub_alerts = f_finnhub.result()
            except Exception as _news_err:
                print(f"[NASDAQ-Engine] Finnhub news feed degraded: {_news_err}")
                news_intel, finnhub_alerts = None, []
            news_alerts = calendar_alerts + finnhub_alerts

        # Compute real 20-day rolling Pearson correlations (US10Y vs US100, VIX vs US100)
        try:
            corr_10y, corr_vix = self.live_macro_fetcher.compute_rolling_correlations(tf_1d.candles, window=20)
        except Exception as _corr_err:
            print(f"[NASDAQ-Engine] Rolling correlation degraded: {_corr_err}")
            corr_10y, corr_vix = 0.0, 0.0
        macro.rolling_correlation_us10y_us100_20 = corr_10y
        macro.rolling_correlation_vix_us100_20 = corr_vix

        timeframe_bundles = {
            "1W": tf_1w,
            "1D": tf_1d,
            "4H": tf_4h,
            "1H": tf_1h,
            "15M": tf_15m,
            "5M": tf_5m,
            "1M": tf_1m
        }

        # Stage 3: Session Context & 11-Point Data Quality Check (with cross-provider parity)
        session = SessionAndRegimeEngine.get_session_context(tf_15m.candles)
        secondary_ref_mid = (
            tf_1m.candles[-1].close if tf_1m.candles
            else (tf_5m.candles[-1].close if tf_5m.candles else None)
        )
        val_result = self.data_validator.validate_dataset(
            timeframe_bundles=timeframe_bundles,
            live_quote=live_quote,
            secondary_quote_mid=secondary_ref_mid,
            session_type=session.active_session
        )

        # Stage 4: Multi-Timeframe Technical Indicators & Volume Profile (All 7 TFs)
        ind_1w = self.indicators_engine.compute_all_indicators(tf_1w.candles)
        ind_1d = self.indicators_engine.compute_all_indicators(tf_1d.candles)
        ind_4h = self.indicators_engine.compute_all_indicators(tf_4h.candles)
        ind_1h = self.indicators_engine.compute_all_indicators(tf_1h.candles)
        ind_15m = self.indicators_engine.compute_all_indicators(tf_15m.candles)
        ind_5m = self.indicators_engine.compute_all_indicators(tf_5m.candles)
        ind_1m = self.indicators_engine.compute_all_indicators(tf_1m.candles)
        vp_15m = self.indicators_engine.compute_volume_profile(tf_15m.candles, num_bins=40)

        # Stage 5: Multi-Timeframe Market Structure Analysis (All 7 TFs)
        swings_1w = self.structure_engine.identify_fractal_swings(tf_1w.candles)
        swings_1d = self.structure_engine.identify_fractal_swings(tf_1d.candles)
        swings_4h = self.structure_engine.identify_fractal_swings(tf_4h.candles)
        swings_1h = self.structure_engine.identify_fractal_swings(tf_1h.candles)
        swings_15m = self.structure_engine.identify_fractal_swings(tf_15m.candles)
        swings_5m = self.structure_engine.identify_fractal_swings(tf_5m.candles)
        swings_1m = self.structure_engine.identify_fractal_swings(tf_1m.candles)

        trend_1w = self.structure_engine.determine_trend_bias(tf_1w.candles, swings_1w, ind_1w.ema20, ind_1w.ema50)
        trend_1d = self.structure_engine.determine_trend_bias(tf_1d.candles, swings_1d, ind_1d.ema20, ind_1d.ema50)
        trend_4h = self.structure_engine.determine_trend_bias(tf_4h.candles, swings_4h, ind_4h.ema20, ind_4h.ema50)
        trend_1h = self.structure_engine.determine_trend_bias(tf_1h.candles, swings_1h, ind_1h.ema20, ind_1h.ema50)
        trend_15m = self.structure_engine.determine_trend_bias(tf_15m.candles, swings_15m, ind_15m.ema20, ind_15m.ema50)
        trend_5m = self.structure_engine.determine_trend_bias(tf_5m.candles, swings_5m, ind_5m.ema20, ind_5m.ema50)
        trend_1m = self.structure_engine.determine_trend_bias(tf_1m.candles, swings_1m, ind_1m.ema20, ind_1m.ema50)

        breaks_4h = self.structure_engine.detect_structural_breaks(tf_4h.candles, swings_4h, ind_4h.atr14)
        breaks_15m = self.structure_engine.detect_structural_breaks(tf_15m.candles, swings_15m, ind_15m.atr14)
        breaks_5m = self.structure_engine.detect_structural_breaks(tf_5m.candles, swings_5m, ind_5m.atr14)

        # Stage 6: Liquidity Intelligence (Periodic + Session ASH/LNH/NYH + EQH/EQL) & Sweep Classification
        periodic_pools = self.liquidity_engine.map_periodic_liquidity(tf_1d.candles, tf_1w.candles)
        session_pools = self.liquidity_engine.map_session_liquidity(tf_15m.candles)
        eq_pools = self.liquidity_engine.detect_equal_highs_and_lows(tf_15m.candles, ind_15m.atr14)
        all_liquidity_pools = session_pools + periodic_pools + eq_pools

        for pool in all_liquidity_pools:
            interaction = self.liquidity_engine.classify_liquidity_interaction(pool, tf_15m.candles, ind_15m.atr14)
            pool.interaction_type = interaction
            if interaction in ("SWEEP_RECLAIM", "FAILED_SWEEP"):
                pool.swept = True
                pool.reclaimed = (interaction == "SWEEP_RECLAIM")
            elif interaction == "BREAKOUT_ACCEPTANCE":
                pool.swept = True
                pool.reclaimed = False

        # Stage 6.5: MTF Conflict Resolution across all 7 timeframes
        timeframe_biases = {
            "1W": trend_1w, "1D": trend_1d, "4H": trend_4h, "1H": trend_1h,
            "15M": trend_15m, "5M": trend_5m, "1M": trend_1m
        }
        mtf_conflict = MTFConflictResolver.resolve(
            timeframe_biases=timeframe_biases,
            breaks_4h=breaks_4h,
            breaks_15m=breaks_15m,
            breaks_5m=breaks_5m,
            liquidity_pools=all_liquidity_pools
        )
        htf_bias = (
            mtf_conflict.dominant_bias
            if mtf_conflict.dominant_bias in ("BULLISH", "BEARISH")
            else self._compute_htf_consensus(trend_1w, trend_1d, trend_4h, trend_1h)
        )

        # Stage 7: SMC & Multi-FVG Ranking (15M tactical + 4H swing)
        fvgs_15m = self.smc_engine.detect_fair_value_gaps(tf_15m.candles, "15M", ind_15m.atr14, htf_bias=htf_bias)
        obs_15m = self.smc_engine.detect_order_blocks(tf_15m.candles, "15M", ind_15m.atr14)
        fvgs_4h = self.smc_engine.detect_fair_value_gaps(tf_4h.candles, "4H", ind_4h.atr14, htf_bias=htf_bias)
        obs_4h = self.smc_engine.detect_order_blocks(tf_4h.candles, "4H", ind_4h.atr14)

        current_p = live_quote.mid
        range_h = max([c.high for c in tf_15m.candles[-30:]] or [current_p + 100])
        range_l = min([c.low for c in tf_15m.candles[-30:]] or [current_p - 100])

        ranked_fvgs = self.smc_engine.score_and_rank_fvgs(
            fvgs=fvgs_15m,
            dealing_range_high=range_h,
            dealing_range_low=range_l,
            current_price=current_p,
            obs=obs_15m
        )

        # Stage 8: Order Flow & Delta Analysis (15M CVD, 1H CVD, 1M ATR/RVOL Absorption, Failed Auctions)
        order_flow = OrderFlowEngine.analyze_order_flow(
            tf_15m.candles, tf_1m.candles, ind_15m.atr14, candles_1h=tf_1h.candles
        )

        # Stage 9: Live Macro, Yields, VIX, Sector & Economic News (fetched concurrently in Stage 1-2)

        # Stage 10: 10-Behaviour Market Regime Detection (using real MTF bias & rolling ATR percentile)
        regime = SessionAndRegimeEngine.detect_regime(
            adx=ind_15m.adx14,
            atr=ind_15m.atr14,
            bb_width=ind_15m.bb_width,
            rvol=ind_15m.rvol,
            structure_trend=htf_bias,
            is_news_blackout=is_news_blackout,
            candles_15m=tf_15m.candles
        )

        # Stage 10.5: 4-Stage Post-News Recovery & Adaptive Market Reassessment
        post_news_recovery = PostNewsRecoveryEngine.evaluate(
            calendar_events=calendar_events,
            is_news_blackout=is_news_blackout,
            candles_15m=tf_15m.candles,
            candles_5m=tf_5m.candles,
            live_quote=live_quote,
            atr_15m=ind_15m.atr14
        )
        effective_news_block = is_news_blackout or (not post_news_recovery.trading_permitted)

        # Stage 11: Multi-Strategy Selection & Setup Candidate Generation (BUY & SELL)
        candidate_setups: List[CandidateSetup] = self.strategy_selector.select_and_evaluate(
            regime=regime,
            session=session,
            current_price=current_p,
            atr_15m=ind_15m.atr14,
            atr_4h=ind_4h.atr14,
            rvol=ind_15m.rvol,
            htf_bias=htf_bias,
            trend_1w=trend_1w,
            trend_1d=trend_1d,
            ranked_fvgs_15m=ranked_fvgs,
            order_blocks_15m=obs_15m,
            obs_4h=obs_4h,
            fvgs_4h=fvgs_4h,
            liquidity_pools=all_liquidity_pools,
            candles_5m=tf_5m.candles,
            yields=yields,
            volume_profile=vp_15m,
            mtf_conflict=mtf_conflict
        )
        if post_news_recovery.stage == "STAGE_4_CONFIRMED_SIGNAL" and post_news_recovery.allowed_directions:
            candidate_setups = [c for c in candidate_setups if c.direction in post_news_recovery.allowed_directions]

        active_signal: Optional[ExecutableSignal] = None
        confirmation_steps = []

        # Stage 11.5: Evaluate any previously published pending signal via EntryExpirationEngine
        if self._active_pending_signal and tf_15m.candles:
            status, reason = EntryExpirationEngine.evaluate_order_status(
                signal=self._active_pending_signal,
                current_price=current_p,
                last_closed_candle=tf_15m.candles[-1],
                is_news_blackout=is_news_blackout
            )
            self._active_pending_signal.lifecycle_status = status
            self._active_pending_signal.lifecycle_reason = reason
            if status in ("CANCELLED", "EXPIRED"):
                # Return the cancelled/expired signal once so Gateway can expire DB & emit WS event, then clear
                active_signal = self._active_pending_signal
                self._active_pending_signal = None
            else:
                active_signal = self._active_pending_signal

        # Stage 12-15: Evaluate every candidate through 13-Step Confirmation & Hard Gates
        for candidate in candidate_setups:
            matched_fvg = next((f for f in ranked_fvgs + fvgs_4h if f.id == candidate.primary_poi_id), None)
            if not matched_fvg:
                expected_polarity = "BULLISH" if candidate.direction == "BUY" else "BEARISH"
                matched_fvg = next((f for f in ranked_fvgs if f.direction == expected_polarity and not f.mitigated), None)

            matched_pool = next((p for p in all_liquidity_pools if p.name == candidate.target_liquidity or p.id == candidate.primary_poi_id), None)
            if not matched_pool and all_liquidity_pools:
                matched_pool = next(
                    (p for p in all_liquidity_pools if p.interaction_type in ("SWEEP_RECLAIM", "BREAKOUT_ACCEPTANCE")),
                    all_liquidity_pools[0]
                )

            steps, _ = self.orchestrator.execute_13_step_confirmation(
                candidate=candidate,
                fvg=matched_fvg,
                pool=matched_pool,
                macro=macro,
                yields=yields,
                regime=regime,
                session=session,
                live_quote=live_quote,
                breaks=breaks_15m,
                order_flow=order_flow,
                rvol=ind_15m.rvol,
                candles_5m=tf_5m.candles,
                candles_1m=tf_1m.candles,
                is_news_blackout=effective_news_block,
                mtf_conflict=mtf_conflict,
                market_breadth=market_breadth
            )
            if not confirmation_steps:
                confirmation_steps = steps

            exec_audit = ExecutionQualityEngine.evaluate(
                candidate=candidate,
                live_quote=live_quote,
                atr_15m=ind_15m.atr14,
                session=session,
                regime=regime
            )

            audit = self.orchestrator.validate_signal_quality(
                candidate=candidate,
                fvg=matched_fvg,
                steps=steps,
                live_quote=live_quote,
                data_quality=val_result.data_quality,
                is_news_blackout=effective_news_block,
                macro=macro,
                yields=yields,
                mtf_conflict=mtf_conflict,
                market_breadth=market_breadth,
                execution_audit=exec_audit,
                news_intel=news_intel
            )

            # Only emit executable signal if Data Quality is PRIME, no News Blackout, Execution is EXECUTABLE, and all 13 steps pass
            if audit.risk_eligibility_status == "APPROVED":
                entry_price = exec_audit.executable_entry_price
                sl_price = candidate.suggested_stop_loss
                tp1_price = candidate.suggested_tp1
                tp2_price = candidate.suggested_tp2

                sl_pts = exec_audit.stop_distance_pts
                tp1_pts = round(abs(tp1_price - entry_price), 2)
                rr1 = exec_audit.net_rr_tp1
                rr2 = round(max(0.0, abs(tp2_price - entry_price) - exec_audit.total_cost_pts) / max(sl_pts + exec_audit.total_cost_pts, 1.0), 2)
                expires_at = (datetime.now(timezone.utc) + timedelta(hours=4)).isoformat()

                # Contract-aware position sizing from real account equity & risk %
                rec_lots, risk_usd = self.position_sizing.calculate_lots(
                    account_equity=account_equity,
                    entry_price=entry_price,
                    stop_loss=sl_price,
                    risk_pct=risk_pct
                )
                # Calibrated probability estimate derived from composite confidence score
                est_win_prob = max(0.35, min(0.72, audit.composite_confidence_score / 135.0))
                ev_r = round((est_win_prob * rr1) - ((1.0 - est_win_prob) * 1.0), 2)

                invalidation_cond = (
                    "Candle close below structural demand swing low"
                    if candidate.direction == "BUY"
                    else "Candle close above structural supply swing high"
                )

                new_signal = ExecutableSignal(
                    id=f"SIG_US100_{int(datetime.now(timezone.utc).timestamp())}",
                    symbol="US100",
                    direction=candidate.direction,
                    order_type=candidate.order_type,
                    entry_price=entry_price,
                    stop_loss=sl_price,
                    take_profit_1=tp1_price,
                    take_profit_2=tp2_price,
                    take_profit_3=candidate.suggested_tp3,
                    stop_loss_points=sl_pts,
                    tp1_points=tp1_pts,
                    risk_reward_tp1=rr1,
                    risk_reward_tp2=rr2,
                    expected_value_r=ev_r,
                    recommended_lots=rec_lots,
                    risk_budget_usd=risk_usd,
                    expires_at_utc=expires_at,
                    invalidation_level=sl_price,
                    invalidation_condition=invalidation_cond,
                    strategy=candidate.strategy_name,
                    signal_grade=audit.signal_grade,
                    composite_score=audit.composite_confidence_score,
                    confluence_reasons=candidate.confluence_factors,
                    created_at_utc=now_utc_str,
                    published_at_utc=now_utc_str,
                    published_at_et=now_et_str,
                    published_at_eat=now_eat_str,
                    lifecycle_status="ACTIVE",
                    lifecycle_reason=None,
                    quality_audit=audit,
                    execution_quality=exec_audit
                )
                if (
                    active_signal is None
                    or active_signal.lifecycle_status in ("CANCELLED", "EXPIRED")
                    or new_signal.composite_score > active_signal.composite_score
                ):
                    active_signal = new_signal
                    self._active_pending_signal = new_signal
                    confirmation_steps = steps

        # Assemble Final Institutional Response Payload
        return NasdaqEngineOverviewResponse(
            timestamp_utc=now_utc_str,
            symbol="US100",
            current_price=live_quote.mid,
            bid=live_quote.bid,
            ask=live_quote.ask,
            spread=live_quote.spread,
            data_quality=val_result.data_quality,
            session=session,
            regime=regime,
            macro=macro,
            yields=yields,
            order_flow=order_flow,
            volume_profile=vp_15m,
            mtf_conflict=mtf_conflict,
            market_breadth=market_breadth,
            active_signal=active_signal,
            candidate_setups=candidate_setups,
            nearest_liquidity_pools=all_liquidity_pools[:6],
            active_fvgs=ranked_fvgs[:5],
            active_order_blocks=obs_15m[:4],
            confirmation_checklist=confirmation_steps,
            calendar_events=calendar_events[:10],
            news_alerts=news_alerts,
            news_intelligence=news_intel,
            post_news_recovery=post_news_recovery,
            calendar_feed_status=calendar_feed_status,
            is_news_blackout=is_news_blackout
        )
