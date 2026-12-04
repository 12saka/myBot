"""
Upgrade 1: Multi-Timeframe (MTF) Conflict Resolver.
Distinguishes temporary countertrend pullbacks from genuine lower-timeframe
or major higher-timeframe reversals across W1, D1, H4, H1, M15, M5, and M1.

Canonical Classifications:
1. ALIGNED
2. COUNTERTREND_PULLBACK
3. LOWER_TIMEFRAME_REVERSAL
4. MAJOR_TREND_REVERSAL
5. MIXED
6. INSUFFICIENT_DATA
"""

from typing import Dict, List, Optional
from ..schemas import MTFConflictState, StructuralBreak, LiquidityPool


class MTFConflictResolver:
    REQUIRED_CORE_TFS = ("1D", "4H", "1H", "15M")

    @classmethod
    def resolve(
        cls,
        timeframe_biases: Dict[str, str],
        breaks_4h: Optional[List[StructuralBreak]] = None,
        breaks_15m: Optional[List[StructuralBreak]] = None,
        breaks_5m: Optional[List[StructuralBreak]] = None,
        liquidity_pools: Optional[List[LiquidityPool]] = None
    ) -> MTFConflictState:
        """
        Deterministically resolves conflicts across 7 timeframes and outputs
        permitted trade directions, recommended strategies, and confidence modifier.
        """
        # 1. INSUFFICIENT_DATA check (explicitly blocks if any core TF is missing or UNAVAILABLE)
        missing = [
            tf for tf in cls.REQUIRED_CORE_TFS
            if tf not in timeframe_biases
            or not timeframe_biases[tf]
            or timeframe_biases[tf] == "UNAVAILABLE"
        ]
        if missing:
            return MTFConflictState(
                classification="INSUFFICIENT_DATA",
                dominant_bias="NEUTRAL",
                timeframe_biases=timeframe_biases,
                permitted_directions=[],
                recommended_strategies=[],
                confidence_modifier=-100.0,
                reasoning=f"Missing or unavailable live candles on core timeframe(s): {', '.join(missing)}. Signal generation blocked."
            )

        b_1w = timeframe_biases.get("1W", "NEUTRAL")
        b_1d = timeframe_biases.get("1D", "NEUTRAL")
        b_4h = timeframe_biases.get("4H", "NEUTRAL")
        b_1h = timeframe_biases.get("1H", "NEUTRAL")
        b_15m = timeframe_biases.get("15M", "NEUTRAL")
        b_5m = timeframe_biases.get("5M", "NEUTRAL")

        breaks_4h = breaks_4h or []
        breaks_15m = breaks_15m or []
        breaks_5m = breaks_5m or []
        liquidity_pools = liquidity_pools or []

        # Helper to check recent closed-candle structural breaks in a given direction
        def has_break(breaks: List[StructuralBreak], direction: str) -> bool:
            return any(b.direction == direction and b.is_body_close for b in breaks)

        # Check for external liquidity sweep reclaims (BSL swept -> BEARISH reversal; SSL swept -> BULLISH reversal)
        bsl_swept = any(p.pool_type in ("BSL", "EQH") and p.interaction_type == "SWEEP_RECLAIM" for p in liquidity_pools)
        ssl_swept = any(p.pool_type in ("SSL", "EQL") and p.interaction_type == "SWEEP_RECLAIM" for p in liquidity_pools)

        # 2. MAJOR_TREND_REVERSAL: 4H + 1H + 15M all align opposite 1D (or 4H structural break opposite 1D)
        if b_1d in ("BULLISH", "BEARISH"):
            opp = "BEARISH" if b_1d == "BULLISH" else "BULLISH"
            opp_dir = "SELL" if opp == "BEARISH" else "BUY"
            if (b_4h == opp and b_1h == opp and b_15m == opp) or (b_4h == opp and has_break(breaks_4h, opp) and b_15m == opp):
                return MTFConflictState(
                    classification="MAJOR_TREND_REVERSAL",
                    dominant_bias=opp,
                    timeframe_biases=timeframe_biases,
                    permitted_directions=[opp_dir],
                    recommended_strategies=["INSTITUTIONAL_REVERSAL", "TREND_CONTINUATION"],
                    confidence_modifier=0.0,
                    reasoning=(
                        f"1D is {b_1d}, but 4H/1H/15M have broken structurally {opp}. "
                        f"Major trend reversal underway — permitting {opp_dir} setups."
                    )
                )

        # Determine Higher-Timeframe anchor (1D + 4H + 1H)
        htf_list = [b_1d, b_4h, b_1h]
        htf_bull = htf_list.count("BULLISH")
        htf_bear = htf_list.count("BEARISH")
        htf_anchor = "BULLISH" if htf_bull >= 2 and htf_bear == 0 else (
            "BEARISH" if htf_bear >= 2 and htf_bull == 0 else "NEUTRAL"
        )

        # 3. ALIGNED: HTF anchor and 15M agree (and 5M is not opposing)
        if htf_anchor in ("BULLISH", "BEARISH") and b_15m == htf_anchor and b_5m != ("BEARISH" if htf_anchor == "BULLISH" else "BULLISH"):
            dir_ok = "BUY" if htf_anchor == "BULLISH" else "SELL"
            strats = ["TREND_CONTINUATION", "ORB_BREAKOUT"]
            if b_1w == htf_anchor and b_1d == htf_anchor:
                strats.append("INSTITUTIONAL_SWING")
            return MTFConflictState(
                classification="ALIGNED",
                dominant_bias=htf_anchor,
                timeframe_biases=timeframe_biases,
                permitted_directions=[dir_ok],
                recommended_strategies=strats,
                confidence_modifier=10.0,
                reasoning=(
                    f"Full multi-timeframe alignment ({htf_anchor}): "
                    f"1D={b_1d}, 4H={b_4h}, 1H={b_1h}, 15M={b_15m}, 5M={b_5m}."
                )
            )

        # 4. COUNTERTREND_PULLBACK: HTF anchor strong, 15M temporarily opposing, 4H intact
        if htf_anchor in ("BULLISH", "BEARISH"):
            opp = "BEARISH" if htf_anchor == "BULLISH" else "BULLISH"
            dir_ok = "BUY" if htf_anchor == "BULLISH" else "SELL"

            if b_15m == opp or b_5m == opp:
                # Check if 5M has already swept liquidity and shifted back in HTF direction (Scenario A!)
                m5_resumed = has_break(breaks_5m, htf_anchor) or b_5m == htf_anchor
                sweep_aligned = (ssl_swept if htf_anchor == "BULLISH" else bsl_swept)

                if m5_resumed and sweep_aligned:
                    return MTFConflictState(
                        classification="COUNTERTREND_PULLBACK",
                        dominant_bias=htf_anchor,
                        timeframe_biases=timeframe_biases,
                        permitted_directions=[dir_ok],
                        recommended_strategies=["TREND_CONTINUATION", "INSTITUTIONAL_REVERSAL"],
                        confidence_modifier=5.0,
                        reasoning=(
                            f"HTF ({htf_anchor}) intact while 15M pulled back ({opp}). "
                            f"5M liquidity sweep + {htf_anchor} CHoCH confirms resumption — permitting {dir_ok} continuation."
                        )
                    )
                return MTFConflictState(
                    classification="COUNTERTREND_PULLBACK",
                    dominant_bias=htf_anchor,
                    timeframe_biases=timeframe_biases,
                    permitted_directions=[dir_ok],
                    recommended_strategies=["TREND_CONTINUATION"],
                    confidence_modifier=0.0,
                    reasoning=(
                        f"HTF ({htf_anchor}) intact with temporary LTF pullback (15M={b_15m}, 5M={b_5m}). "
                        f"Blocking countertrend entries; awaiting Discount/Premium {dir_ok} continuation."
                    )
                )

        # 5. LOWER_TIMEFRAME_REVERSAL: External liquidity sweep + opposing 15M/5M displacement break
        if bsl_swept and (has_break(breaks_15m, "BEARISH") or has_break(breaks_5m, "BEARISH") or b_15m == "BEARISH"):
            return MTFConflictState(
                classification="LOWER_TIMEFRAME_REVERSAL",
                dominant_bias="BEARISH",
                timeframe_biases=timeframe_biases,
                permitted_directions=["SELL"],
                recommended_strategies=["INSTITUTIONAL_REVERSAL"],
                confidence_modifier=0.0,
                reasoning="Buy-side external liquidity swept & reclaimed with bearish 15M/5M shift — permitting SELL reversal."
            )

        if ssl_swept and (has_break(breaks_15m, "BULLISH") or has_break(breaks_5m, "BULLISH") or b_15m == "BULLISH"):
            return MTFConflictState(
                classification="LOWER_TIMEFRAME_REVERSAL",
                dominant_bias="BULLISH",
                timeframe_biases=timeframe_biases,
                permitted_directions=["BUY"],
                recommended_strategies=["INSTITUTIONAL_REVERSAL"],
                confidence_modifier=0.0,
                reasoning="Sell-side external liquidity swept & reclaimed with bullish 15M/5M shift — permitting BUY reversal."
            )

        # 6. MIXED: Conflicting or neutral structure without clear pullback or sweep
        permitted: List[str] = []
        if b_15m == "BULLISH" or b_1h == "BULLISH":
            permitted.append("BUY")
        if b_15m == "BEARISH" or b_1h == "BEARISH":
            permitted.append("SELL")
        if not permitted:
            permitted = ["BUY", "SELL"]

        return MTFConflictState(
            classification="MIXED",
            dominant_bias="NEUTRAL",
            timeframe_biases=timeframe_biases,
            permitted_directions=permitted,
            recommended_strategies=["INSTITUTIONAL_REVERSAL", "ORB_BREAKOUT"],
            confidence_modifier=-15.0,
            reasoning=(
                f"Mixed multi-timeframe structure (1D={b_1d}, 4H={b_4h}, 1H={b_1h}, 15M={b_15m}). "
                f"Confidence penalized (-15 pts); requiring A+ liquidity or ORB confirmation."
            )
        )
