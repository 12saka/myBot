"""
Module 6: Smart Money Concepts (SMC) & Multi-FVG Ranking Engine.
Detects Fair Value Gaps (FVG), scores them 0-100 based on institutional confluences,
solves the multiple aligned FVG problem, and manages Order Blocks, Breakers,
and Dealing Range Premium/Discount.
"""

from typing import List, Optional
from datetime import datetime, timezone
from ..schemas import Candle, FairValueGap, OrderBlock

class SmartMoneyConceptsEngine:
    @staticmethod
    def detect_fair_value_gaps(
        candles: List[Candle],
        timeframe: str,
        atr: float,
        htf_bias: str = "BULLISH"
    ) -> List[FairValueGap]:
        """
        Detects 3-candle Fair Value Gaps (FVG):
        - Bullish FVG: Candle 1 High < Candle 3 Low (imbalance gap)
        - Bearish FVG: Candle 1 Low > Candle 3 High
        """
        fvgs: List[FairValueGap] = []
        if len(candles) < 3:
            return fvgs

        for i in range(2, len(candles)):
            c1 = candles[i - 2]
            c2 = candles[i - 1]  # Displacement candle
            c3 = candles[i]

            # Bullish FVG
            if c3.low > c1.high:
                gap_size = c3.low - c1.high
                # Must be a meaningful gap (> 0.20 * ATR)
                if gap_size >= (atr * 0.20):
                    ce_midpoint = round((c3.low + c1.high) / 2.0, 2)
                    disp_ratio = abs(c2.close - c2.open) / max(atr, 0.1)

                    fvg = FairValueGap(
                        id=f"FVG_BULL_{timeframe}_{i}",
                        timeframe=timeframe,
                        direction="BULLISH",
                        top=round(c3.low, 2),
                        bottom=round(c1.high, 2),
                        midpoint=ce_midpoint,
                        size_points=round(gap_size, 2),
                        candle_index=i - 1,
                        created_at_utc=c2.datetime_utc or datetime.now(timezone.utc).isoformat(),
                        mitigated=False,
                        displacement_score=round(disp_ratio, 2),
                        htf_alignment=(htf_bias == "BULLISH")
                    )
                    fvgs.append(fvg)

            # Bearish FVG
            elif c3.high < c1.low:
                gap_size = c1.low - c3.high
                if gap_size >= (atr * 0.20):
                    ce_midpoint = round((c1.low + c3.high) / 2.0, 2)
                    disp_ratio = abs(c2.close - c2.open) / max(atr, 0.1)

                    fvg = FairValueGap(
                        id=f"FVG_BEAR_{timeframe}_{i}",
                        timeframe=timeframe,
                        direction="BEARISH",
                        top=round(c1.low, 2),
                        bottom=round(c3.high, 2),
                        midpoint=ce_midpoint,
                        size_points=round(gap_size, 2),
                        candle_index=i - 1,
                        created_at_utc=c2.datetime_utc or datetime.now(timezone.utc).isoformat(),
                        mitigated=False,
                        displacement_score=round(disp_ratio, 2),
                        htf_alignment=(htf_bias == "BEARISH")
                    )
                    fvgs.append(fvg)

        # Update mitigation status from subsequent candles
        for fvg in fvgs:
            for k in range(fvg.candle_index + 2, len(candles)):
                bar = candles[k]
                if fvg.direction == "BULLISH":
                    if bar.low <= fvg.midpoint:
                        fvg.mitigated = True
                        fvg.mitigation_pct = 100.0 if bar.low <= fvg.bottom else 50.0
                        break
                elif fvg.direction == "BEARISH":
                    if bar.high >= fvg.midpoint:
                        fvg.mitigated = True
                        fvg.mitigation_pct = 100.0 if bar.high >= fvg.top else 50.0
                        break

        return fvgs

    @staticmethod
    def score_and_rank_fvgs(
        fvgs: List[FairValueGap],
        dealing_range_high: float,
        dealing_range_low: float,
        current_price: float,
        obs: Optional[List[OrderBlock]] = None
    ) -> List[FairValueGap]:
        """
        Calculates a 0-100 composite quality score for each FVG and ranks them.
        Solves the multiple aligned FVG problem by prioritizing highest structural confluence.
        """
        equilibrium = (dealing_range_high + dealing_range_low) / 2.0

        for fvg in fvgs:
            score = 0.0

            # 1. Timeframe Weight (Max 20)
            tf_weights = {"4H": 20.0, "1H": 16.0, "15M": 12.0, "5M": 8.0, "1M": 5.0}
            score += tf_weights.get(fvg.timeframe, 10.0)

            # 2. HTF Trend Alignment (Max 20)
            if fvg.htf_alignment:
                score += 20.0

            # 3. Displacement Strength (Max 15)
            if fvg.displacement_score >= 1.5:
                score += 15.0
            elif fvg.displacement_score >= 1.0:
                score += 10.0

            # 4. Freshness / Unmitigated Status (Max 15)
            if not fvg.mitigated:
                score += 15.0
            elif fvg.mitigation_pct <= 50.0:
                score += 5.0

            # 5. Overlaps Order Block (Max 10)
            if obs:
                for ob in obs:
                    if (
                        fvg.direction == ob.polarity
                        and fvg.bottom <= ob.high
                        and fvg.top >= ob.low
                    ):
                        fvg.overlaps_order_block = True
                        score += 10.0
                        break

            # 6. Premium vs. Discount Positioning (Max 10)
            fvg.in_discount_or_premium = False
            if fvg.direction == "BULLISH" and fvg.midpoint < equilibrium:
                fvg.in_discount_or_premium = True
                score += 10.0
            elif fvg.direction == "BEARISH" and fvg.midpoint > equilibrium:
                fvg.in_discount_or_premium = True
                score += 10.0

            # 7. Proximity & Context (Max 10)
            dist_pts = abs(current_price - fvg.midpoint)
            if dist_pts <= 150.0:
                score += 10.0
            elif dist_pts <= 300.0:
                score += 6.0

            fvg.composite_quality_score = round(min(score, 100.0), 1)

        # Sort candidate FVGs by composite quality descending
        ranked = sorted(fvgs, key=lambda f: (not f.mitigated, f.composite_quality_score), reverse=True)
        return ranked

    @staticmethod
    def detect_order_blocks(
        candles: List[Candle],
        timeframe: str,
        atr: float
    ) -> List[OrderBlock]:
        """
        Identifies Order Blocks: The final opposing candle prior to a strong displacement leg.
        """
        obs: List[OrderBlock] = []
        if len(candles) < 5:
            return obs

        start_idx = max(0, len(candles) - 40)
        for i in range(start_idx, len(candles) - 2):
            c_ob = candles[i]
            c_disp1 = candles[i + 1]
            c_disp2 = candles[i + 2]

            ob: Optional[OrderBlock] = None

            # Bullish OB: Bearish candle followed by strong bullish displacement
            if c_ob.close < c_ob.open:
                expansion = (c_disp2.close - c_ob.high)
                if expansion >= (atr * 1.1) and c_disp1.close > c_ob.high:
                    disp_mult = expansion / max(atr, 0.1)
                    created_fvg = (c_disp2.low > c_ob.high)
                    ob = OrderBlock(
                        id=f"OB_BULL_{timeframe}_{i}",
                        timeframe=timeframe,
                        polarity="BULLISH",
                        ob_type="ORDER_BLOCK",
                        high=round(c_ob.high, 2),
                        low=round(c_ob.low, 2),
                        proximal_boundary=round(c_ob.high, 2),
                        distal_boundary=round(c_ob.low, 2),
                        midpoint=round((c_ob.high + c_ob.low) / 2.0, 2),
                        caused_bos=True,
                        created_fvg=created_fvg,
                        prior_sweep_confirmed=False,
                        quality_score=round(min(100.0, 55.0 + min(25.0, disp_mult * 10.0) + (15.0 if created_fvg else 0.0)), 1),
                        mitigated=False,
                        grade="GRADE_A"
                    )

            # Bearish OB: Bullish candle followed by strong bearish displacement
            elif c_ob.close > c_ob.open:
                expansion = (c_ob.low - c_disp2.close)
                if expansion >= (atr * 1.1) and c_disp1.close < c_ob.low:
                    disp_mult = expansion / max(atr, 0.1)
                    created_fvg = (c_disp2.high < c_ob.low)
                    ob = OrderBlock(
                        id=f"OB_BEAR_{timeframe}_{i}",
                        timeframe=timeframe,
                        polarity="BEARISH",
                        ob_type="ORDER_BLOCK",
                        high=round(c_ob.high, 2),
                        low=round(c_ob.low, 2),
                        proximal_boundary=round(c_ob.low, 2),
                        distal_boundary=round(c_ob.high, 2),
                        midpoint=round((c_ob.high + c_ob.low) / 2.0, 2),
                        caused_bos=True,
                        created_fvg=created_fvg,
                        prior_sweep_confirmed=False,
                        quality_score=round(min(100.0, 55.0 + min(25.0, disp_mult * 10.0) + (15.0 if created_fvg else 0.0)), 1),
                        mitigated=False,
                        grade="GRADE_A"
                    )

            if ob is None:
                continue

            # Scan subsequent candles for mitigation or Breaker Block polarity flip
            for k in range(i + 3, len(candles)):
                bar = candles[k]
                if ob.polarity == "BULLISH":
                    if bar.close < ob.distal_boundary:
                        # Closed strictly below bullish OB -> flips into Bearish Breaker Block
                        ob.ob_type = "BREAKER_BLOCK"
                        ob.polarity = "BEARISH"
                        ob.proximal_boundary = ob.low
                        ob.distal_boundary = ob.high
                        ob.mitigated = False
                        ob.quality_score = round(max(60.0, ob.quality_score - 5.0), 1)
                        break
                    elif bar.low <= ob.midpoint:
                        ob.mitigated = True
                elif ob.polarity == "BEARISH":
                    if bar.close > ob.distal_boundary:
                        # Closed strictly above bearish OB -> flips into Bullish Breaker Block
                        ob.ob_type = "BREAKER_BLOCK"
                        ob.polarity = "BULLISH"
                        ob.proximal_boundary = ob.high
                        ob.distal_boundary = ob.low
                        ob.mitigated = False
                        ob.quality_score = round(max(60.0, ob.quality_score - 5.0), 1)
                        break
                    elif bar.high >= ob.midpoint:
                        ob.mitigated = True

            # Assign deterministic grade based on quality_score and mitigation
            if ob.mitigated:
                ob.quality_score = round(max(30.0, ob.quality_score - 25.0), 1)
            if ob.quality_score >= 90.0:
                ob.grade = "GRADE_A_PLUS"
            elif ob.quality_score >= 78.0:
                ob.grade = "GRADE_A"
            elif ob.quality_score >= 65.0:
                ob.grade = "GRADE_B"
            else:
                ob.grade = "INVALID"

            obs.append(ob)

        # Rank unmitigated highest-quality Order Blocks / Breakers first
        obs.sort(key=lambda o: (not o.mitigated, o.quality_score), reverse=True)
        return obs
