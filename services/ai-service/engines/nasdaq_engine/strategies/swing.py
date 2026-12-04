"""
Strategy 4: Institutional Swing Trading.
Purpose: Capture larger cyclical and multi-day structural swings lasting several sessions.
Requirements:
- 1W macro trend alignment (52+ weeks).
- 1D institutional structure (60+ days) and 4H primary trend (120+ bars).
- Clean pullback into a 4H or Daily Order Block / FVG.
- Macro environment concordance (Treasury Yields not creating opposing headwinds).
- Volatility-adjusted wider stop loss (4H ATR buffer) to withstand intraday noise.
- Multi-target scaling with minimum 1:2.2 R:R.
"""

from typing import List, Optional
from ..schemas import CandidateSetup, FairValueGap, OrderBlock, LiquidityPool, TreasuryYieldsState

class InstitutionalSwingStrategy:
    def __init__(self, min_rr: float = 2.2):
        self.min_rr = min_rr

    def evaluate(
        self,
        trend_1w: str,
        trend_1d: str,
        current_price: float,
        atr_4h: float,
        obs_4h: List[OrderBlock],
        fvgs_4h: List[FairValueGap],
        periodic_liquidity: List[LiquidityPool],
        yields: TreasuryYieldsState
    ) -> Optional[CandidateSetup]:
        # Requires full weekly and daily concordant trend
        if trend_1w != trend_1d or trend_1w not in ("BULLISH", "BEARISH"):
            return None

        direction = "BUY" if trend_1w == "BULLISH" else "SELL"
        expected_polarity = "BULLISH" if direction == "BUY" else "BEARISH"

        # Check macro duration pressure
        if direction == "BUY" and yields.tech_duration_pressure == "HEAVY_HEADWIND":
            return None
        if direction == "SELL" and yields.tech_duration_pressure == "STRONG_TAILWIND":
            return None

        # Find best 4H POI (OB or FVG)
        poi_entry = None
        poi_sl = None
        poi_id = "4H_HTF_ZONE"
        poi_type = "ORDER_BLOCK"

        # Check for unmitigated 4H Order Block
        for ob in obs_4h:
            if ob.polarity == expected_polarity and not ob.mitigated:
                poi_entry = ob.midpoint
                poi_sl = ob.distal_boundary - (atr_4h * 0.40) if direction == "BUY" else ob.distal_boundary + (atr_4h * 0.40)
                poi_id = ob.id
                poi_type = "ORDER_BLOCK"
                break

        # Check for unmitigated 4H FVG
        if not poi_entry:
            for f in fvgs_4h:
                if f.direction == expected_polarity and not f.mitigated:
                    poi_entry = f.midpoint
                    poi_sl = f.bottom - (atr_4h * 0.40) if direction == "BUY" else f.top + (atr_4h * 0.40)
                    poi_id = f.id
                    poi_type = "FVG"
                    break

        if not poi_entry or not poi_sl:
            return None

        # Enforce realistic predictive limit vs. live market entry geometry
        if direction == "BUY":
            if current_price <= poi_sl:
                return None
            order_type = "BUY_LIMIT" if poi_entry < current_price else "MARKET_BUY"
            if order_type == "MARKET_BUY":
                poi_entry = round(current_price, 2)
        else:
            if current_price >= poi_sl:
                return None
            order_type = "SELL_LIMIT" if poi_entry > current_price else "MARKET_SELL"
            if order_type == "MARKET_SELL":
                poi_entry = round(current_price, 2)

        # Target Previous Week or Month High/Low
        target_pool = None
        target_name = "PWH" if direction == "BUY" else "PWL"
        for p in periodic_liquidity:
            if direction == "BUY" and p.name in ("PWH", "PMH") and p.price > current_price:
                target_pool = p
                break
            elif direction == "SELL" and p.name in ("PWL", "PML") and p.price < current_price:
                target_pool = p
                break

        target_price = round(target_pool.price if target_pool else (
            current_price + (atr_4h * 3.5) if direction == "BUY" else current_price - (atr_4h * 3.5)
        ), 2)

        risk = abs(poi_entry - poi_sl)
        reward = abs(target_price - poi_entry)
        rr = reward / max(risk, 0.1)

        if rr < self.min_rr:
            return None

        return CandidateSetup(
            strategy_name="INSTITUTIONAL_SWING",
            direction=direction,
            htf_bias=trend_1w,
            target_liquidity=target_name,
            entry_zone_high=round(poi_entry + (atr_4h * 0.20), 2),
            entry_zone_low=round(poi_entry - (atr_4h * 0.20), 2),
            suggested_entry=round(poi_entry, 2),
            suggested_stop_loss=round(poi_sl, 2),
            suggested_tp1=target_price,
            suggested_tp2=round(target_price + (atr_4h * 2.0) if direction == "BUY" else target_price - (atr_4h * 2.0), 2),
            order_type=order_type,
            primary_poi_id=poi_id,
            poi_type=poi_type,
            confluence_factors=[
                f"1W ({trend_1w}) & 1D ({trend_1d}) Institutional Trend Concordance",
                "4H Institutional Order Block / Imbalance Retest",
                f"Macro Yield Alignment ({yields.yield_momentum})",
                f"Multi-Session Liquidity Target: {target_name} (1:{rr:.2f} R:R)"
            ]
        )
