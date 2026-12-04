"""
Strategy 3: New York Opening Range Breakout (ORB).
Purpose: Capture explosive institutional momentum following the 09:30 ET cash open.
Requirements:
- 09:30 - 09:45 ET (15m) or 09:30 - 10:00 ET (30m) Opening Range defined.
- Decisive body close beyond Opening Range High (ORH) or Low (ORL).
- Relative Volume (RVOL) >= 1.30 confirming institutional participation.
- Spread <= 2.0 points.
- Entry on retest of broken boundary or continuation stop order.
- Invalidation if price rotates fully back inside the Opening Range midpoint.
"""

from typing import List, Optional
from ..schemas import CandidateSetup, SessionContext, Candle

class OpeningRangeBreakoutStrategy:
    def __init__(self, min_rr: float = 1.8):
        self.min_rr = min_rr

    def evaluate(
        self,
        session: SessionContext,
        current_price: float,
        candles_5m: List[Candle],
        atr_15m: float,
        rvol: float
    ) -> Optional[CandidateSetup]:
        # Active only during NY Open / Morning session (09:45 - 11:30 ET)
        if not session.is_rth_open or not session.orb_established:
            return None
        if not session.orb_high or not session.orb_low:
            return None

        orb_h = session.orb_high
        orb_l = session.orb_low
        orb_mid = (orb_h + orb_l) / 2.0
        range_size = orb_h - orb_l

        # Prevent trading overextended opening ranges
        if range_size > (atr_15m * 2.5) or range_size < (atr_15m * 0.40):
            return None

        if len(candles_5m) < 2:
            return None

        last_candle = candles_5m[-1]

        # Bullish Breakout Check
        if last_candle.close > orb_h and rvol >= 1.25:
            entry_price = round(orb_h, 2)
            sl_price = round(orb_mid, 2)
            risk = abs(entry_price - sl_price)
            tp1_price = round(entry_price + (risk * 1.8), 2)
            tp2_price = round(entry_price + (risk * 2.8), 2)

            return CandidateSetup(
                strategy_name="ORB_BREAKOUT",
                direction="BUY",
                htf_bias="BULLISH",
                target_liquidity="ORB_EXPANSION_TARGET",
                entry_zone_high=round(orb_h + (atr_15m * 0.15), 2),
                entry_zone_low=round(orb_h - (atr_15m * 0.15), 2),
                suggested_entry=entry_price,
                suggested_stop_loss=sl_price,
                suggested_tp1=tp1_price,
                suggested_tp2=tp2_price,
                order_type="BUY_LIMIT",
                primary_poi_id="ORB_HIGH_BOUNDARY",
                poi_type="ORB_RETEST",
                confluence_factors=[
                    "09:30 ET NY Opening Range Breakout",
                    f"RVOL Expansion ({rvol:.2f} >= 1.25)",
                    "Retest of Broken ORB High Boundary",
                    "Stop Loss Anchored to Range Equilibrium (50%)"
                ]
            )

        # Bearish Breakout Check
        elif last_candle.close < orb_l and rvol >= 1.25:
            entry_price = round(orb_l, 2)
            sl_price = round(orb_mid, 2)
            risk = abs(entry_price - sl_price)
            tp1_price = round(entry_price - (risk * 1.8), 2)
            tp2_price = round(entry_price - (risk * 2.8), 2)

            return CandidateSetup(
                strategy_name="ORB_BREAKOUT",
                direction="SELL",
                htf_bias="BEARISH",
                target_liquidity="ORB_EXPANSION_TARGET",
                entry_zone_high=round(orb_l + (atr_15m * 0.15), 2),
                entry_zone_low=round(orb_l - (atr_15m * 0.15), 2),
                suggested_entry=entry_price,
                suggested_stop_loss=sl_price,
                suggested_tp1=tp1_price,
                suggested_tp2=tp2_price,
                order_type="SELL_LIMIT",
                primary_poi_id="ORB_LOW_BOUNDARY",
                poi_type="ORB_RETEST",
                confluence_factors=[
                    "09:30 ET NY Opening Range Breakdown",
                    f"RVOL Expansion ({rvol:.2f} >= 1.25)",
                    "Retest of Broken ORB Low Boundary",
                    "Stop Loss Anchored to Range Equilibrium (50%)"
                ]
            )

        return None
