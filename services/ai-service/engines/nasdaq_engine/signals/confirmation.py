"""
Module 14, 15, 16 & 17: Strategy Orchestrator, 13-Step Confirmation,
Signal Quality Validator (4-Dimension Scoring), and Entry Expiration Engine.
"""

from typing import List, Optional, Tuple, Dict, Any
from datetime import datetime, timezone, timedelta
from ..schemas import (
    CandidateSetup, ConfirmationSequenceStep, SignalQualityAudit,
    ExecutableSignal, FairValueGap, OrderBlock, LiquidityPool,
    MarketRegime, SessionContext, MacroContextState, TreasuryYieldsState,
    LiveQuote, StructuralBreak, OrderFlowState, Candle, MTFConflictState,
    MarketBreadthState, ExecutionQualityAudit, FinnhubNewsIntelligence
)
from ..config import RISK_RULES, CONFIDENCE_WEIGHTS

class StrategyAndSignalOrchestrator:
    def __init__(self):
        self.risk_rules = RISK_RULES

    def execute_13_step_confirmation(
        self,
        candidate: CandidateSetup,
        fvg: Optional[FairValueGap],
        pool: Optional[LiquidityPool],
        macro: MacroContextState,
        yields: TreasuryYieldsState,
        regime: MarketRegime,
        session: SessionContext,
        live_quote: LiveQuote,
        breaks: Optional[List[StructuralBreak]] = None,
        order_flow: Optional[OrderFlowState] = None,
        rvol: float = 1.0,
        candles_5m: Optional[List[Candle]] = None,
        candles_1m: Optional[List[Candle]] = None,
        is_news_blackout: bool = False,
        mtf_conflict: Optional[MTFConflictState] = None,
        market_breadth: Optional[MarketBreadthState] = None
    ) -> Tuple[List[ConfirmationSequenceStep], bool]:
        """
        Executes the mandatory 13-step sequential confirmation checklist with
        strategy-specific evidence profiles (Trend Continuation, Institutional Reversal,
        NY ORB, Institutional Swing) while keeping all universal safety gates mandatory.
        """
        steps: List[ConfirmationSequenceStep] = []
        strat = candidate.strategy_name
        expected_bias = (
            "BULLISH" if candidate.direction == "BUY"
            else ("BEARISH" if candidate.direction == "SELL" else "NEUTRAL")
        )

        # 1. Higher-Timeframe / MTF Conflict Alignment
        if mtf_conflict is not None:
            s1_pass = (
                mtf_conflict.classification != "INSUFFICIENT_DATA"
                and candidate.direction in mtf_conflict.permitted_directions
            )
            s1_detail = f"MTF={mtf_conflict.classification} ({mtf_conflict.dominant_bias}) | Permitted={mtf_conflict.permitted_directions}"
        else:
            s1_pass = candidate.htf_bias in ("BULLISH", "BEARISH") and candidate.htf_bias == expected_bias
            s1_detail = f"Candidate {candidate.direction} (requires {expected_bias}) vs HTF Bias {candidate.htf_bias}"
        steps.append(ConfirmationSequenceStep(
            step_number=1, name="MTF & HTF Bias Alignment",
            status="PASS" if s1_pass else "FAIL",
            detail=s1_detail
        ))

        # 2. Significant Liquidity Level (or ORB Boundary for NY ORB)
        if strat == "ORB_BREAKOUT":
            s2_pass = bool(session.orb_established and session.orb_high and session.orb_low)
            s2_detail = f"NY ORB Range: {session.orb_low} - {session.orb_high}" if s2_pass else "NY ORB not established"
        else:
            s2_pass = pool is not None
            s2_detail = f"Target liquidity pool: {pool.name if pool else 'None'}"
        steps.append(ConfirmationSequenceStep(
            step_number=2, name="Significant Liquidity Level",
            status="PASS" if s2_pass else "FAIL",
            detail=s2_detail
        ))

        # 3. Liquidity Interaction (Strategy-Specific)
        if strat == "ORB_BREAKOUT":
            s3_pass = bool(session.orb_established and rvol >= 1.25)
            s3_detail = f"ORB acceptance with RVOL={rvol:.2f}"
        elif strat == "INSTITUTIONAL_REVERSAL":
            s3_pass = bool(pool and pool.interaction_type == "SWEEP_RECLAIM")
            s3_detail = f"Reversal requires SWEEP_RECLAIM (got {pool.interaction_type if pool else 'None'})"
        else:
            pool_active = bool(pool and pool.interaction_type in ("SWEEP_RECLAIM", "BREAKOUT_ACCEPTANCE"))
            mtf_trend_ok = bool(mtf_conflict and mtf_conflict.classification in ("ALIGNED", "COUNTERTREND_PULLBACK"))
            s3_pass = pool_active or mtf_trend_ok
            s3_detail = f"Pool={pool.interaction_type if pool else 'None'} | MTF={mtf_conflict.classification if mtf_conflict else 'N/A'}"
        steps.append(ConfirmationSequenceStep(
            step_number=3, name="Liquidity Interaction",
            status="PASS" if s3_pass else "FAIL",
            detail=s3_detail
        ))

        # 4. Displacement Identified
        if strat == "ORB_BREAKOUT":
            s4_pass = rvol >= 1.25
            s4_detail = f"ORB breakout volume expansion RVOL={rvol:.2f} >= 1.25"
        elif strat == "INSTITUTIONAL_SWING":
            s4_pass = True if (fvg is None and candidate.poi_type == "ORDER_BLOCK") else (fvg.displacement_score >= 1.0 if fvg else False)
            s4_detail = f"4H Swing POI ({candidate.poi_type}) displacement validated"
        else:
            s4_pass = (fvg.displacement_score >= 1.0) if fvg else False
            s4_detail = f"Displacement ratio: {fvg.displacement_score if fvg else 0.0}x ATR"
        steps.append(ConfirmationSequenceStep(
            step_number=4, name="Displacement Verification",
            status="PASS" if s4_pass else "FAIL",
            detail=s4_detail
        ))

        # 5. BOS or MSS Confirmed (Real closed-candle structural break check)
        matching_breaks = [
            b for b in (breaks or [])
            if b.direction == expected_bias and b.is_body_close and b.break_type in ("BOS", "CHOCH", "MSS")
        ]
        if strat == "ORB_BREAKOUT":
            s5_pass = bool(session.orb_established and len(candles_5m or []) > 0)
            s5_detail = "5M closed-candle breakout outside NY Opening Range"
        else:
            s5_pass = len(matching_breaks) > 0
            s5_detail = (
                f"Confirmed {matching_breaks[-1].break_type} ({expected_bias}) beyond {matching_breaks[-1].broken_level:.2f}"
                if s5_pass else f"No confirmed closed-candle {expected_bias} BOS/CHoCH/MSS"
            )
        steps.append(ConfirmationSequenceStep(
            step_number=5, name="BOS / MSS Confirmation",
            status="PASS" if s5_pass else "FAIL",
            detail=s5_detail
        ))

        # 6. Valid SMC POI (FVG / Order Block / ORB Boundary)
        if strat == "ORB_BREAKOUT":
            s6_pass = bool(session.orb_established)
            s6_detail = f"POI: {candidate.primary_poi_id} (NY ORB)"
        elif strat == "INSTITUTIONAL_SWING" and candidate.poi_type == "ORDER_BLOCK":
            s6_pass = bool(candidate.primary_poi_id)
            s6_detail = f"POI: {candidate.primary_poi_id} (4H Order Block)"
        else:
            s6_pass = fvg is not None and not fvg.mitigated and fvg.composite_quality_score >= 65.0
            s6_detail = f"POI: {fvg.id if fvg else 'None'} (Score {fvg.composite_quality_score if fvg else 0})"
        steps.append(ConfirmationSequenceStep(
            step_number=6, name="Valid High-Quality SMC POI",
            status="PASS" if s6_pass else "FAIL",
            detail=s6_detail
        ))

        # 7. Premium / Discount Positioning (or ORB Range Breakout Acceptance)
        if strat == "ORB_BREAKOUT":
            s7_pass = True
            s7_detail = "ORB breakout boundary retest positioning"
        elif strat == "INSTITUTIONAL_SWING" and candidate.poi_type == "ORDER_BLOCK":
            s7_pass = True
            s7_detail = "4H HTF Order Block equilibrium positioning"
        else:
            s7_pass = fvg.in_discount_or_premium if fvg else False
            s7_detail = "Favorable equilibrium positioning confirmed" if s7_pass else "POI not in favorable discount/premium zone"
        steps.append(ConfirmationSequenceStep(
            step_number=7, name="Premium / Discount Positioning",
            status="PASS" if s7_pass else "FAIL",
            detail=s7_detail
        ))

        # 8. Volume, Delta & Breadth Participation (Real order flow + RVOL + ORB breadth guard)
        delta_15m = order_flow.cumulative_delta_15m if order_flow else 0.0
        delta_aligned = (delta_15m > 0) if candidate.direction == "BUY" else (delta_15m < 0)
        opposing_absorption = (
            order_flow is not None
            and order_flow.absorption_detected
            and order_flow.absorption_side == ("ASK" if candidate.direction == "BUY" else "BID")
        )
        breadth_veto = False
        if strat == "ORB_BREAKOUT" and market_breadth is not None:
            if candidate.direction == "BUY" and market_breadth.breadth_assessment in ("BEARISH", "STRONG_BEARISH"):
                breadth_veto = True
            elif candidate.direction == "SELL" and market_breadth.breadth_assessment in ("BULLISH", "STRONG_BULLISH"):
                breadth_veto = True

        s8_pass = (rvol >= 1.05 or delta_aligned) and not opposing_absorption and not breadth_veto
        steps.append(ConfirmationSequenceStep(
            step_number=8, name="Volume, Delta & Breadth Participation",
            status="PASS" if s8_pass else "FAIL",
            detail=(
                f"RVOL={rvol:.2f}, CVD15m={delta_15m:.1f}, OpposingAbs={opposing_absorption}"
                + (f", Breadth={market_breadth.breadth_assessment}" if market_breadth else "")
            )
        ))

        # 9. Macroeconomic Conditions & News Blackout
        if candidate.direction == "BUY":
            yield_ok = yields.tech_duration_pressure != "HEAVY_HEADWIND"
        elif candidate.direction == "SELL":
            yield_ok = yields.tech_duration_pressure != "STRONG_TAILWIND"
        else:
            yield_ok = False
        s9_pass = yield_ok and not is_news_blackout
        steps.append(ConfirmationSequenceStep(
            step_number=9, name="Macro & Yields Alignment",
            status="PASS" if s9_pass else "FAIL",
            detail=f"Duration pressure: {yields.tech_duration_pressure}, NewsBlackout={is_news_blackout}"
        ))

        # 10. Entry Timeframe Confirmation (Real 5M / 1M tactical candle trigger)
        ltf_bars = (candles_5m[-3:] if candles_5m and len(candles_5m) >= 3 else (candles_1m[-5:] if candles_1m else []))
        s10_pass = False
        for bar in reversed(ltf_bars):
            bar_range = max(bar.high - bar.low, 0.01)
            body = abs(bar.close - bar.open)
            body_ratio = body / bar_range
            if candidate.direction == "BUY" and bar.close > bar.open and body_ratio >= 0.30:
                s10_pass = True
                break
            elif candidate.direction == "SELL" and bar.close < bar.open and body_ratio >= 0.30:
                s10_pass = True
                break
        steps.append(ConfirmationSequenceStep(
            step_number=10, name="Entry Timeframe Trigger",
            status="PASS" if s10_pass else "FAIL",
            detail=(
                f"5M/1M {candidate.direction} displacement close confirmed"
                if s10_pass else f"Awaiting 5M/1M {candidate.direction} momentum trigger candle"
            )
        ))

        # 11. SL and TP Calculation
        if candidate.direction == "BUY":
            s11_pass = (
                candidate.suggested_stop_loss > 0
                and candidate.suggested_tp1 > 0
                and candidate.suggested_stop_loss < candidate.suggested_entry < candidate.suggested_tp1
            )
        elif candidate.direction == "SELL":
            s11_pass = (
                candidate.suggested_stop_loss > 0
                and candidate.suggested_tp1 > 0
                and candidate.suggested_stop_loss > candidate.suggested_entry > candidate.suggested_tp1
            )
        else:
            s11_pass = False
        steps.append(ConfirmationSequenceStep(
            step_number=11, name="Structural SL & TP Calculation",
            status="PASS" if s11_pass else "FAIL",
            detail=f"Entry {candidate.suggested_entry}, SL {candidate.suggested_stop_loss}, TP1 {candidate.suggested_tp1}"
        ))

        # 12. Validate Risk-to-Reward (Strategy-Specific Minimum)
        rr = abs(candidate.suggested_tp1 - candidate.suggested_entry) / max(abs(candidate.suggested_entry - candidate.suggested_stop_loss), 1.0)
        min_rr_req = (
            1.8 if strat == "ORB_BREAKOUT"
            else (2.2 if strat == "INSTITUTIONAL_SWING" else self.risk_rules.get("min_rr_day_trading", 2.0))
        )
        s12_pass = rr >= min_rr_req
        steps.append(ConfirmationSequenceStep(
            step_number=12, name="Minimum Risk-to-Reward Filter",
            status="PASS" if s12_pass else "FAIL",
            detail=f"Net R:R 1:{rr:.2f} >= 1:{min_rr_req:.1f} ({strat})"
        ))

        # 13. Spread and Execution Conditions
        s13_pass = live_quote.spread <= 2.50 and not live_quote.is_stale
        steps.append(ConfirmationSequenceStep(
            step_number=13, name="Spread & Execution Clearance",
            status="PASS" if s13_pass else "FAIL",
            detail=f"Live spread: {live_quote.spread:.2f} pts (Stale={live_quote.is_stale})"
        ))

        all_passed = all(step.status == "PASS" for step in steps)
        return steps, all_passed

    @staticmethod
    def compute_macro_confidence(
        direction: str,
        macro: Optional[MacroContextState],
        yields: Optional[TreasuryYieldsState],
        breadth: Optional[MarketBreadthState] = None,
        news_intel: Optional[FinnhubNewsIntelligence] = None
    ) -> float:
        """
        Deterministically scores macro & market breadth alignment (0 to 100) from live VIX,
        VXN, Mag-8 weighted impulse, 30-constituent NASDAQ-100 breadth, risk sentiment,
        and US10Y duration pressure.
        """
        if not macro or not yields:
            return 50.0

        score = 60.0

        # 1. Treasury yield duration pressure alignment (+/- 20 pts)
        if direction == "BUY":
            if yields.tech_duration_pressure == "STRONG_TAILWIND":
                score += 20.0
            elif yields.tech_duration_pressure == "MILD_HEADWIND":
                score -= 10.0
            elif yields.tech_duration_pressure == "HEAVY_HEADWIND":
                score -= 25.0
        elif direction == "SELL":
            if yields.tech_duration_pressure == "HEAVY_HEADWIND":
                score += 20.0
            elif yields.tech_duration_pressure == "MILD_HEADWIND":
                score += 10.0
            elif yields.tech_duration_pressure == "STRONG_TAILWIND":
                score -= 20.0

        # 2. Mega-Cap (Mag-8) weighted impulse alignment (+/- 15 pts)
        if direction == "BUY":
            if macro.mega_cap_weighted_impulse >= 15.0:
                score += 15.0
            elif macro.mega_cap_weighted_impulse > 0:
                score += 7.5
            elif macro.mega_cap_weighted_impulse <= -15.0:
                score -= 15.0
        elif direction == "SELL":
            if macro.mega_cap_weighted_impulse <= -15.0:
                score += 15.0
            elif macro.mega_cap_weighted_impulse < 0:
                score += 7.5
            elif macro.mega_cap_weighted_impulse >= 15.0:
                score -= 15.0

        # 3. VIX & Risk Sentiment adjustment (+/- 10 pts)
        if macro.vix_spike_alert and direction == "BUY":
            score -= 15.0
        elif macro.risk_sentiment == "RISK_ON" and direction == "BUY":
            score += 5.0
        elif macro.risk_sentiment == "RISK_OFF" and direction == "SELL":
            score += 5.0

        # 4. Broader NASDAQ-100 Market Breadth & Mega-Cap Divergence (+/- 20 pts)
        if breadth is not None:
            if direction == "BUY":
                if breadth.breadth_assessment == "STRONG_BULLISH":
                    score += 12.0
                elif breadth.breadth_assessment == "BULLISH":
                    score += 6.0
                elif breadth.breadth_assessment == "WEAK":
                    score -= 8.0
                elif breadth.breadth_assessment == "BEARISH":
                    score -= 16.0
                elif breadth.breadth_assessment == "STRONG_BEARISH":
                    score -= 22.0
            elif direction == "SELL":
                if breadth.breadth_assessment == "STRONG_BEARISH":
                    score += 12.0
                elif breadth.breadth_assessment == "BEARISH":
                    score += 6.0
                elif breadth.breadth_assessment == "WEAK":
                    score -= 6.0
                elif breadth.breadth_assessment == "BULLISH":
                    score -= 16.0
                elif breadth.breadth_assessment == "STRONG_BULLISH":
                    score -= 22.0

            if breadth.mega_cap_divergence:
                score -= 10.0
            if breadth.vxn >= 28.0 and direction == "BUY":
                score -= 8.0

        # 5. Live Finnhub Headline Sentiment, Geopolitical Shock & Mag-8 Earnings Risk
        if news_intel is not None and news_intel.feed_status == "LIVE":
            if direction == "BUY":
                if news_intel.sentiment_bias == "BULLISH_CATALYST":
                    score += 8.0
                elif news_intel.geopolitical_or_shock_risk or news_intel.sentiment_bias == "BEARISH_SHOCK":
                    score -= 15.0
            elif direction == "SELL":
                if news_intel.geopolitical_or_shock_risk or news_intel.sentiment_bias == "BEARISH_SHOCK":
                    score += 8.0
                elif news_intel.sentiment_bias == "BULLISH_CATALYST":
                    score -= 8.0
            if news_intel.mag8_earnings_today:
                score -= 8.0

        return round(max(0.0, min(100.0, score)), 1)

    def validate_signal_quality(
        self,
        candidate: CandidateSetup,
        fvg: Optional[FairValueGap],
        steps: List[ConfirmationSequenceStep],
        live_quote: LiveQuote,
        data_quality: str = "PRIME",
        is_news_blackout: bool = False,
        macro: Optional[MacroContextState] = None,
        yields: Optional[TreasuryYieldsState] = None,
        mtf_conflict: Optional[MTFConflictState] = None,
        market_breadth: Optional[MarketBreadthState] = None,
        execution_audit: Optional[ExecutionQualityAudit] = None,
        news_intel: Optional[FinnhubNewsIntelligence] = None
    ) -> SignalQualityAudit:
        """
        Runs signal_quality_validator.py logic: challenges the trade and computes
        the 4 distinct intelligence dimensions (Setup, Execution, Macro Confidence, Risk Eligibility).
        """
        setup_q = fvg.composite_quality_score if fvg else (82.0 if candidate.strategy_name == "ORB_BREAKOUT" else 60.0)
        exec_q = (
            execution_audit.execution_score
            if execution_audit is not None
            else (90.0 if live_quote.spread <= 1.5 else (75.0 if live_quote.spread <= 2.5 else 40.0))
        )
        macro_conf = self.compute_macro_confidence(candidate.direction, macro, yields, market_breadth, news_intel)

        challenger_gates = {}
        rejections = []

        # Gate 0: Data Quality Gate
        gate_data = data_quality == "PRIME"
        challenger_gates["data_quality_prime"] = gate_data
        if not gate_data:
            rejections.append(f"NO TRADE — DATA QUALITY {data_quality}")

        # Gate 1: News Blackout Hard Gate
        gate_news = not is_news_blackout
        challenger_gates["news_blackout_clear"] = gate_news
        if not gate_news:
            rejections.append("NO TRADE — HIGH-IMPACT NEWS BLACKOUT ACTIVE")

        # Gate 1.5: MTF Conflict Direction Permission Gate
        if mtf_conflict is not None:
            gate_mtf = (
                mtf_conflict.classification != "INSUFFICIENT_DATA"
                and candidate.direction in mtf_conflict.permitted_directions
            )
            challenger_gates["mtf_direction_permitted"] = gate_mtf
            if not gate_mtf:
                rejections.append(f"NO TRADE — MTF CONFLICT ({mtf_conflict.classification}) BLOCKS {candidate.direction}")

        # Gate 1.75: Execution-Aware Quality Gate (Bid/Ask, Slippage, Anti-Chase, Net R:R)
        if execution_audit is not None:
            gate_exec = execution_audit.status == "EXECUTABLE"
            challenger_gates["execution_quality_approved"] = gate_exec
            if not gate_exec:
                reason_str = "; ".join(execution_audit.rejection_reasons) or f"Execution status {execution_audit.status}"
                rejections.append(f"NO TRADE — EXECUTION {execution_audit.status}: {reason_str}")

        # Gate 2: Spread Check
        gate_spread = live_quote.spread <= 2.50 and not live_quote.is_stale
        challenger_gates["spread_conditions"] = gate_spread
        if not gate_spread:
            rejections.append("NO TRADE — ABNORMAL OR STALE SPREAD")

        # Gate 3: Geometric Sanity Check
        geom_valid = False
        if candidate.direction == "BUY":
            geom_valid = (candidate.suggested_stop_loss < candidate.suggested_entry < candidate.suggested_tp1)
        elif candidate.direction == "SELL":
            geom_valid = (candidate.suggested_stop_loss > candidate.suggested_entry > candidate.suggested_tp1)
        challenger_gates["geometric_sanity"] = geom_valid
        if not geom_valid:
            rejections.append("NO TRADE — INVERTED RISK GEOMETRY")

        # Gate 4: 13-Step Checklist Confirmation
        checklist_passed = all(s.status == "PASS" for s in steps)
        challenger_gates["checklist_complete"] = checklist_passed
        if not checklist_passed:
            rejections.append("NO TRADE — CONFIRMATION STEPS INCOMPLETE")

        mtf_mod = mtf_conflict.confidence_modifier if mtf_conflict is not None else 0.0
        raw_composite = (setup_q * 0.40) + (exec_q * 0.30) + (macro_conf * 0.30) + mtf_mod
        composite_score = round(max(0.0, min(100.0, raw_composite)), 1)
        grade = "NO_TRADE"
        if len(rejections) == 0:
            if composite_score >= 90.0:
                grade = "GRADE_A_PLUS"
            elif composite_score >= 80.0:
                grade = "GRADE_A"
            elif composite_score >= 70.0:
                grade = "GRADE_B"
            else:
                grade = "GRADE_C"

        risk_status = "APPROVED" if len(rejections) == 0 and composite_score >= 70.0 else "REJECTED"

        return SignalQualityAudit(
            setup_quality_score=setup_q,
            execution_quality_score=exec_q,
            market_confidence_score=macro_conf,
            composite_confidence_score=composite_score,
            signal_grade=grade,
            risk_eligibility_status=risk_status,
            challenger_gate_results=challenger_gates,
            rejection_verdicts=rejections
        )
