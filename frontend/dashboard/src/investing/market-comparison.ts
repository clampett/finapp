import type { MarketSnapshot } from './market-desk-model';

// Aligned real daily observations before normalization; rejected overflow instead of drawing misleading performance.
export function alignMarketPerformance(snapshots: MarketSnapshot[]) {
  if (snapshots.length < 2 || snapshots.length > 3) return { dates: [], series: [] };
  const maps = snapshots.map((s) => new Map(s.points.map((p) => [p.date.slice(0, 10), p.close])));
  const dates = [...maps[0].keys()].filter((date) => maps.every((map) => map.has(date))).sort();
  if (dates.length < 2) return { dates: [], series: [] };
  const series = snapshots.map((snapshot, index) => ({
    symbol: snapshot.symbol,
    values: dates.map((date) => ({
      time: Date.parse(date + 'T12:00:00Z'),
      value: (maps[index].get(date)! / maps[index].get(dates[0])!) * 100,
    })),
  }));
  if (
    series.some((s) =>
      s.values.some((p) => !Number.isFinite(p.time) || !Number.isFinite(p.value) || p.value <= 0),
    )
  )
    return { dates: [], series: [] };
  return { dates, series };
}
