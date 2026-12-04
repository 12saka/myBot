"""
Unit and integration tests for the NASDAQ (US100) Engine.
Verifies all 18 modules, 11-point data validator, 13-step confirmation sequence,
and 4-dimension signal quality validator.
"""

import unittest
from datetime import datetime, timezone
from ..schemas import (
    Candle, TimeframeSeries, LiveQuote, CandidateSetup,
    FairValueGap, LiquidityPool, MacroContextState, TreasuryYieldsState,
    MarketRegime, SessionContext, StructuralBreak, OrderFlowState, VolumeProfileState
)
from ..data.market_data import MarketDataEngine
from ..data.data_validator import DataQualityValidator
from ..technical.indicators import TechnicalIndicatorsEngine
from ..technical.market_structure import MarketStructureEngine
from ..technical.liquidity import LiquidityIntelligenceEngine
from ..technical.fvg import SmartMoneyConceptsEngine
from ..technical.order_flow import OrderFlowEngine
from ..fundamentals.treasury_yields import MacroIntelligenceEngine
from ..fundamentals.live_macro_fetcher import LiveMacroAndNewsFetcher
from ..market_context.session_engine import SessionAndRegimeEngine
from ..strategies.strategy_selector import StrategySelector
from ..signals.confirmation import StrategyAndSignalOrchestrator
from ..main import NasdaqEngineOrchestrator

