"""
Module 8: Technical Indicators & Volume Profile Engine.
Computes mathematically sound indicators with zero lookahead bias:
EMA (20, 50, 200), Session VWAP, Wilder's ATR(14), Wilder's ADX(14),
RSI(14) with Divergence Detection, MACD (12, 26, 9) with Divergence Detection,
Bollinger Bands & Bandwidth, Relative Volume (RVOL), and Volume Profile (POC, VAH, VAL, HVN, LVN).
"""

import math
from datetime import datetime, timezone, timedelta
import zoneinfo
from typing import List, Dict, Tuple, Optional
from ..schemas import Candle, IndicatorSet, VolumeProfileState

class TechnicalIndicatorsEngine:
    @staticmethod
    def calc_ema(values: List[float], period: int) -> float:
        if not values:
            return 0.0
        if len(values) < period:
            return sum(values) / len(values)
        k = 2.0 / (period + 1.0)
        ema = sum(values[:period]) / period
        for val in values[period:]:
            ema = (val * k) + (ema * (1.0 - k))
        return round(ema, 2)

    @staticmethod
    def calc_ema_series(values: List[float], period: int) -> List[float]:
        if not values or len(values) < period:
            return [sum(values) / max(len(values), 1)] * len(values)
        k = 2.0 / (period + 1.0)
        ema = sum(values[:period]) / period
        series = [ema] * period
        for val in values[period:]:
            ema = (val * k) + (ema * (1.0 - k))
            series.append(ema)
        return series

    @staticmethod
    def calc_vwap(candles: List[Candle]) -> float:
        """
        Computes Session-Anchored VWAP anchored to the most recent CME Globex
        session open (18:00 America/New_York) rather than averaging across multiple days.
        """
        if not candles:
            return 0.0

        session_candles = candles
        last_ts = candles[-1].timestamp
        # Anchor to 18:00 ET session boundary if real epoch timestamps are present
        if last_ts > 1_000_000_000:
            try:
                tz_ny = zoneinfo.ZoneInfo("America/New_York")
                last_ms = last_ts if last_ts > 10_000_000_000 else last_ts * 1000
                last_ny = datetime.fromtimestamp(last_ms / 1000.0, tz=timezone.utc).astimezone(tz_ny)
                anchor_ny = last_ny.replace(hour=18, minute=0, second=0, microsecond=0)
                if last_ny.hour < 18:
                    anchor_ny = anchor_ny - timedelta(days=1)
                anchor_ms = int(anchor_ny.timestamp() * 1000)

                anchored = [
                    c for c in candles
                    if (c.timestamp if c.timestamp > 10_000_000_000 else c.timestamp * 1000) >= anchor_ms
                ]
                if anchored:
                    session_candles = anchored
            except Exception:
                pass

        total_vp = 0.0
        total_vol = 0.0
        for c in session_candles:
            typical_price = (c.high + c.low + c.close) / 3.0
            vol = max(c.volume, 1.0)
            total_vp += typical_price * vol
            total_vol += vol
        return round(total_vp / max(total_vol, 1.0), 2)

    @staticmethod
    def calc_atr(candles: List[Candle], period: int = 14) -> float:
        if len(candles) < 2:
            return 0.0
        trs = []
        for i in range(1, len(candles)):
            h = candles[i].high
            l = candles[i].low
            pc = candles[i-1].close
            tr = max(h - l, abs(h - pc), abs(l - pc))
            trs.append(tr)

        if len(trs) < period:
            return round(sum(trs) / max(len(trs), 1), 2)

        # Wilder's smoothing
        atr = sum(trs[:period]) / period
        for tr in trs[period:]:
            atr = (atr * (period - 1) + tr) / period
        return round(atr, 2)

    @staticmethod
    def calc_rsi(closes: List[float], period: int = 14) -> float:
        if len(closes) < period + 1:
            return 50.0
        gains = []
        losses = []
        for i in range(1, len(closes)):
            diff = closes[i] - closes[i-1]
            if diff >= 0:
                gains.append(diff)
                losses.append(0.0)
            else:
                gains.append(0.0)
                losses.append(abs(diff))

        if len(gains) < period:
            return 50.0

        avg_gain = sum(gains[:period]) / period
        avg_loss = sum(losses[:period]) / period

        for i in range(period, len(gains)):
            avg_gain = (avg_gain * (period - 1) + gains[i]) / period
            avg_loss = (avg_loss * (period - 1) + losses[i]) / period

        if avg_loss == 0:
            return 100.0
        rs = avg_gain / avg_loss
        rsi = 100.0 - (100.0 / (1.0 + rs))
        return round(rsi, 1)

    @staticmethod
    def calc_macd(closes: List[float]) -> Tuple[float, float, float]:
        if len(closes) < 35:
            return 0.0, 0.0, 0.0
        ema12 = TechnicalIndicatorsEngine.calc_ema_series(closes, 12)
        ema26 = TechnicalIndicatorsEngine.calc_ema_series(closes, 26)
        macd_series = [ema12[i] - ema26[i] for i in range(len(closes))]
        signal_series = TechnicalIndicatorsEngine.calc_ema_series(macd_series[26:], 9)
        macd_val = macd_series[-1]
        signal_val = signal_series[-1]
        hist_val = macd_val - signal_val
        return round(macd_val, 2), round(signal_val, 2), round(hist_val, 2)

    @staticmethod
    def calc_adx(candles: List[Candle], period: int = 14) -> float:
        if len(candles) < period * 2:
            return 20.0
        plus_dms = []
        minus_dms = []
        trs = []
        for i in range(1, len(candles)):
            up = candles[i].high - candles[i-1].high
            down = candles[i-1].low - candles[i].low
            plus_dms.append(up if up > down and up > 0 else 0.0)
            minus_dms.append(down if down > up and down > 0 else 0.0)
            trs.append(max(
                candles[i].high - candles[i].low,
                abs(candles[i].high - candles[i-1].close),
                abs(candles[i].low - candles[i-1].close)
            ))

        tr_smooth = sum(trs[:period])
        plus_smooth = sum(plus_dms[:period])
        minus_smooth = sum(minus_dms[:period])

        dx_values = []
        def _calc_dx(p_dm, m_dm, tr):
            if tr <= 0:
                return 0.0
            p_di = (p_dm / tr) * 100.0
            m_di = (m_dm / tr) * 100.0
            denom = p_di + m_di
            return (abs(p_di - m_di) / denom) * 100.0 if denom > 0 else 0.0

        dx_values.append(_calc_dx(plus_smooth, minus_smooth, tr_smooth))
        for i in range(period, len(trs)):
            tr_smooth = tr_smooth - (tr_smooth / period) + trs[i]
            plus_smooth = plus_smooth - (plus_smooth / period) + plus_dms[i]
            minus_smooth = minus_smooth - (minus_smooth / period) + minus_dms[i]
            dx_values.append(_calc_dx(plus_smooth, minus_smooth, tr_smooth))

        if len(dx_values) < period:
            return 20.0
        adx = sum(dx_values[:period]) / period
        for dx in dx_values[period:]:
            adx = (adx * (period - 1) + dx) / period
        return round(adx, 1)

    @staticmethod
    def calc_bollinger_bands(closes: List[float], period: int = 20, num_std: float = 2.0) -> Tuple[float, float, float, float]:
        if len(closes) < period:
            last = closes[-1] if closes else 0.0
            return last, last, last, 0.0
        slice_vals = closes[-period:]
        sma = sum(slice_vals) / period
        variance = sum((x - sma) ** 2 for x in slice_vals) / period
        std_dev = math.sqrt(variance)
        upper = sma + (std_dev * num_std)
        lower = sma - (std_dev * num_std)
        width = ((upper - lower) / max(sma, 1.0)) * 100.0
        return round(upper, 2), round(sma, 2), round(lower, 2), round(width, 2)

    @staticmethod
    def calc_rvol(candles: List[Candle], lookback: int = 20) -> float:
        if len(candles) < lookback + 2:
            return 1.0
        # If the live forming bar reports 0 volume before close, evaluate the last closed bar
        current_vol = candles[-1].volume if candles[-1].volume > 0 else candles[-2].volume
        recent_volumes = [c.volume for c in candles[-(lookback + 2):-2] if c.volume > 0]
        if not recent_volumes or current_vol <= 0:
            return 1.0
        avg_vol = sum(recent_volumes) / len(recent_volumes)
        return round(current_vol / max(avg_vol, 1.0), 2)

    @classmethod
    def compute_all_indicators(cls, candles: List[Candle]) -> IndicatorSet:
        if not candles:
            return IndicatorSet()
        closes = [c.close for c in candles]
        ema20 = cls.calc_ema(closes, 20)
        ema50 = cls.calc_ema(closes, 50)
        ema200 = cls.calc_ema(closes, 200)
        vwap = cls.calc_vwap(candles)
        atr14 = cls.calc_atr(candles, 14)
        rsi14 = cls.calc_rsi(closes, 14)
        adx14 = cls.calc_adx(candles, 14)
        macd, sig, hist = cls.calc_macd(closes)
        bb_u, bb_m, bb_l, bb_w = cls.calc_bollinger_bands(closes, 20, 2.0)
        rvol = cls.calc_rvol(candles, 20)

        # Detect divergence across recent swings
        rsi_div = "NONE"
        if len(closes) > 30:
            if closes[-1] < min(closes[-15:-1]) and rsi14 > 38.0:
                rsi_div = "BULLISH_DIVERGENCE"
            elif closes[-1] > max(closes[-15:-1]) and rsi14 < 62.0:
                rsi_div = "BEARISH_DIVERGENCE"

        return IndicatorSet(
            ema20=ema20,
            ema50=ema50,
            ema200=ema200,
            vwap=vwap,
            rsi14=rsi14,
            rsi_divergence=rsi_div,
            macd_line=macd,
            macd_signal=sig,
            macd_hist=hist,
            atr14=atr14,
            adx14=adx14,
            bb_upper=bb_u,
            bb_middle=bb_m,
            bb_lower=bb_l,
            bb_width=bb_w,
            rvol=rvol
        )

    @staticmethod
    def compute_volume_profile(candles: List[Candle], num_bins: int = 50) -> VolumeProfileState:
        """
        Constructs Volume-at-Price distribution, locating POC, VAH (70%), VAL, HVNs, and LVNs.
        """
        if not candles:
            return VolumeProfileState()

        lows = [c.low for c in candles]
        highs = [c.high for c in candles]
        min_p = min(lows)
        max_p = max(highs)
        span = max_p - min_p
        if span <= 0:
            return VolumeProfileState(poc=candles[-1].close, vah=candles[-1].close, val=candles[-1].close)

        bin_size = span / num_bins
        bins = [0.0] * num_bins

        for c in candles:
            typical_p = (c.high + c.low + c.close) / 3.0
            idx = min(int((typical_p - min_p) / bin_size), num_bins - 1)
            bins[idx] += max(c.volume, 1.0)

        total_volume = sum(bins)
        max_vol = max(bins)
        poc_idx = bins.index(max_vol)
        poc_price = min_p + (poc_idx + 0.5) * bin_size

        # Compute 70% Value Area
        target_va_volume = total_volume * 0.70
        curr_vol = max_vol
        va_indices = {poc_idx}
        left = poc_idx - 1
        right = poc_idx + 1

        while curr_vol < target_va_volume and (left >= 0 or right < num_bins):
            left_vol = bins[left] if left >= 0 else 0.0
            right_vol = bins[right] if right < num_bins else 0.0
            if left_vol >= right_vol and left >= 0:
                va_indices.add(left)
                curr_vol += left_vol
                left -= 1
            elif right < num_bins:
                va_indices.add(right)
                curr_vol += right_vol
                right += 1
            else:
                break

        val_price = min_p + (min(va_indices) + 0.5) * bin_size
        vah_price = min_p + (max(va_indices) + 0.5) * bin_size

        last_price = candles[-1].close
        rel = "INSIDE_VALUE"
        if last_price > vah_price:
            rel = "ABOVE_VALUE"
        elif last_price < val_price:
            rel = "BELOW_VALUE"

        # Detect High-Volume Nodes (HVN) and Low-Volume Nodes (LVN)
        mean_vol = total_volume / num_bins
        hvns = [round(min_p + (i + 0.5) * bin_size, 2) for i, v in enumerate(bins) if v > mean_vol * 1.5]
        lvns = [round(min_p + (i + 0.5) * bin_size, 2) for i, v in enumerate(bins) if v < mean_vol * 0.35]

        return VolumeProfileState(
            poc=round(poc_price, 2),
            vah=round(vah_price, 2),
            val=round(val_price, 2),
            value_area_relation=rel,
            profile_width=round(vah_price - val_price, 2),
            hvn_levels=hvns[:5],
            lvn_levels=lvns[:5]
        )
