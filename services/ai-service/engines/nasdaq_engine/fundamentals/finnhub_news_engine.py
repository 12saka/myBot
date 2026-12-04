"""
Live Finnhub Market News, Geopolitical Shock & Mag-8 Earnings Intelligence Engine.
Connects directly to Finnhub REST API (/api/v1/news and /api/v1/calendar/earnings)
using FINNHUB_API_KEY from environment/.env. Zero dummy/synthetic fallback headlines.
"""

import os
import json
import urllib.request
from pathlib import Path
from datetime import datetime, timezone, timedelta
from typing import List, Tuple, Optional, Dict, Any
from ..schemas import (
    FinnhubNewsIntelligence, NewsHeadlineItem, EarningsRiskEvent, NewsAlert
)

WATCHED_EARNINGS_SYMBOLS = {
    "NVDA", "MSFT", "AAPL", "AMZN", "META", "AVGO", "GOOGL", "TSLA",
    "AMD", "QCOM", "ASML", "MU", "AMAT", "LRCX"
}
MAG8_SET = {"NVDA", "MSFT", "AAPL", "AMZN", "META", "AVGO", "GOOGL", "TSLA"}

NASDAQ_RELEVANCE_KEYWORDS = {
    "FED_MACRO": (
        "fed", "powell", "fomc", "cpi", "inflation", "treasury", "yield", "rate cut",
        "rate hike", "payroll", "jobs", "recession", "gdp", "pce", "ppi", "central bank"
    ),
    "TECH_MAG8": (
        "nasdaq", "nvidia", "nvda", "microsoft", "msft", "apple", "aapl", "amazon", "amzn",
        "meta", "alphabet", "google", "googl", "tesla", "tsla", "broadcom", "avgo",
        "semiconductor", "chip", "ai ", "artificial intelligence", "tech stocks", "big tech"
    ),
    "GEOPOLITICAL_SHOCK": (
        "attack", "war", "missile", "strike", "iran", "tariff", "sanction", "export ban",
        "embargo", "oil spike", "escalation", "conflict", "shutdown"
    ),
    "EARNINGS": ("earnings", "guidance", "revenue", "eps", "quarterly results", "outlook")
}

BULLISH_TERMS = (
    "rate cut", "dovish", "cooling inflation", "beats", "beat expectations", "surge", "rally",
    "deal possible", "ceasefire", "de-escalation", "upgrade", "strong guidance", "raises outlook",
    "ai demand", "record revenue", "stimulus", "rebound", "breakthrough", "gains"
)

BEARISH_TERMS = (
    "rate hike", "hawkish", "hot inflation", "yields surge", "attack", "war", "missile",
    "tariff", "sanction", "export ban", "misses", "missed", "cuts guidance", "lowers outlook",
    "downgrade", "recession", "sell-off", "selloff", "crash", "plunge", "tumble", "slump",
    "antitrust", "probe", "lawsuit", "warning", "escalation", "layoffs"
)


