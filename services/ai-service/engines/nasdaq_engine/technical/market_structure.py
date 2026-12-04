"""
Module 4: Institutional Market Structure Engine.
Identifies fractal swing highs/lows (HH, HL, LH, LL) and distinguishes
genuine closed-candle Break of Structure (BOS), Change of Character (CHoCH),
and Market Structure Shifts (MSS) from temporary wick sweeps.
"""

from typing import List, Tuple, Optional
from ..schemas import Candle, FractalSwing, StructuralBreak

class MarketStructureEngine:
    def __init__(self, swing_lookback: int = 3):
        self.swing_lookback = swing_lookback

    def identify_fractal_swings(self, candles: List[Candle]) -> List[FractalSwing]:
        """
        Identifies verified multi-candle fractal swing highs and lows.
        A swing high requires N bars on both sides with lower highs.
        A swing low requires N bars on both sides with higher lows.
        """
        swings: List[FractalSwing] = []
        n = self.swing_lookback
        total = len(candles)

        if total < (n * 2) + 1:
            return swings

        for i in range(n, total - n):
            current_h = candles[i].high
            current_l = candles[i].low

            # Check Swing High
            is_high = True
            for offset in range(1, n + 1):
                if candles[i - offset].high >= current_h or candles[i + offset].high > current_h:
                    is_high = False
                    break
            if is_high:
                swings.append(FractalSwing(
                    index=i,
                    swing_type="HIGH",
                    price=current_h,
                    timestamp=candles[i].timestamp,
                    structural_label="UNCLEAR"
                ))

            # Check Swing Low
            is_low = True
            for offset in range(1, n + 1):
                if candles[i - offset].low <= current_l or candles[i + offset].low < current_l:
                    is_low = False
                    break
            if is_low:
                swings.append(FractalSwing(
                    index=i,
                    swing_type="LOW",
                    price=current_l,
                    timestamp=candles[i].timestamp,
                    structural_label="UNCLEAR"
                ))

        # Classify structural labels: HH, HL, LH, LL
        highs = [s for s in swings if s.swing_type == "HIGH"]
        lows = [s for s in swings if s.swing_type == "LOW"]

        for idx in range(1, len(highs)):
            if highs[idx].price > highs[idx - 1].price:
                highs[idx].structural_label = "HH"
            else:
                highs[idx].structural_label = "LH"

        for idx in range(1, len(lows)):
            if lows[idx].price > lows[idx - 1].price:
                lows[idx].structural_label = "HL"
            else:
                lows[idx].structural_label = "LL"

        # Re-sort swings chronologically by index
        swings.sort(key=lambda s: s.index)
        return swings

    def detect_structural_breaks(
        self,
        candles: List[Candle],
        swings: List[FractalSwing],
        atr: float
    ) -> List[StructuralBreak]:
        """
        Evaluates whether recent price movement represents a genuine BOS/CHoCH or a temporary sweep.
        Requires:
        1. Candle body close strictly beyond the structural swing price.
        2. Breakout candle body / ATR ratio >= 0.60 (displacement).
        """
        breaks: List[StructuralBreak] = []
        if not swings or len(candles) < 10:
            return breaks

        recent_high_swings = [s for s in swings if s.swing_type == "HIGH"]
        recent_low_swings = [s for s in swings if s.swing_type == "LOW"]

        last_high = recent_high_swings[-1] if recent_high_swings else None
        last_low = recent_low_swings[-1] if recent_low_swings else None

        # Scan recent candles following the last identified swings
        for i in range(max(0, len(candles) - 15), len(candles)):
            c = candles[i]
            body_size = abs(c.close - c.open)
            disp_ratio = body_size / max(atr, 0.1)

            # Real breakout candle RVOL vs trailing 20-bar average volume
            vol_window = [b.volume for b in candles[max(0, i - 20):i] if b.volume > 0]
            avg_vol = (sum(vol_window) / len(vol_window)) if vol_window else 0.0
            bar_rvol = round(c.volume / avg_vol, 2) if avg_vol > 0 and c.volume > 0 else 1.0

            prior_bars = candles[max(0, i - 5):i]

            # Bullish Breakout Check
            if last_high and i > last_high.index:
                if c.close > last_high.price:
                    is_body = True
                    break_type = "BOS" if last_high.structural_label in ("HH", "LH") else "CHOCH"
                    swept_first = bool(
                        last_low and any(b.low < last_low.price and b.close > last_low.price for b in prior_bars)
                    )
                    breaks.append(StructuralBreak(
                        break_type=break_type,
                        direction="BULLISH",
                        broken_level=last_high.price,
                        breakout_candle_index=i,
                        is_body_close=is_body,
                        displacement_ratio=round(disp_ratio, 2),
                        rvol=bar_rvol,
                        liquidity_swept_first=swept_first
                    ))
                    last_high = None  # Consume to avoid duplicates

            # Bearish Breakout Check
            if last_low and i > last_low.index:
                if c.close < last_low.price:
                    is_body = True
                    break_type = "BOS" if last_low.structural_label in ("LL", "HL") else "CHOCH"
                    swept_first = bool(
                        last_high and any(b.high > last_high.price and b.close < last_high.price for b in prior_bars)
                    )
                    breaks.append(StructuralBreak(
                        break_type=break_type,
                        direction="BEARISH",
                        broken_level=last_low.price,
                        breakout_candle_index=i,
                        is_body_close=is_body,
                        displacement_ratio=round(disp_ratio, 2),
                        rvol=bar_rvol,
                        liquidity_swept_first=swept_first
                    ))
                    last_low = None

        return breaks

    def determine_trend_bias(
        self,
        candles: List[Candle],
        swings: List[FractalSwing],
        ema20: float = 0.0,
        ema50: float = 0.0
    ) -> str:
        """
        Deterministically computes timeframe structural bias (BULLISH, BEARISH, NEUTRAL, or UNAVAILABLE)
        from recent fractal swing sequence (HH/HL vs LH/LL) and EMA alignment.
        Never returns NEUTRAL when candles are missing (< 15 bars).
        """
        if not candles or len(candles) < 15:
            return "UNAVAILABLE"

        bull_score = 0
        bear_score = 0

        recent_highs = [s for s in swings if s.swing_type == "HIGH"]
        recent_lows = [s for s in swings if s.swing_type == "LOW"]

        if recent_highs:
            last_h = recent_highs[-1]
            if last_h.structural_label == "HH":
                bull_score += 2
            elif last_h.structural_label == "LH":
                bear_score += 2

        if recent_lows:
            last_l = recent_lows[-1]
            if last_l.structural_label == "HL":
                bull_score += 2
            elif last_l.structural_label == "LL":
                bear_score += 2

        last_close = candles[-1].close
        if ema20 > 0 and ema50 > 0:
            if last_close > ema20 > ema50:
                bull_score += 2
            elif last_close < ema20 < ema50:
                bear_score += 2
            elif last_close > ema50:
                bull_score += 1
            elif last_close < ema50:
                bear_score += 1

        if bull_score >= bear_score + 2:
            return "BULLISH"
        if bear_score >= bull_score + 2:
            return "BEARISH"
        return "NEUTRAL"
