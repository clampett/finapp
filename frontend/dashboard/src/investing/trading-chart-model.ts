export const tradingPeriods = ['1d', '5d', '1mo', '6mo', '1y', '5y'] as const;
export type TradingPeriod = (typeof tradingPeriods)[number];
export interface TradingPoint { date: string; close: number; time: number }
export interface TradingHistory {
  symbol: string;
  period: TradingPeriod;
  interval: string;
  stale: boolean;
  points: TradingPoint[];
}

// Rejected mislabeled, excessive and out-of-order histories rather than drawing a convincing but incorrect chart.
export function parseTradingHistory(value: unknown, symbol: string, period: TradingPeriod): TradingHistory {
  const item = value as Partial<TradingHistory> | null;
  if (!item || item.symbol !== symbol || item.period !== period || !Array.isArray(item.points) || !item.points.length || item.points.length > 2000)
    throw Error('Price history could not be verified. Try another range.');
  const points = item.points.map((point) => {
    if (typeof point?.date !== 'string' || point.date.length > 40 || typeof point.close !== 'number' || !Number.isFinite(point.close) || point.close <= 0)
      throw Error('Price history contained an invalid observation.');
    const time = Date.parse(point.date.length === 10 ? `${point.date}T12:00:00Z` : point.date);
    if (!Number.isFinite(time)) throw Error('Price history contained an invalid date.');
    return { date: point.date, close: point.close, time };
  });
  if (points.some((point, index) => index > 0 && point.time <= points[index - 1].time))
    throw Error('Price observations were not in chronological order.');
  return { symbol, period, interval: typeof item.interval === 'string' ? item.interval.slice(0, 20) : '', stale: item.stale === true, points };
}

// Required a full trailing window and retained raw prices; the average was an analytical overlay, not a forecast.
export function movingAverage(points: TradingPoint[], window = 20): (number | null)[] {
  if (!Number.isInteger(window) || window < 1) throw Error('A positive whole-number average window is required.');
  let sum = 0;
  return points.map((point, index) => {
    sum += point.close;
    if (index >= window) sum -= points[index - window].close;
    return index + 1 >= window ? sum / window : null;
  });
}

export function historyStats(points: TradingPoint[]) {
  if (!points.length) return null;
  const first = points[0], last = points[points.length - 1];
  return { first, last, change: last.close - first.close, changePercent: (last.close / first.close - 1) * 100,
    high: Math.max(...points.map(p => p.close)), low: Math.min(...points.map(p => p.close)) };
}
