/**
 * Dedicated 4-Stage Post-News Recovery & Adaptive Market Reassessment Module
 * for the MasterGold (XAU/USD) Engine.
 *
 * Mirrors the exact 4-stage institutional architecture:
 *   NORMAL -> STAGE_1_NEWS_BLACKOUT -> STAGE_2_POST_NEWS_RECOVERY
 *          -> STAGE_3_MARKET_REASSESSMENT -> STAGE_4_CONFIRMED_SIGNAL
 *
 * Never resumes trading blindly on a fixed timer alone — requires volatility,
 * spread, candle integrity, updated news range structure, setup classification
 * (Breakout Continuation / News Reversal / Consolidation Breakout), and anti-chase clearance.
 */

export type GoldPostNewsStage =
  | 'NORMAL'
  | 'STAGE_1_NEWS_BLACKOUT'
  | 'STAGE_2_POST_NEWS_RECOVERY'
  | 'STAGE_3_MARKET_REASSESSMENT'
  | 'STAGE_4_CONFIRMED_SIGNAL';

export type GoldPostNewsSetupType =
  | 'NONE'
  | 'POST_NEWS_BREAKOUT_CONTINUATION'
  | 'POST_NEWS_REVERSAL'
  | 'POST_NEWS_CONSOLIDATION_BREAKOUT';

export interface GoldPostNewsStabilityCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface GoldPostNewsRecoveryState {
  stage: GoldPostNewsStage;
  eventTitle: string | null;
  minutesSinceRelease: number | null;
  preNewsPrice: number | null;
  newsHigh: number | null;
  newsLow: number | null;
  newsRangeDollars: number | null;
  volatilityRatio: number | null;
  setupType: GoldPostNewsSetupType;
  allowedDirections: ('BUY' | 'SELL')[];
  tradingPermitted: boolean;
  antiChaseDistanceAtr: number;
  summary: string;
  stabilityChecks: GoldPostNewsStabilityCheck[];
}

interface SimpleCandle {
  open: number;
  high: number;
  low: number;
  close: number;
  timestamp: Date;
}

const MAJOR_KEYWORDS = ['FOMC', 'FED', 'CPI', 'NFP', 'NON-FARM', 'PAYROLL', 'PCE', 'POWELL', 'INTEREST RATE'];