class FinnhubNewsEngine:
    def __init__(self, api_key: Optional[str] = None):
        self._api_key = api_key or self._resolve_api_key()
        self._headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            "Accept": "application/json"
        }

    @staticmethod
    def _resolve_api_key() -> str:
        key = os.getenv("FINNHUB_API_KEY", "").strip()
        if key:
            return key
        # Check repo root .env if not exported in process environment
        try:
            repo_root = Path(__file__).resolve().parents[4]
            for env_path in (repo_root / ".env", Path.cwd() / ".env"):
                if env_path.is_file():
                    with open(env_path, "r", encoding="utf-8", errors="ignore") as f:
                        for line in f:
                            s = line.strip()
                            if s.startswith("FINNHUB_API_KEY="):
                                val = s.split("=", 1)[1].strip().strip('"').strip("'")
                                if val:
                                    return val
        except Exception:
            pass
        return ""

    @staticmethod
    def analyze_headline(
        headline: str,
        summary: str = "",
        source: str = "",
        published_ts: int = 0,
        url: Optional[str] = None
    ) -> Optional[NewsHeadlineItem]:
        """
        Deterministically scores a live news headline for NASDAQ-100 relevance,
        category, and bullish/bearish directional impact (-100 to +100).
        Returns None if unrelated to NASDAQ/macro/tech/geopolitics.
        """
        text = f"{headline} {summary}".lower()

        matched_category = None
        for cat in ("GEOPOLITICAL_SHOCK", "FED_MACRO", "TECH_MAG8", "EARNINGS"):
            if any(k in text for k in NASDAQ_RELEVANCE_KEYWORDS[cat]):
                matched_category = cat
                break

        if not matched_category:
            return None

        bull_hits = sum(1 for t in BULLISH_TERMS if t in text)
        bear_hits = sum(1 for t in BEARISH_TERMS if t in text)

        # Geopolitical shocks carry extra negative weight for high-beta tech duration
        if matched_category == "GEOPOLITICAL_SHOCK" and bear_hits > bull_hits:
            bear_hits += 1

        raw_score = (bull_hits - bear_hits) * 35.0
        impact_score = round(max(-100.0, min(100.0, raw_score)), 1)

        if impact_score >= 20.0:
            sentiment = "BULLISH"
        elif impact_score <= -20.0:
            sentiment = "BEARISH"
        else:
            sentiment = "NEUTRAL"

        related = [sym for sym in MAG8_SET if sym.lower() in text]
        pub_utc = (
            datetime.fromtimestamp(published_ts, tz=timezone.utc).isoformat()
            if published_ts > 0
            else datetime.now(timezone.utc).isoformat()
        )

        return NewsHeadlineItem(
            headline=headline.strip(),
            source=source.strip() or "Finnhub",
            published_at_utc=pub_utc,
            url=url,
            related_symbols=related,
            sentiment=sentiment,
            impact_score=impact_score,
            category=matched_category
        )

    def fetch_live_news_intelligence(self) -> Tuple[FinnhubNewsIntelligence, List[NewsAlert]]:
        """
        Fetches real-time Finnhub general market news + 7-day Mag-8/Semi earnings calendar.
        Returns (FinnhubNewsIntelligence, extra_news_alerts). Never fabricates headlines.
        """
        alerts: List[NewsAlert] = []
        if not self._api_key:
            return FinnhubNewsIntelligence(
                feed_status="NO_API_KEY",
                summary="FINNHUB_API_KEY not configured — live headline sentiment & Mag-8 earnings inactive."
            ), alerts

        now_utc = datetime.now(timezone.utc)
        cutoff_epoch = int((now_utc - timedelta(hours=18)).timestamp())

        # 1. Fetch Live General Market News
        raw_news: List[Dict[str, Any]] = []
        try:
            url_news = f"https://finnhub.io/api/v1/news?category=general&token={self._api_key}"
            req = urllib.request.Request(url_news, headers=self._headers)
            with urllib.request.urlopen(req, timeout=7) as res:
                raw_news = json.loads(res.read().decode("utf-8"))
        except Exception as exc:
            return FinnhubNewsIntelligence(
                feed_status="OFFLINE",
                summary=f"Finnhub news API unreachable: {exc}"
            ), alerts

        analyzed_items: List[NewsHeadlineItem] = []
        shock_count = 0
        for item in raw_news:
            ts = int(item.get("datetime") or 0)
            if ts > 0 and ts < cutoff_epoch:
                continue
            scored = self.analyze_headline(
                headline=item.get("headline", ""),
                summary=item.get("summary", ""),
                source=item.get("source", ""),
                published_ts=ts,
                url=item.get("url")
            )
            if scored is not None:
                analyzed_items.append(scored)
                if scored.category == "GEOPOLITICAL_SHOCK" and scored.sentiment == "BEARISH":
                    shock_count += 1

        # 2. Fetch Live 7-Day Earnings Calendar for Mag-8 & Major Semiconductors
        today_str = now_utc.date().isoformat()
        end_str = (now_utc.date() + timedelta(days=7)).isoformat()
        upcoming_earnings: List[EarningsRiskEvent] = []
        mag8_today = False

        try:
            url_earn = f"https://finnhub.io/api/v1/calendar/earnings?from={today_str}&to={end_str}&token={self._api_key}"
            req_e = urllib.request.Request(url_earn, headers=self._headers)
            with urllib.request.urlopen(req_e, timeout=7) as res:
                cal = json.loads(res.read().decode("utf-8")).get("earningsCalendar", [])
                for row in cal:
                    sym = str(row.get("symbol") or "").upper()
                    if sym in WATCHED_EARNINGS_SYMBOLS:
                        ev_date = str(row.get("date") or "")
                        is_today = (ev_date == today_str)
                        if is_today and sym in MAG8_SET:
                            mag8_today = True
                        upcoming_earnings.append(EarningsRiskEvent(
                            symbol=sym,
                            date=ev_date,
                            hour=str(row.get("hour") or ""),
                            eps_estimate=float(row["epsEstimate"]) if row.get("epsEstimate") is not None else None,
                            is_today=is_today
                        ))
        except Exception:
            pass

        # 3. Aggregate Net Sentiment & Risk Alerts
        scored_nonzero = [h.impact_score for h in analyzed_items if h.impact_score != 0.0]
        net_sentiment = round(sum(scored_nonzero) / len(scored_nonzero), 1) if scored_nonzero else 0.0

        shock_risk = (shock_count >= 2 and net_sentiment <= -20.0) or (net_sentiment <= -45.0 and len(scored_nonzero) >= 3)

        if shock_risk:
            bias = "BEARISH_SHOCK"
        elif net_sentiment >= 20.0:
            bias = "BULLISH_CATALYST"
        elif net_sentiment <= -20.0:
            bias = "BEARISH_SHOCK"
        elif scored_nonzero:
            bias = "MIXED"
        else:
            bias = "NEUTRAL"

        if mag8_today:
            today_syms = [e.symbol for e in upcoming_earnings if e.is_today and e.symbol in MAG8_SET]
            alerts.append(NewsAlert(
                severity="MAG8_EARNINGS_ALERT",
                event_title=f"Mag-8 Earnings Today: {', '.join(today_syms)}",
                minutes_to_event=0,
                nasdaq_bias_impact="VOLATILITY_RISK",
                message=f"Major NASDAQ-100 constituent(s) {', '.join(today_syms)} report earnings today — elevated gap risk."
            ))

        if shock_risk:
            alerts.append(NewsAlert(
                severity="NEWS_SHOCK_RISK",
                event_title="Breaking Bearish Macro / Geopolitical Shock",
                minutes_to_event=0,
                nasdaq_bias_impact="BEARISH_NASDAQ",
                message=f"Finnhub detected {shock_count} acute shock headlines (Net Sentiment {net_sentiment:+.1f}). Long entries penalized."
            ))

        # Sort top headlines by absolute impact score descending
        analyzed_items.sort(key=lambda h: abs(h.impact_score), reverse=True)

        summary_str = (
            f"Finnhub LIVE: {len(analyzed_items)}/{len(raw_news)} NASDAQ-relevant headlines | "
            f"Sentiment {bias} ({net_sentiment:+.1f}) | ShockRisk={shock_risk} | "
            f"Mag8EarningsToday={mag8_today} ({len(upcoming_earnings)} watched in 7d)"
        )

        intel = FinnhubNewsIntelligence(
            feed_status="LIVE",
            headlines_analyzed=len(raw_news),
            nasdaq_relevant_count=len(analyzed_items),
            net_sentiment_score=net_sentiment,
            sentiment_bias=bias,
            geopolitical_or_shock_risk=shock_risk,
            mag8_earnings_today=mag8_today,
            upcoming_mag8_earnings=upcoming_earnings[:8],
            top_headlines=analyzed_items[:8],
            summary=summary_str
        )
        return intel, alerts
