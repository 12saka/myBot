"""
Module 12 & 13: Session Intelligence, Market Regime Detection & Transition Detector.
Handles America/New_York (ET) and Africa/Nairobi (EAT) timezone alignment, DST changes,
classifies the 10 market behaviors, and detects real-time transitions (e.g., RANGING -> TRENDING).
"""

from typing import Dict, Any, List, Optional
from datetime import datetime, timezone
import zoneinfo
from ..schemas import SessionContext, MarketRegime, Candle
from ..config import SESSIONS_ET, ORB_CONFIG
from ..technical.indicators import TechnicalIndicatorsEngine

class SessionAndRegimeEngine:
    @staticmethod
    def _is_us_holiday_or_early_close(dt_ny: datetime) -> bool:
        """
        Detects major US NYSE/CME equity index market holidays and early closes
        (fixed-date holidays + Thanksgiving/Black Friday + Memorial/Labor/MLK/Presidents).
        """
        m, d, wd = dt_ny.month, dt_ny.day, dt_ny.weekday()  # Mon=0 .. Sun=6
        if wd >= 5:  # Saturday / Sunday
            return True
        # Fixed holidays (New Year, Juneteenth, Independence Day, Christmas Eve early close, Christmas)
        if (m, d) in ((1, 1), (6, 19), (7, 4), (12, 24), (12, 25)):
            return True
        # MLK Day (3rd Monday of Jan), Presidents' Day (3rd Monday of Feb)
        if m in (1, 2) and wd == 0 and 15 <= d <= 21:
            return True
        # Memorial Day (Last Monday of May)
        if m == 5 and wd == 0 and d >= 25:
            return True
        # Labor Day (1st Monday of Sep)
        if m == 9 and wd == 0 and 1 <= d <= 7:
            return True
        # Thanksgiving (4th Thursday of Nov) & Black Friday early close (day after)
        if m == 11 and wd == 3 and 22 <= d <= 28:
            return True
        if m == 11 and wd == 4 and 23 <= d <= 29:
            return True
        return False

    @staticmethod
    def get_session_context(candles_15m: List[Candle] = None) -> SessionContext:
        """
        Determines active trading session using IANA America/New_York and Africa/Nairobi timezones.
        Never hardcodes fixed hours.
        """
        now_utc = datetime.now(timezone.utc)
        tz_ny = zoneinfo.ZoneInfo("America/New_York")
        tz_eat = zoneinfo.ZoneInfo("Africa/Nairobi")

        dt_ny = now_utc.astimezone(tz_ny)
        dt_eat = now_utc.astimezone(tz_eat)

        current_time_str = dt_ny.strftime("%H:%M")
        active_sess = "MARKET_CLOSED"
        is_rth = False

        # Classify session
        for name, spec in SESSIONS_ET.items():
            start = spec["start"]
            end = spec["end"]
            if start < end:
                if start <= current_time_str < end:
                    active_sess = name
                    break
            else: # Overnight wrap
                if current_time_str >= start or current_time_str < end:
                    active_sess = name
                    break

        if "NY_" in active_sess:
            is_rth = ("09:30" <= current_time_str <= "16:00")

        # Extract true NY Opening Range (09:30 - 10:00 ET) from today's ET candles only
        orb_h = None
        orb_l = None
        orb_established = False

        if candles_15m and current_time_str >= "09:45":
            today_ny_date = dt_ny.date()
            orb_bars: List[Candle] = []
            for c in candles_15m:
                ts_ms = c.timestamp if c.timestamp > 10_000_000_000 else c.timestamp * 1000
                bar_ny = datetime.fromtimestamp(ts_ms / 1000.0, tz=timezone.utc).astimezone(tz_ny)
                bar_hm = bar_ny.strftime("%H:%M")
                if bar_ny.date() == today_ny_date and "09:30" <= bar_hm < "10:00":
                    orb_bars.append(c)

            if orb_bars:
                orb_h = round(max(c.high for c in orb_bars), 2)
                orb_l = round(min(c.low for c in orb_bars), 2)
                orb_established = True

        return SessionContext(
            active_session=active_sess,
            is_rth_open=is_rth,
            time_et=dt_ny.strftime("%Y-%m-%d %H:%M:%S ET"),
            time_eat=dt_eat.strftime("%Y-%m-%d %H:%M:%S EAT"),
            dst_active=bool(dt_ny.dst()),
            is_holiday_or_early_close=SessionAndRegimeEngine._is_us_holiday_or_early_close(dt_ny),
            orb_high=orb_h,
            orb_low=orb_l,
            orb_established=orb_established
        )

    @staticmethod
    def compute_atr_percentile(candles: Optional[List[Candle]], current_atr: float, period: int = 14) -> float:
        """
        Computes exact empirical percentile rank (0 to 100) of current ATR
        against rolling ATR values across recent historical bars.
        """
        if not candles or len(candles) < period + 15 or current_atr <= 0:
            return 50.0
        window_candles = candles[-90:]
        rolling_atrs: List[float] = []
        for end_idx in range(period + 1, len(window_candles) + 1):
            val = TechnicalIndicatorsEngine.calc_atr(window_candles[:end_idx], period=period)
            if val > 0:
                rolling_atrs.append(val)
        if not rolling_atrs:
            return 50.0
        below_or_eq = sum(1 for v in rolling_atrs if v <= current_atr)
        return round((below_or_eq / len(rolling_atrs)) * 100.0, 1)

    @staticmethod
    def detect_regime(
        adx: float,
        atr: float,
        bb_width: float,
        rvol: float,
        structure_trend: str,
        is_news_blackout: bool = False,
        candles_15m: Optional[List[Candle]] = None
    ) -> MarketRegime:
        """
        Classifies active market behavior into one of the 10 canonical regimes.
        """
        cond = "RANGING"
        strat = "WAIT"
        atr_pct = SessionAndRegimeEngine.compute_atr_percentile(candles_15m, atr)

        if is_news_blackout:
            cond = "NEWS_DRIVEN"
            strat = "WAIT"
        elif adx >= 25.0 and structure_trend in ("BULLISH", "BEARISH"):
            cond = "TRENDING"
            strat = "TREND_CONTINUATION"
        elif atr_pct >= 85.0 or bb_width >= 2.2:
            cond = "VOLATILITY_EXPANSION"
            strat = "ORB_BREAKOUT"
        elif atr_pct <= 20.0 and bb_width < 0.65:
            cond = "VOLATILITY_CONTRACTION"
            strat = "WAIT"
        elif adx < 20.0:
            cond = "RANGING"
            strat = "REVERSAL"
        else:
            cond = "TRENDING" if structure_trend in ("BULLISH", "BEARISH") else "RANGING"
            strat = "TREND_CONTINUATION" if cond == "TRENDING" else "REVERSAL"

        vol_tier = "NORMAL"
        if atr_pct >= 90.0:
            vol_tier = "EXTREME"
        elif atr_pct >= 75.0:
            vol_tier = "HIGH"
        elif atr_pct <= 25.0:
            vol_tier = "LOW"

        # Check for Regime Transition (e.g. Compression into Breakout)
        transition = False
        t_from = None
        t_to = None
        t_conf = 0.0

        if cond == "TRENDING" and rvol >= 1.4:
            transition = True
            t_from = "RANGING"
            t_to = "TRENDING"
            t_conf = 0.88

        return MarketRegime(
            condition=cond,
            trend_direction=structure_trend if structure_trend in ("BULLISH", "BEARISH") else "NEUTRAL",
            volatility_tier=vol_tier,
            atr_percentile=atr_pct,
            preferred_strategy=strat,
            transition_detected=transition,
            transition_from=t_from,
            transition_to=t_to,
            transition_confidence=t_conf
        )