export function evaluateGoldPostNewsRecovery(params: {
  newsGate: {
    blackoutActive: boolean;
    eventTitle?: string | null;
    eventTimeUtc?: string | null;
    minutesToEvent?: number | null;
    impactTier?: string | null;
  };
  candles15m: SimpleCandle[];
  candles5m: SimpleCandle[];
  currentPrice: number;
  spread: number;
  atr15m: number;
  nowMs?: number;
}): GoldPostNewsRecoveryState {
  const { newsGate, candles15m, candles5m, currentPrice, spread, atr15m } = params;
  const nowMs = params.nowMs ?? Date.now();

  const evTitle = newsGate?.eventTitle || null;
  const evMs = newsGate?.eventTimeUtc ? new Date(newsGate.eventTimeUtc).getTime() : NaN;
  const minutesSinceRelease = Number.isFinite(evMs)
    ? Math.round(((nowMs - evMs) / 60_000) * 10) / 10
    : (typeof newsGate?.minutesToEvent === 'number' ? Math.round(-newsGate.minutesToEvent * 10) / 10 : null);

  // Stage 1: Active News Blackout
  if (newsGate?.blackoutActive) {
    return {
      stage: 'STAGE_1_NEWS_BLACKOUT',
      eventTitle: evTitle || 'High-Impact USD Event',
      minutesSinceRelease,
      preNewsPrice: null,
      newsHigh: null,
      newsLow: null,
      newsRangeDollars: null,
      volatilityRatio: null,
      setupType: 'NONE',
      allowedDirections: [],
      tradingPermitted: false,
      antiChaseDistanceAtr: 0,
      summary: `Stage 1 News Blackout active for ${evTitle || 'High-Impact USD Event'}. New XAU/USD entries blocked until post-release stabilization.`,
      stabilityChecks: [
        { name: 'Minimum Time Elapsed', passed: false, detail: 'Event blackout window still active' }
      ]
    };
  }

  // Normal mode: No recent high-impact event within the 120-minute recovery horizon
  if (!evTitle || minutesSinceRelease === null || minutesSinceRelease < 0 || minutesSinceRelease > 120) {
    return {
      stage: 'NORMAL',
      eventTitle: null,
      minutesSinceRelease: null,
      preNewsPrice: null,
      newsHigh: null,
      newsLow: null,
      newsRangeDollars: null,
      volatilityRatio: null,
      setupType: 'NONE',
      allowedDirections: ['BUY', 'SELL'],
      tradingPermitted: true,
      antiChaseDistanceAtr: 0,
      summary: 'No recent high-impact USD release in the last 120m. Standard institutional Gold rules active.',
      stabilityChecks: []
    };
  }

  const isMajor = MAJOR_KEYWORDS.some(k => evTitle.toUpperCase().includes(k));
  const minWaitMin = isMajor ? 30 : 15;
  const eventTimestampMs = Number.isFinite(evMs) ? evMs : (nowMs - minutesSinceRelease * 60_000);

  const eventBarStartMs = Math.floor(eventTimestampMs / 300_000) * 300_000;
  const preNewsBars: SimpleCandle[] = [];
  const postNewsBars: SimpleCandle[] = [];
  for (const c of candles5m || []) {
    const t = new Date(c.timestamp).getTime();
    if (t < eventBarStartMs) preNewsBars.push(c);
    else postNewsBars.push(c);
  }

  const preNewsPrice = preNewsBars.length > 0
    ? Number(preNewsBars[preNewsBars.length - 1].close.toFixed(2))
    : Number(currentPrice.toFixed(2));

  const initBars = postNewsBars.length > 0 ? postNewsBars.slice(0, 3) : (candles5m || []).slice(-3);
  const newsHigh = initBars.length > 0 ? Number(Math.max(...initBars.map(b => b.high)).toFixed(2)) : Number(currentPrice.toFixed(2));
  const newsLow = initBars.length > 0 ? Number(Math.min(...initBars.map(b => b.low)).toFixed(2)) : Number(currentPrice.toFixed(2));
  const newsRangeDollars = Number(Math.max(0, newsHigh - newsLow).toFixed(2));

  const preRanges = preNewsBars.slice(-20).map(b => Math.max(0.20, b.high - b.low)).sort((a, b) => a - b);
  const medianPre5m = preRanges.length > 0 ? preRanges[Math.floor(preRanges.length / 2)] : Math.max(1.5, atr15m * 0.45);
  const latest5mRange = postNewsBars.length > 0 ? (postNewsBars[postNewsBars.length - 1].high - postNewsBars[postNewsBars.length - 1].low) : 0;
  const volatilityRatio = Number((latest5mRange / Math.max(0.5, medianPre5m)).toFixed(2));

  const checks: GoldPostNewsStabilityCheck[] = [];

  const c1Time = minutesSinceRelease >= minWaitMin;
  checks.push({
    name: 'Minimum Time Elapsed',
    passed: c1Time,
    detail: `${Math.round(minutesSinceRelease)}m elapsed (min ${minWaitMin}m for ${isMajor ? 'major' : 'standard'} release)`
  });

  const maxSpread = 0.60;
  const c2Spread = spread > 0 && spread <= maxSpread;
  checks.push({
    name: 'Spread Normalized',
    passed: c2Spread,
    detail: `Live spread $${spread.toFixed(2)} (max $${maxSpread.toFixed(2)})`
  });

  const c3Vol = postNewsBars.length >= 2 && volatilityRatio <= 2.25;
  checks.push({
    name: 'Volatility Stabilized',
    passed: c3Vol,
    detail: `Latest 5M range $${latest5mRange.toFixed(2)} = ${volatilityRatio.toFixed(2)}x pre-news median (max 2.25x)`
  });

  const c4Data = (candles15m?.length || 0) >= 30 && postNewsBars.length >= 2;
  checks.push({
    name: 'Data Integrity Valid',
    passed: c4Data,
    detail: `${postNewsBars.length} post-news 5M bars & ${candles15m?.length || 0} 15M bars verified`
  });

  const c5Struct = newsRangeDollars > 0 && postNewsBars.length >= 3;
  checks.push({
    name: 'Market Structure Updated',
    passed: c5Struct,
    detail: `News range [$${newsLow.toFixed(2)} - $${newsHigh.toFixed(2)}] ($${newsRangeDollars.toFixed(2)}), pre-news $${preNewsPrice.toFixed(2)}`
  });

  const lastClosed = postNewsBars.length > 0 ? postNewsBars[postNewsBars.length - 1] : null;
  let setupType: GoldPostNewsSetupType = 'NONE';
  let allowedDirections: ('BUY' | 'SELL')[] = [];
  let reactionDetail = 'Awaiting confirmed post-news structure';

  if (c5Struct && lastClosed) {
    const tailBars = postNewsBars.length >= 6 ? postNewsBars.slice(3) : [];
    const last3 = tailBars.slice(-3);
    const tailRange = last3.length === 3
      ? Math.max(...last3.map(b => b.high)) - Math.min(...last3.map(b => b.low))
      : newsRangeDollars;

    if (lastClosed.close > newsHigh) {
      setupType = 'POST_NEWS_BREAKOUT_CONTINUATION';
      allowedDirections = ['BUY'];
      reactionDetail = `Closed acceptance above news high ($${newsHigh.toFixed(2)}); awaiting pullback retest`;
    } else if (lastClosed.close < newsLow) {
      setupType = 'POST_NEWS_BREAKOUT_CONTINUATION';
      allowedDirections = ['SELL'];
      reactionDetail = `Closed acceptance below news low ($${newsLow.toFixed(2)}); awaiting pullback retest`;
    } else {
      const sweptHigh = postNewsBars.slice(3).some(b => b.high > newsHigh);
      const sweptLow = postNewsBars.slice(3).some(b => b.low < newsLow);
      if (sweptHigh && lastClosed.close < newsHigh && lastClosed.close < lastClosed.open) {
        setupType = 'POST_NEWS_REVERSAL';
        allowedDirections = ['SELL'];
        reactionDetail = `Failed breakout above news high ($${newsHigh.toFixed(2)}) rejected back inside range`;
      } else if (sweptLow && lastClosed.close > newsLow && lastClosed.close > lastClosed.open) {
        setupType = 'POST_NEWS_REVERSAL';
        allowedDirections = ['BUY'];
        reactionDetail = `Failed breakdown below news low ($${newsLow.toFixed(2)}) reclaimed inside range`;
      } else if (last3.length === 3 && tailRange <= 0.55 * newsRangeDollars) {
        setupType = 'POST_NEWS_CONSOLIDATION_BREAKOUT';
        allowedDirections = ['BUY', 'SELL'];
        reactionDetail = `Post-news range compressed to $${tailRange.toFixed(2)} (${Math.round((tailRange / Math.max(0.5, newsRangeDollars)) * 100)}% of spike); awaiting break & retest`;
      }
    }
  }

  const c6Dir = setupType !== 'NONE' && allowedDirections.length > 0;
  checks.push({
    name: 'Direction & Setup Confirmed',
    passed: c6Dir,
    detail: reactionDetail
  });

  const safeAtr = Math.max(atr15m || 4.0, 2.5);
  let distFromBreakout = 0;
  if (setupType === 'POST_NEWS_BREAKOUT_CONTINUATION') {
    if (allowedDirections.includes('BUY')) distFromBreakout = Math.max(0, currentPrice - newsHigh);
    else if (allowedDirections.includes('SELL')) distFromBreakout = Math.max(0, newsLow - currentPrice);
  }
  const antiChaseDistanceAtr = Number((distFromBreakout / safeAtr).toFixed(2));
  const c7AntiChase = antiChaseDistanceAtr <= 1.25;
  checks.push({
    name: 'Anti-Chase Risk Acceptable',
    passed: c7AntiChase,
    detail: `Distance from news breakout $${distFromBreakout.toFixed(2)} (${antiChaseDistanceAtr.toFixed(2)}x ATR, max 1.25x)`
  });

  const coreStable = c1Time && c2Spread && c3Vol && c4Data && c5Struct;
  let stage: GoldPostNewsStage;
  let tradingPermitted = false;
  let summary = '';

  if (!coreStable) {
    stage = 'STAGE_2_POST_NEWS_RECOVERY';
    tradingPermitted = false;
    summary = `Stage 2 Post-News Recovery (${evTitle}): Waiting for volatility, spread, and minimum elapsed time to stabilize.`;
  } else if (!(c6Dir && c7AntiChase)) {
    stage = 'STAGE_3_MARKET_REASSESSMENT';
    tradingPermitted = false;
    summary = `Stage 3 Market Reassessment (${evTitle}): Market stabilized, ${!c7AntiChase ? 'but price already overextended (anti-chase active).' : 'awaiting confirmed breakout, reversal, or consolidation setup.'}`;
  } else {
    stage = 'STAGE_4_CONFIRMED_SIGNAL';
    tradingPermitted = true;
    summary = `Stage 4 Post-News Confirmed (${evTitle}): ${setupType.replace(/_/g, ' ')} cleared all 7 recovery checks (${allowedDirections.join('/')} permitted).`;
  }

  return {
    stage,
    eventTitle: evTitle,
    minutesSinceRelease,
    preNewsPrice,
    newsHigh,
    newsLow,
    newsRangeDollars,
    volatilityRatio,
    setupType,
    allowedDirections,
    tradingPermitted,
    antiChaseDistanceAtr,
    summary,
    stabilityChecks: checks
  };
}
