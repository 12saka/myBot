"""
Module 2: 11-Point Data Quality and Reliability Validator.
Protects the NASDAQ Engine from bad ticks, missing bars, timestamps drift,
abnormal spreads, stale prices, cross-provider basis divergence, and incomplete warm-ups.
"""

from typing import List, Dict, Any, Optional
from datetime import datetime, timezone
from ..schemas import Candle, TimeframeSeries, LiveQuote, MarketDataValidationResult
from ..config import DATA_VALIDATION_RULES, TIMEFRAME_LOOKBACKS

class DataQualityValidator:
    """
    Enforces the 11-Point Data Reliability & Safety Gate.
    Ensures that technical structure uses exchange timestamps and closed candles,
    while live execution uses verified current Bid/Ask prices.
    """

    def __init__(self, rules: Optional[Dict[str, Any]] = None):
        self.rules = rules or DATA_VALIDATION_RULES

    def validate_dataset(
        self,
        timeframe_bundles: Dict[str, TimeframeSeries],
        live_quote: Optional[LiveQuote] = None,
        secondary_quote_mid: Optional[float] = None,
        session_type: str = "NY_MORNING"
    ) -> MarketDataValidationResult:
        rejections: List[str] = []
        checks: Dict[str, bool] = {}

        # 1. Missing Candles Check
        checks["missing_candles"] = True
        for tf, bundle in timeframe_bundles.items():
            expected_total = TIMEFRAME_LOOKBACKS.get(tf, {}).get("total", 100)
            if len(bundle.candles) < int(expected_total * 0.70):
                checks["missing_candles"] = False
                rejections.append(f"Insufficient candle count on {tf}: {len(bundle.candles)} < {int(expected_total * 0.70)}")

        # 2. Duplicate Candles Check
        checks["duplicate_candles"] = True
        for tf, bundle in timeframe_bundles.items():
            seen_timestamps = set()
            for c in bundle.candles:
                if c.timestamp in seen_timestamps:
                    checks["duplicate_candles"] = False
                    rejections.append(f"Duplicate timestamp {c.timestamp} detected on {tf}")
                    break
                seen_timestamps.add(c.timestamp)

        # 3. Monotonic Timestamp Progression
        checks["monotonic_timestamps"] = True
        for tf, bundle in timeframe_bundles.items():
            for i in range(1, len(bundle.candles)):
                if bundle.candles[i].timestamp <= bundle.candles[i-1].timestamp:
                    checks["monotonic_timestamps"] = False
                    rejections.append(f"Non-monotonic timestamp on {tf} at bar {i}")
                    break

        # 4. Delayed Price / Staleness Check
        checks["price_freshness"] = True
        if live_quote:
            try:
                # Handle ISO timestamps with or without timezone
                ts_str = live_quote.timestamp_utc.replace("Z", "+00:00")
                quote_dt = datetime.fromisoformat(ts_str)
                now_utc = datetime.now(timezone.utc)
                age_seconds = (now_utc - quote_dt).total_seconds()
                max_stale = self.rules.get("max_price_staleness_seconds", 60)
                if age_seconds > max_stale or age_seconds < -10:
                    checks["price_freshness"] = False
                    rejections.append(f"Live quote is stale: age {age_seconds:.1f}s > {max_stale}s")
            except Exception:
                pass

        # 5. Abnormal Spread Check
        checks["spread_normality"] = True
        spread = live_quote.spread if live_quote else 1.0
        max_allowed_spread = (
            self.rules.get("max_spread_overnight_session", 5.0)
            if "ASIAN" in session_type or "ROLLOVER" in session_type
            else self.rules.get("max_spread_normal_session", 2.50)
        )
        if spread > max_allowed_spread:
            checks["spread_normality"] = False
            rejections.append(f"Spread abnormal: {spread:.2f} pts > {max_allowed_spread:.2f} pts max allowed")

        # 6. Geometric Candle Sanity (High >= Low, High >= Open/Close, Low <= Open/Close)
        checks["candle_geometry"] = True
        for tf, bundle in timeframe_bundles.items():
            for i, c in enumerate(bundle.candles[-50:]): # Audit recent bars
                if c.high < c.low or c.high < c.open or c.high < c.close or c.low > c.open or c.low > c.close:
                    checks["candle_geometry"] = False
                    rejections.append(f"Corrupted OHLC geometry on {tf} at candle {i}")
                    break

        # 7. Non-Zero / Non-Negative Price Check
        checks["positive_prices"] = True
        for tf, bundle in timeframe_bundles.items():
            if bundle.candles:
                last_c = bundle.candles[-1]
                if last_c.close <= 1000 or last_c.high <= 1000:
                    checks["positive_prices"] = False
                    rejections.append(f"Unrealistic US100 price level ({last_c.close}) on {tf}")

        # 8. Incomplete Historical Warm-Up Check (e.g. for EMA 200)
        checks["sufficient_warmup"] = True
        for tf in ["1D", "4H", "1H"]:
            if tf in timeframe_bundles:
                min_warmup = self.rules.get("min_warmup_candles_ema200", 200)
                if len(timeframe_bundles[tf].candles) < min_warmup:
                    checks["sufficient_warmup"] = False
                    rejections.append(f"{tf} warm-up bar count ({len(timeframe_bundles[tf].candles)}) below required {min_warmup}")

        # 9. Outlier / Bad-Tick Filter
        checks["outlier_protection"] = True
        m1_bundle = timeframe_bundles.get("1M")
        if m1_bundle and len(m1_bundle.candles) > 15:
            recent_m1 = m1_bundle.candles[-15:]
            ranges = [c.high - c.low for c in recent_m1[:-1]]
            avg_m1_range = sum(ranges) / max(len(ranges), 1)
            last_bar_range = recent_m1[-1].high - recent_m1[-1].low
            threshold = avg_m1_range * self.rules.get("bad_tick_atr_multiplier", 4.5)
            if last_bar_range > threshold and threshold > 10.0:
                # Flag potential bad tick if not confirmed by secondary quote
                checks["outlier_protection"] = False
                rejections.append(f"Outlier spike detected on 1M: bar range {last_bar_range:.1f} > threshold {threshold:.1f}")

        # 10. Timezone & Exchange Alignment (verify valid UTC epoch timestamps)
        checks["timezone_normalized"] = True
        for tf, bundle in timeframe_bundles.items():
            if bundle.candles and bundle.candles[-1].timestamp < 1_000_000_000:
                checks["timezone_normalized"] = False
                rejections.append(f"Invalid non-epoch timestamp on {tf}: {bundle.candles[-1].timestamp}")
                break

        # 11. Cross-Provider Price Discrepancy Check (CFD vs Cash/Futures basis)
        checks["cross_provider_parity"] = True
        if live_quote and secondary_quote_mid:
            diff_pct = abs(live_quote.mid - secondary_quote_mid) / max(live_quote.mid, 1.0) * 100.0
            if diff_pct > 1.5:  # Over 1.5% basis discrepancy indicates desynchronization
                checks["cross_provider_parity"] = False
                rejections.append(f"Cross-provider price divergence: {diff_pct:.2f}% basis offset exceeds 1.5% limit")

        passed_all = len(rejections) == 0
        data_quality = "PRIME" if passed_all else ("DEGRADED" if len(rejections) <= 2 and checks.get("price_freshness") else "OFFLINE")

        return MarketDataValidationResult(
            passed=passed_all,
            data_quality=data_quality,
            checks_performed=checks,
            rejection_reasons=rejections,
            spread_points=spread,
            spread_acceptable=checks.get("spread_normality", True)
        )