class TestNasdaqEngine(unittest.TestCase):
    def setUp(self):
        # Generate 50 synthetic 15M candles for unit testing
        self.candles = []
        base = 20800.0
        now_ts = int(datetime.now(timezone.utc).timestamp())
        for i in range(50):
            o = base + (i * 2.5)
            h = o + 15.0
            l = o - 8.0
            c = o + 8.0
            vol = 1200.0 + (i * 10.0)
            self.candles.append(Candle(
                timestamp=(now_ts - (50 - i) * 900) * 1000,
                open=o, high=h, low=l, close=c, volume=vol
            ))

    def test_indicators_math(self):
        closes = [c.close for c in self.candles]
        ema20 = TechnicalIndicatorsEngine.calc_ema(closes, 20)
        self.assertGreater(ema20, 20800.0)

        atr = TechnicalIndicatorsEngine.calc_atr(self.candles, 14)
        self.assertGreater(atr, 0.0)

        rsi = TechnicalIndicatorsEngine.calc_rsi(closes, 14)
        self.assertTrue(0.0 <= rsi <= 100.0)

        vp = TechnicalIndicatorsEngine.compute_volume_profile(self.candles)
        self.assertGreater(vp.poc, 20800.0)
        self.assertGreater(vp.vah, vp.val)

    def test_market_structure_and_swings(self):
        engine = MarketStructureEngine(swing_lookback=2)
        swings = engine.identify_fractal_swings(self.candles)
        self.assertIsInstance(swings, list)

    def test_fvg_detection_and_ranking(self):
        atr = TechnicalIndicatorsEngine.calc_atr(self.candles, 14)
        fvgs = SmartMoneyConceptsEngine.detect_fair_value_gaps(self.candles, "15M", atr)
        ranked = SmartMoneyConceptsEngine.score_and_rank_fvgs(
            fvgs=fvgs,
            dealing_range_high=21000.0,
            dealing_range_low=20700.0,
            current_price=20900.0
        )
        self.assertIsInstance(ranked, list)

    def test_data_validator_abnormal_spread(self):
        validator = DataQualityValidator()
        bad_quote = LiveQuote(
            symbol="US100",
            bid=20900.0,
            ask=20908.0,
            mid=20904.0,
            spread=8.0, # Exceeds normal session threshold
            timestamp_utc=datetime.now(timezone.utc).isoformat()
        )
        tf_bundle = {"15M": TimeframeSeries(timeframe="15M", candles=self.candles)}
        res = validator.validate_dataset(tf_bundle, live_quote=bad_quote)
        self.assertFalse(res.passed)
        self.assertTrue(any("Spread abnormal" in r for r in res.rejection_reasons))

    def test_4h_candle_resampling(self):
        # Create 8 consecutive 1H candles starting at an exact 4H UTC boundary
        base_ts_ms = 1700006400 * 1000  # divisible by 14400s
        hourly = []
        for i in range(8):
            hourly.append(Candle(
                timestamp=base_ts_ms + (i * 3600 * 1000),
                open=20000.0 + i * 10,
                high=20020.0 + i * 10,
                low=19990.0 + i * 10,
                close=20005.0 + i * 10,
                volume=100.0
            ))
        bars_4h = MarketDataEngine.resample_candles(hourly, bucket_seconds=4 * 3600)
        self.assertEqual(len(bars_4h), 2)
        self.assertEqual(bars_4h[0].open, 20000.0)
        self.assertEqual(bars_4h[0].high, 20050.0)
        self.assertEqual(bars_4h[0].low, 19990.0)
        self.assertEqual(bars_4h[0].close, 20035.0)
        self.assertEqual(bars_4h[0].volume, 400.0)

    def test_13_step_confirmation_and_hard_gates(self):
        orchestrator = StrategyAndSignalOrchestrator()
        candidate = CandidateSetup(
            strategy_name="TREND_CONTINUATION",
            direction="SELL",
            htf_bias="BEARISH",
            target_liquidity="PDL",
            entry_zone_high=21010.0,
            entry_zone_low=20990.0,
            suggested_entry=21000.0,
            suggested_stop_loss=21020.0,
            suggested_tp1=20950.0,
            suggested_tp2=20920.0,
            order_type="SELL_LIMIT",
            primary_poi_id="FVG_1",
            poi_type="FVG",
            confluence_factors=["Bearish HTF"]
        )
        fvg = FairValueGap(
            id="FVG_1", timeframe="15M", direction="BEARISH",
            top=21010.0, bottom=20990.0, midpoint=21000.0, size_points=20.0,
            candle_index=10, created_at_utc=datetime.now(timezone.utc).isoformat(),
            mitigated=False, displacement_score=1.5, in_discount_or_premium=True,
            composite_quality_score=85.0
        )
        pool = LiquidityPool(
            id="LIQ_PDH", name="PDH", pool_type="BSL", price=21030.0,
            upper_bound=21032.0, lower_bound=21028.0, swept=True, reclaimed=True,
            interaction_type="SWEEP_RECLAIM"
        )
        macro = MacroContextState(vix=19.0, dxy=104.0, mega_cap_weighted_impulse=-20.0, risk_sentiment="RISK_OFF")
        yields = TreasuryYieldsState(us10y=4.45, tech_duration_pressure="MILD_HEADWIND")
        regime = MarketRegime(condition="TRENDING", trend_direction="BEARISH", volatility_tier="NORMAL", preferred_strategy="TREND_CONTINUATION")
        session = SessionContext(active_session="NY_MORNING", is_rth_open=True, time_et="10:00", time_eat="17:00", dst_active=False)
        quote = LiveQuote(symbol="US100", bid=20999.5, ask=21000.5, mid=21000.0, spread=1.0, timestamp_utc=datetime.now(timezone.utc).isoformat())

        # Without breaks, order_flow, or 5M trigger -> Steps 5, 8, 10 MUST FAIL (no longer hardcoded PASS)
        steps_fail, passed_fail = orchestrator.execute_13_step_confirmation(
            candidate, fvg, pool, macro, yields, regime, session, quote,
            breaks=[], order_flow=OrderFlowState(cumulative_delta_15m=500.0), rvol=0.8, candles_5m=[]
        )
        self.assertFalse(passed_fail)
        self.assertEqual(steps_fail[0].status, "PASS")   # Step 1: BEARISH == SELL now passes!
        self.assertEqual(steps_fail[4].status, "FAIL")   # Step 5: BOS/MSS missing
        self.assertEqual(steps_fail[7].status, "FAIL")   # Step 8: Delta opposing & low RVOL
        self.assertEqual(steps_fail[9].status, "FAIL")   # Step 10: No 5M trigger candle

        # With valid breaks, bearish delta, and bearish 5M candle -> All 13 steps PASS
        valid_break = StructuralBreak(
            break_type="BOS", direction="BEARISH", broken_level=21005.0,
            breakout_candle_index=48, is_body_close=True, displacement_ratio=1.1, rvol=1.3
        )
        bear_5m = [Candle(timestamp=1, open=21005.0, high=21007.0, low=20992.0, close=20995.0, volume=500.0)] * 3
        steps_ok, passed_ok = orchestrator.execute_13_step_confirmation(
            candidate, fvg, pool, macro, yields, regime, session, quote,
            breaks=[valid_break], order_flow=OrderFlowState(cumulative_delta_15m=-450.0),
            rvol=1.35, candles_5m=bear_5m, is_news_blackout=False
        )
        self.assertTrue(passed_ok)

        # Hard Gate: APPROVED when PRIME & no news blackout
        audit_ok = orchestrator.validate_signal_quality(candidate, fvg, steps_ok, quote, data_quality="PRIME", is_news_blackout=False)
        self.assertEqual(audit_ok.risk_eligibility_status, "APPROVED")

        # Hard Gate: REJECTED when DEGRADED data quality
        audit_deg = orchestrator.validate_signal_quality(candidate, fvg, steps_ok, quote, data_quality="DEGRADED", is_news_blackout=False)
        self.assertEqual(audit_deg.risk_eligibility_status, "REJECTED")

        # Hard Gate: REJECTED when news blackout is active
        audit_news = orchestrator.validate_signal_quality(candidate, fvg, steps_ok, quote, data_quality="PRIME", is_news_blackout=True)
        self.assertEqual(audit_news.risk_eligibility_status, "REJECTED")

    def test_strategy_selector_supports_sell_setups(self):
        selector = StrategySelector()
        regime = MarketRegime(condition="TRENDING", trend_direction="BEARISH", volatility_tier="NORMAL", preferred_strategy="TREND_CONTINUATION")
        session = SessionContext(active_session="NY_MORNING", is_rth_open=True, time_et="10:15", time_eat="17:15", dst_active=False)
        fvg_bear = FairValueGap(
            id="FVG_BEAR", timeframe="15M", direction="BEARISH",
            top=21010.0, bottom=20990.0, midpoint=21000.0, size_points=20.0,
            candle_index=10, created_at_utc=datetime.now(timezone.utc).isoformat(),
            mitigated=False, displacement_score=1.4, in_discount_or_premium=True,
            composite_quality_score=82.0
        )
        ssl_pool = LiquidityPool(
            id="LIQ_PDL", name="PDL", pool_type="SSL", price=20880.0,
            upper_bound=20882.0, lower_bound=20878.0
        )
        candidates = selector.select_and_evaluate(
            regime=regime, session=session, current_price=20980.0,
            atr_15m=25.0, atr_4h=80.0, rvol=1.3, htf_bias="BEARISH",
            trend_1w="BEARISH", trend_1d="BEARISH",
            ranked_fvgs_15m=[fvg_bear], order_blocks_15m=[], obs_4h=[], fvgs_4h=[],
            liquidity_pools=[ssl_pool], candles_5m=[], yields=TreasuryYieldsState()
        )
        self.assertTrue(any(c.direction == "SELL" and c.strategy_name == "TREND_CONTINUATION" for c in candidates))

    def test_dynamic_macro_confidence(self):
        bull_macro = MacroContextState(vix=15.0, vix_spike_alert=False, mega_cap_weighted_impulse=30.0, risk_sentiment="RISK_ON")
        bull_yields = TreasuryYieldsState(tech_duration_pressure="STRONG_TAILWIND")
        headwind_macro = MacroContextState(vix=26.0, vix_spike_alert=True, mega_cap_weighted_impulse=-25.0, risk_sentiment="RISK_OFF")
        headwind_yields = TreasuryYieldsState(tech_duration_pressure="HEAVY_HEADWIND")

        score_aligned = StrategyAndSignalOrchestrator.compute_macro_confidence("BUY", bull_macro, bull_yields)
        score_opposed = StrategyAndSignalOrchestrator.compute_macro_confidence("BUY", headwind_macro, headwind_yields)
        self.assertGreater(score_aligned, 90.0)
        self.assertLess(score_opposed, 25.0)
        self.assertNotEqual(score_aligned, 80.0)

    def test_quote_staleness_ttl_and_pearson_math(self):
        engine = MarketDataEngine()
        q = LiveQuote(symbol="US100", bid=21000.0, ask=21001.0, mid=21000.5, spread=1.0, timestamp_utc=datetime.now(timezone.utc).isoformat())
        engine._last_live_quote = q
        engine._last_quote_epoch = datetime.now(timezone.utc).timestamp() - 60.0  # 60s old > 30s TTL
        self.assertIsNone(engine._get_fresh_cached_quote())

        self.assertEqual(LiveMacroAndNewsFetcher._pearson_correlation([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]), 1.0)
        self.assertEqual(LiveMacroAndNewsFetcher._pearson_correlation([1, 2, 3, 4, 5], [10, 8, 6, 4, 2]), -1.0)

    def test_fvg_discount_premium_strict_reset(self):
        # Bullish FVG sitting in PREMIUM (midpoint 21080 > equilibrium 21000) MUST be False
        bull_premium = FairValueGap(
            id="FVG_PREM", timeframe="15M", direction="BULLISH",
            top=21090.0, bottom=21070.0, midpoint=21080.0, size_points=20.0,
            candle_index=5, created_at_utc=datetime.now(timezone.utc).isoformat()
        )
        ranked = SmartMoneyConceptsEngine.score_and_rank_fvgs(
            fvgs=[bull_premium], dealing_range_high=21100.0, dealing_range_low=20900.0, current_price=21085.0
        )
        self.assertFalse(ranked[0].in_discount_or_premium)

    def test_order_block_breaker_flip_and_limit_geometry(self):
        # Build 6 candles: bearish OB at idx 0, strong bullish displacement at idx 1-2, then bearish close below OB low at idx 3
        bars = [
            Candle(timestamp=1000, open=21010.0, high=21012.0, low=21000.0, close=21002.0, volume=100.0),
            Candle(timestamp=2000, open=21002.0, high=21030.0, low=21001.0, close=21028.0, volume=200.0),
            Candle(timestamp=3000, open=21028.0, high=21060.0, low=21025.0, close=21055.0, volume=250.0),
            Candle(timestamp=4000, open=21055.0, high=21056.0, low=20985.0, close=20990.0, volume=300.0),
            Candle(timestamp=5000, open=20990.0, high=20995.0, low=20980.0, close=20985.0, volume=150.0),
        ]
        obs = SmartMoneyConceptsEngine.detect_order_blocks(bars, "15M", atr=20.0)
        breaker = next((o for o in obs if o.id == "OB_BULL_15M_0"), None)
        self.assertIsNotNone(breaker)
        self.assertEqual(breaker.ob_type, "BREAKER_BLOCK")
        self.assertEqual(breaker.polarity, "BEARISH")

        # Predictive limit geometry: BUY FVG below current price -> BUY_LIMIT + Volume Profile confluence
        from ..strategies.trend_continuation import TrendContinuationStrategy
        strat = TrendContinuationStrategy(min_rr=2.0)
        fvg_bull = FairValueGap(
            id="FVG_DISC", timeframe="15M", direction="BULLISH",
            top=20960.0, bottom=20940.0, midpoint=20950.0, size_points=20.0,
            candle_index=5, created_at_utc=datetime.now(timezone.utc).isoformat(),
            mitigated=False, in_discount_or_premium=True, composite_quality_score=85.0
        )
        bsl = LiquidityPool(id="LIQ_PDH", name="PDH", pool_type="BSL", price=21080.0, upper_bound=21082.0, lower_bound=21078.0)
        vp = VolumeProfileState(poc=20955.0, vah=21050.0, val=20948.0)

        setup_ok = strat.evaluate("BULLISH", current_price=20980.0, atr_15m=20.0, ranked_fvgs=[fvg_bull], order_blocks=[], liquidity_pools=[bsl], volume_profile=vp)
        self.assertIsNotNone(setup_ok)
        self.assertEqual(setup_ok.order_type, "BUY_LIMIT")
        self.assertTrue(any("Volume Profile Confluence" in c for c in setup_ok.confluence_factors))

        # If price already broke below FVG bottom (20930 < 20940), setup MUST be rejected
        setup_broken = strat.evaluate("BULLISH", current_price=20930.0, atr_15m=20.0, ranked_fvgs=[fvg_bull], order_blocks=[], liquidity_pools=[bsl], volume_profile=vp)
        self.assertIsNone(setup_broken)

    def test_order_flow_1m_absorption_and_1h_cvd(self):
        # 25 normal 1M bars (avg vol=100, range=4) + 1 high-volume bid absorption hammer (vol=300, body=0.5, lower_wick=4.5)
        now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
        bars_1m = [
            Candle(timestamp=now_ms + i * 60000, open=21000.0, high=21002.0, low=20998.0, close=21001.0, volume=100.0)
            for i in range(24)
        ]
        # Low-volume small bar should NOT trigger absorption
        of_quiet = OrderFlowEngine.analyze_order_flow(self.candles, bars_1m, atr_15m=30.0, candles_1h=self.candles)
        self.assertFalse(of_quiet.absorption_detected)
        self.assertNotEqual(of_quiet.cumulative_delta_1h, 0.0)

        # High-volume long-lower-wick absorption candle MUST trigger BID absorption
        bars_1m.append(Candle(timestamp=now_ms + 24 * 60000, open=21000.0, high=21000.8, low=20995.0, close=21000.5, volume=300.0))
        of_abs = OrderFlowEngine.analyze_order_flow(self.candles, bars_1m, atr_15m=30.0, candles_1h=self.candles)
        self.assertTrue(of_abs.absorption_detected)
        self.assertEqual(of_abs.absorption_side, "BID")

    def test_rolling_atr_percentile_dynamic(self):
        # Build 40 bars with gradually expanding ranges -> current ATR must be near top percentile (> 85%)
        now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
        expanding = []
        for i in range(40):
            rng = 5.0 + (i * 1.5)
            expanding.append(Candle(timestamp=now_ms + i * 900000, open=21000.0, high=21000.0 + rng, low=21000.0 - rng, close=21000.0 + rng * 0.4, volume=1000.0))
        curr_atr = TechnicalIndicatorsEngine.calc_atr(expanding, 14)
        pct = SessionAndRegimeEngine.compute_atr_percentile(expanding, curr_atr, period=14)
        self.assertGreater(pct, 85.0)

    def test_news_surprise_classification_and_tp_scaling(self):
        # Hot CPI -> HAWKISH / BEARISH_NASDAQ
        s1, imp1 = LiveMacroAndNewsFetcher.classify_news_surprise("Core CPI m/m", "0.4%", "0.2%")
        self.assertEqual((s1, imp1), ("HOT_HAWKISH", "BEARISH_NASDAQ"))
        # Cool CPI -> DOVISH / BULLISH_NASDAQ
        s2, imp2 = LiveMacroAndNewsFetcher.classify_news_surprise("CPI y/y", "2.6%", "2.9%")
        self.assertEqual((s2, imp2), ("COLD_DOVISH", "BULLISH_NASDAQ"))
        # Higher Unemployment -> DOVISH / BULLISH_NASDAQ (inverted)
        s3, imp3 = LiveMacroAndNewsFetcher.classify_news_surprise("Unemployment Rate", "4.4%", "4.1%")
        self.assertEqual((s3, imp3), ("COLD_DOVISH", "BULLISH_NASDAQ"))

        # Liquidity-targeted TP1, TP2, TP3 scaling
        from ..strategies.trend_continuation import TrendContinuationStrategy
        strat = TrendContinuationStrategy(min_rr=2.0)
        fvg_bull = FairValueGap(
            id="FVG_DISC", timeframe="15M", direction="BULLISH",
            top=20960.0, bottom=20940.0, midpoint=20950.0, size_points=20.0,
            candle_index=5, created_at_utc=datetime.now(timezone.utc).isoformat(),
            mitigated=False, in_discount_or_premium=True, composite_quality_score=85.0
        )
        pools = [
            LiquidityPool(id="P1", name="LNH", pool_type="BSL", price=21050.0, upper_bound=21052.0, lower_bound=21048.0),
            LiquidityPool(id="P2", name="PDH", pool_type="BSL", price=21140.0, upper_bound=21142.0, lower_bound=21138.0),
            LiquidityPool(id="P3", name="PWH", pool_type="BSL", price=21260.0, upper_bound=21262.0, lower_bound=21258.0),
        ]
        setup = strat.evaluate("BULLISH", current_price=20980.0, atr_15m=20.0, ranked_fvgs=[fvg_bull], order_blocks=[], liquidity_pools=pools)
        self.assertIsNotNone(setup)
        self.assertEqual(setup.suggested_tp1, 21050.0)
        self.assertEqual(setup.suggested_tp2, 21140.0)
        self.assertEqual(setup.suggested_tp3, 21260.0)

    def test_entry_expiration_and_router_auth(self):
        from datetime import timedelta
        from fastapi import HTTPException
        from ..schemas import ExecutableSignal
        from ..signals.entry_expiration import EntryExpirationEngine
        from ..router import verify_ai_api_key

        now = datetime.now(timezone.utc)
        sig = ExecutableSignal(
            id="SIG_TEST_1", symbol="US100", direction="BUY", order_type="BUY_LIMIT",
            entry_price=21000.0, stop_loss=20950.0, take_profit_1=21100.0, take_profit_2=21200.0,
            stop_loss_points=50.0, tp1_points=100.0, risk_reward_tp1=2.0, risk_reward_tp2=4.0,
            expires_at_utc=(now + timedelta(hours=4)).isoformat(),
            invalidation_level=20950.0, invalidation_condition="Close below 20950",
            strategy="TREND_CONTINUATION", signal_grade="GRADE_A", composite_score=86.0,
            created_at_utc=now.isoformat(), published_at_utc=now.isoformat(),
            published_at_et="2026-12-01 12:00:00 ET", published_at_eat="2026-12-01 20:00:00 EAT"
        )
        self.assertTrue(sig.published_at_et.endswith("ET"))
        self.assertTrue(sig.published_at_eat.endswith("EAT"))

        normal_bar = Candle(timestamp=1, open=21030.0, high=21040.0, low=21020.0, close=21035.0, volume=100.0)
        # 1. News blackout -> CANCELLED
        st_news, _ = EntryExpirationEngine.evaluate_order_status(sig, 21035.0, normal_bar, is_news_blackout=True)
        self.assertEqual(st_news, "CANCELLED")
        # 2. Structural break below invalidation -> CANCELLED
        broken_bar = Candle(timestamp=2, open=20980.0, high=20985.0, low=20940.0, close=20945.0, volume=200.0)
        st_brk, _ = EntryExpirationEngine.evaluate_order_status(sig, 20945.0, broken_bar, is_news_blackout=False)
        self.assertEqual(st_brk, "CANCELLED")
        # 3. 85%+ TP1 front-run -> EXPIRED
        st_run, _ = EntryExpirationEngine.evaluate_order_status(sig, 21090.0, normal_bar, is_news_blackout=False)
        self.assertEqual(st_run, "EXPIRED")
        # 4. Entry touched -> FILLED
        fill_bar = Candle(timestamp=3, open=21010.0, high=21015.0, low=20998.0, close=21008.0, volume=150.0)
        st_fill, _ = EntryExpirationEngine.evaluate_order_status(sig, 21008.0, fill_bar, is_news_blackout=False)
        self.assertEqual(st_fill, "FILLED")

        # FastAPI X-AI-API-Key verification
        with self.assertRaises(HTTPException) as ctx:
            verify_ai_api_key("wrong-key")
        self.assertEqual(ctx.exception.status_code, 401)
        self.assertEqual(verify_ai_api_key("internal-secret-key"), "internal-secret-key")

    def test_mtf_conflict_resolver_and_strategy_specific_confirmation(self):
        from ..technical.mtf_conflict_resolver import MTFConflictResolver

        # Scenario A: 1D/4H/1H Bullish, 15M Bearish pullback, SSL swept + 5M bullish CHoCH -> COUNTERTREND_PULLBACK (BUY only, +5)
        ssl_swept = LiquidityPool(
            id="LIQ_ASL", name="ASL", pool_type="SSL", price=20950.0,
            upper_bound=20952.0, lower_bound=20948.0, swept=True, reclaimed=True,
            interaction_type="SWEEP_RECLAIM"
        )
        m5_choch = StructuralBreak(
            break_type="CHOCH", direction="BULLISH", broken_level=20965.0,
            breakout_candle_index=10, is_body_close=True, displacement_ratio=1.2, rvol=1.4
        )
        res_a = MTFConflictResolver.resolve(
            timeframe_biases={"1W": "BULLISH", "1D": "BULLISH", "4H": "BULLISH", "1H": "BULLISH", "15M": "BEARISH", "5M": "BULLISH", "1M": "BULLISH"},
            breaks_5m=[m5_choch],
            liquidity_pools=[ssl_swept]
        )
        self.assertEqual(res_a.classification, "COUNTERTREND_PULLBACK")
        self.assertEqual(res_a.permitted_directions, ["BUY"])
        self.assertEqual(res_a.confidence_modifier, 5.0)

        # Scenario B: 1D Bullish, 4H/1H/15M Bearish -> MAJOR_TREND_REVERSAL (SELL only)
        res_b = MTFConflictResolver.resolve(
            timeframe_biases={"1W": "BULLISH", "1D": "BULLISH", "4H": "BEARISH", "1H": "BEARISH", "15M": "BEARISH", "5M": "BEARISH", "1M": "BEARISH"}
        )
        self.assertEqual(res_b.classification, "MAJOR_TREND_REVERSAL")
        self.assertEqual(res_b.permitted_directions, ["SELL"])

        # Insufficient data -> hard block
        res_insuff = MTFConflictResolver.resolve(timeframe_biases={"1D": "BULLISH"})
        self.assertEqual(res_insuff.classification, "INSUFFICIENT_DATA")
        self.assertEqual(res_insuff.permitted_directions, [])

        # Strategy-specific NY ORB confirmation passes cleanly WITHOUT needing an FVG
        orch = StrategyAndSignalOrchestrator()
        orb_cand = CandidateSetup(
            strategy_name="ORB_BREAKOUT", direction="BUY", htf_bias="BULLISH",
            target_liquidity="ORB_EXPANSION_TARGET", entry_zone_high=21010.0, entry_zone_low=20995.0,
            suggested_entry=21000.0, suggested_stop_loss=20975.0, suggested_tp1=21050.0, suggested_tp2=21080.0,
            order_type="BUY_LIMIT", primary_poi_id="ORB_HIGH_BOUNDARY", poi_type="ORB_RETEST"
        )
        aligned = MTFConflictResolver.resolve(
            timeframe_biases={"1W": "BULLISH", "1D": "BULLISH", "4H": "BULLISH", "1H": "BULLISH", "15M": "BULLISH", "5M": "BULLISH", "1M": "BULLISH"}
        )
        session = SessionContext(active_session="NY_OPEN_ORB", is_rth_open=True, time_et="09:50", time_eat="16:50", dst_active=False, orb_high=21000.0, orb_low=20950.0, orb_established=True)
        quote = LiveQuote(symbol="US100", bid=21004.5, ask=21005.5, mid=21005.0, spread=1.0, timestamp_utc=datetime.now(timezone.utc).isoformat())
        bull_5m = [Candle(timestamp=1, open=20995.0, high=21012.0, low=20994.0, close=21010.0, volume=800.0)] * 3
        steps, ok = orch.execute_13_step_confirmation(
            orb_cand, fvg=None, pool=None,
            macro=MacroContextState(vix=16.0, mega_cap_weighted_impulse=20.0, risk_sentiment="RISK_ON"),
            yields=TreasuryYieldsState(tech_duration_pressure="STRONG_TAILWIND"),
            regime=MarketRegime(condition="VOLATILITY_EXPANSION", trend_direction="BULLISH", volatility_tier="NORMAL", preferred_strategy="ORB_BREAKOUT"),
            session=session, live_quote=quote,
            order_flow=OrderFlowState(cumulative_delta_15m=1200.0), rvol=1.45,
            candles_5m=bull_5m, mtf_conflict=aligned
        )
        self.assertTrue(ok)

    def test_market_breadth_and_mega_cap_divergence(self):
        from ..fundamentals.market_breadth import MarketBreadthEngine

        # Scenario: Mag-8 rallies (+2%) while rest of NDX declines (-1.2%) -> MEGA-CAP DIVERGENCE!
        constituents = {}
        for sym in ("NVDA", "MSFT", "AAPL", "AMZN", "META", "AVGO", "GOOGL", "TSLA"):
            constituents[sym] = [105.0, 2.0, 10_000_000, 102.0, 101.0, 100.0, 98.0]
        for i in range(22):
            constituents[f"NDX{i}"] = [95.0, -1.2, 5_000_000, 98.0, 99.0, 100.0, 102.0]
        benchmarks = {
            "NASDAQ:QQQ": [665.0, 0.9, 25_000_000, 662.0, 660.0, 650.0, 640.0],
            "NASDAQ:QQQE": [112.0, -0.6, 1_000_000, 114.0, 115.0, 116.0, 118.0],
            "NASDAQ:SOXX": [144.0, 1.8, 20_000_000, 142.0, 140.0, 138.0, 135.0],
            "CBOE:VXN": [29.5, 4.0, None, None, 25.0, 24.0, 23.0],
        }
        state = MarketBreadthEngine.compute_breadth_state(constituents, benchmarks)
        self.assertEqual(state.constituents_analyzed, 30)
        self.assertEqual(state.mega_cap_participation, "BULLISH")
        self.assertTrue(state.mega_cap_divergence)
        self.assertEqual(state.breadth_assessment, "MIXED")

        # Macro confidence for BUY MUST be penalized when mega-cap divergence + high VXN exist
        macro = MacroContextState(vix=17.0, mega_cap_weighted_impulse=20.0, risk_sentiment="RISK_ON")
        yields = TreasuryYieldsState(tech_duration_pressure="NEUTRAL")
        conf_no_breadth = StrategyAndSignalOrchestrator.compute_macro_confidence("BUY", macro, yields)
        conf_with_div = StrategyAndSignalOrchestrator.compute_macro_confidence("BUY", macro, yields, breadth=state)
        self.assertLess(conf_with_div, conf_no_breadth - 10.0)

    def test_execution_quality_anti_chase_and_net_rr(self):
        from ..signals.execution_quality import ExecutionQualityEngine

        cand = CandidateSetup(
            strategy_name="TREND_CONTINUATION", direction="BUY", htf_bias="BULLISH",
            target_liquidity="PDH", entry_zone_high=25010.0, entry_zone_low=24990.0,
            suggested_entry=25000.0, suggested_stop_loss=24950.0,
            suggested_tp1=25150.0, suggested_tp2=25250.0,
            order_type="BUY_LIMIT", primary_poi_id="FVG_1", poi_type="FVG"
        )
        session = SessionContext(active_session="NY_MORNING", is_rth_open=True, time_et="10:15", time_eat="17:15", dst_active=False)
        regime = MarketRegime(condition="TRENDING", trend_direction="BULLISH", volatility_tier="NORMAL", preferred_strategy="TREND_CONTINUATION")

        # 1. Clean executable limit setup (price 25015, 0.43x ATR away, tight spread)
        q_ok = LiveQuote(symbol="US100", bid=25014.75, ask=25015.25, mid=25015.0, spread=0.50, timestamp_utc=datetime.now(timezone.utc).isoformat())
        audit_ok = ExecutionQualityEngine.evaluate(cand, q_ok, atr_15m=35.0, session=session, regime=regime)
        self.assertEqual(audit_ok.status, "EXECUTABLE")
        self.assertLess(audit_ok.net_rr_tp1, audit_ok.gross_rr_tp1)
        self.assertGreaterEqual(audit_ok.net_rr_tp1, 2.8)
        self.assertGreaterEqual(audit_ok.execution_score, 80.0)

        # 2. Price ran away to 25080 (2.29x ATR > 1.5x) -> EXPIRED (do not chase!)
        q_chased = LiveQuote(symbol="US100", bid=25079.75, ask=25080.25, mid=25080.0, spread=0.50, timestamp_utc=datetime.now(timezone.utc).isoformat())
        audit_exp = ExecutionQualityEngine.evaluate(cand, q_chased, atr_15m=35.0, session=session, regime=regime)
        self.assertEqual(audit_exp.status, "EXPIRED")
        self.assertTrue(any("do not chase" in r.lower() for r in audit_exp.rejection_reasons))

        # 3. Wide abnormal spread (4.0 pts during NY morning) -> REJECTED
        q_wide = LiveQuote(symbol="US100", bid=25013.0, ask=25017.0, mid=25015.0, spread=4.0, timestamp_utc=datetime.now(timezone.utc).isoformat())
        audit_rej = ExecutionQualityEngine.evaluate(cand, q_wide, atr_15m=35.0, session=session, regime=regime)
        self.assertEqual(audit_rej.status, "REJECTED")

    def test_finnhub_headline_sentiment_and_shock_penalty(self):
        from ..fundamentals.finnhub_news_engine import FinnhubNewsEngine
        from ..schemas import FinnhubNewsIntelligence

        bull_h = FinnhubNewsEngine.analyze_headline("NVIDIA beats expectations on surging AI demand and raises outlook", source="Reuters")
        self.assertIsNotNone(bull_h)
        self.assertEqual(bull_h.sentiment, "BULLISH")
        self.assertEqual(bull_h.category, "TECH_MAG8")

        bear_h = FinnhubNewsEngine.analyze_headline("US tariff escalation and missile strike rattle Treasury yields", source="Bloomberg")
        self.assertIsNotNone(bear_h)
        self.assertEqual(bear_h.sentiment, "BEARISH")
        self.assertEqual(bear_h.category, "GEOPOLITICAL_SHOCK")

        # Verify shock + Mag-8 earnings penalize BUY macro confidence
        macro = MacroContextState(vix=17.0, mega_cap_weighted_impulse=15.0, risk_sentiment="RISK_ON")
        yields = TreasuryYieldsState(tech_duration_pressure="NEUTRAL")
        shock_intel = FinnhubNewsIntelligence(
            feed_status="LIVE", sentiment_bias="BEARISH_SHOCK",
            geopolitical_or_shock_risk=True, mag8_earnings_today=True
        )
        c_base = StrategyAndSignalOrchestrator.compute_macro_confidence("BUY", macro, yields)
        c_shock = StrategyAndSignalOrchestrator.compute_macro_confidence("BUY", macro, yields, news_intel=shock_intel)
        self.assertLess(c_shock, c_base - 15.0)

    def test_mtf_unavailable_never_masquerades_as_neutral(self):
        from ..technical.mtf_conflict_resolver import MTFConflictResolver
        ms = MarketStructureEngine()
        self.assertEqual(ms.determine_trend_bias([], []), "UNAVAILABLE")
        self.assertEqual(ms.determine_trend_bias(self.candles[:5], []), "UNAVAILABLE")
        res = MTFConflictResolver.resolve({
            "1W": "NEUTRAL", "1D": "UNAVAILABLE", "4H": "BULLISH",
            "1H": "BULLISH", "15M": "BULLISH", "5M": "BULLISH", "1M": "BULLISH"
        })
        self.assertEqual(res.classification, "INSUFFICIENT_DATA")
        self.assertEqual(res.permitted_directions, [])
        self.assertEqual(res.dominant_bias, "NEUTRAL")

    def test_post_news_4_stage_recovery_state_machine(self):
        from datetime import timedelta
        from ..fundamentals.post_news_recovery import PostNewsRecoveryEngine
        from ..schemas import NewsEvent

        now = datetime.now(timezone.utc)
        ev_time = now - timedelta(minutes=35)
        ev = NewsEvent(
            title="US CPI m/m", currency="USD", impact="HIGH",
            timestamp_utc=ev_time.isoformat(), minutes_to_event=-35, forecast="0.2%", previous="0.2%"
        )
        # Stage 1: Blackout active
        q = LiveQuote(symbol="NQ=F", bid=20100.0, ask=20101.0, mid=20100.5, spread=1.0, timestamp_utc=now.isoformat(), is_stale=False)
        s1 = PostNewsRecoveryEngine.evaluate([ev], True, self.candles, self.candles, q, atr_15m=40.0, now_utc=now)
        self.assertEqual(s1.stage, "STAGE_1_NEWS_BLACKOUT")
        self.assertFalse(s1.trading_permitted)

        # Build pre-news + post-news 5M bars: pre-news 20000, spike 19950..20150, then stable breakout close at 20165
        bars_5m = []
        base_ts = int((ev_time - timedelta(minutes=60)).timestamp())
        for k in range(12):
            bars_5m.append(Candle(timestamp=base_ts + k * 300, open=20000, high=20015, low=19990, close=20005, volume=500))
        ev_ts = int(ev_time.timestamp())
        bars_5m.append(Candle(timestamp=ev_ts, open=20005, high=20150, low=19950, close=20110, volume=3000))
        bars_5m.append(Candle(timestamp=ev_ts + 300, open=20110, high=20140, low=20060, close=20120, volume=1800))
        bars_5m.append(Candle(timestamp=ev_ts + 600, open=20120, high=20145, low=20100, close=20135, volume=1200))
        bars_5m.append(Candle(timestamp=ev_ts + 900, open=20135, high=20170, low=20130, close=20165, volume=1000))

        q_ok = LiveQuote(symbol="NQ=F", bid=20164.5, ask=20165.5, mid=20165.0, spread=1.0, timestamp_utc=now.isoformat(), is_stale=False)
        s4 = PostNewsRecoveryEngine.evaluate([ev], False, self.candles, bars_5m, q_ok, atr_15m=40.0, now_utc=now)
        self.assertEqual(s4.stage, "STAGE_4_CONFIRMED_SIGNAL")
        self.assertEqual(s4.setup_type, "POST_NEWS_BREAKOUT_CONTINUATION")
        self.assertEqual(s4.allowed_directions, ["BUY"])
        self.assertTrue(s4.trading_permitted)

        # Anti-chase test: price spiked 120 pts beyond news high (> 1.25x ATR) -> Stage 3 hold
        q_chase = LiveQuote(symbol="NQ=F", bid=20270.0, ask=20271.0, mid=20270.5, spread=1.0, timestamp_utc=now.isoformat(), is_stale=False)
        s3 = PostNewsRecoveryEngine.evaluate([ev], False, self.candles, bars_5m, q_chase, atr_15m=40.0, now_utc=now)
        self.assertEqual(s3.stage, "STAGE_3_MARKET_REASSESSMENT")
        self.assertFalse(s3.trading_permitted)


    def test_pipeline_integration(self):
        orchestrator = NasdaqEngineOrchestrator()
        overview = orchestrator.run_pipeline(account_equity=25000.0, risk_pct=1.0)
        self.assertEqual(overview.symbol, "US100")
        self.assertEqual(overview.data_quality, "PRIME")
        self.assertIsNotNone(overview.mtf_conflict)
        self.assertIsNotNone(overview.market_breadth)
        self.assertIsNotNone(overview.news_intelligence)
        self.assertEqual(overview.news_intelligence.feed_status, "LIVE")
        self.assertGreater(overview.news_intelligence.headlines_analyzed, 0)
        self.assertGreaterEqual(overview.market_breadth.constituents_analyzed, 25)
        self.assertGreater(overview.market_breadth.vxn, 0.0)
        self.assertIn(overview.mtf_conflict.classification, (
            "ALIGNED", "COUNTERTREND_PULLBACK", "LOWER_TIMEFRAME_REVERSAL", "MAJOR_TREND_REVERSAL", "MIXED"
        ))
        self.assertGreater(overview.current_price, 0.0)
        self.assertIsNotNone(overview.session)
        self.assertIsNotNone(overview.regime)
        self.assertIsNotNone(overview.volume_profile)
        self.assertGreater(overview.volume_profile.poc, 0.0)
        self.assertGreater(overview.yields.us02y, 0.0)
        self.assertGreater(overview.yields.us10y, 0.0)
        self.assertGreater(overview.yields.us30y, 0.0)
        self.assertGreater(overview.macro.vix, 0.0)
        self.assertGreater(overview.macro.dxy, 0.0)
        self.assertNotEqual(overview.macro.rolling_correlation_vix_us100_20, 0.0)
        self.assertIsInstance(overview.calendar_events, list)
        self.assertIsInstance(overview.news_alerts, list)
        self.assertEqual(overview.calendar_feed_status, "LIVE")
        self.assertIsInstance(overview.is_news_blackout, bool)

if __name__ == "__main__":
    unittest.main()
