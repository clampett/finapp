import type { RunSummary, SavedRun } from './run-store';
import type { CsvRows } from '../common/csv-export';

// Counted only loaded summaries, keeping page statistics separate from the account-wide total.
export function historyPageStats(items: RunSummary[]) {
  const counts = { monte_carlo: 0, markov: 0, debt: 0 };
  for (const r of items) if (r.kind in counts) counts[r.kind]++;
  return {
    counts,
    loaded: items.length,
    minYears: items.length ? Math.min(...items.map((r) => r.years)) : null,
    maxYears: items.length ? Math.max(...items.map((r) => r.years)) : null,
  };
}
export function filterHistoryPage(items: RunSummary[], query: string, kind: string, sort: string) {
  const q = query.trim().toLocaleLowerCase();
  return items
    .filter(
      (r) => (kind === 'all' || r.kind === kind) && (!q || r.title.toLocaleLowerCase().includes(q)),
    )
    .sort((a, b) =>
      sort === 'oldest'
        ? Date.parse(a.createdAt) - Date.parse(b.createdAt)
        : sort === 'horizon'
          ? b.years - a.years || Date.parse(b.createdAt) - Date.parse(a.createdAt)
          : Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
}
// Aligned saved medians by actual forecast year, never by an array's incidental index.
export function savedComparisonPoints(a: SavedRun, b: SavedRun) {
  if (a.summary.kind === 'debt' || b.summary.kind === 'debt') return [];
  const other = new Map(b.result[b.summary.kind]?.map((p) => [p.year, p.p50]));
  return (a.result[a.summary.kind] ?? [])
    .filter((p) => other.has(p.year))
    .map((p) => ({ year: p.year, a: p.p50, b: other.get(p.year)! }));
}
// Exported each summary in its own units without averaging different horizons, models or dollar bases.
export function historyPageCsv(items: RunSummary[], page: number, total: number): CsvRows {
  return [
    ['FinApp saved simulation summaries'],
    ['Loaded page', page + 1, 'Total saved runs', total],
    [
      'Filtered summaries from this page only. Open each run for its original inputs, dollar basis and full results.',
    ],
    [
      'Title',
      'Model',
      'Saved at',
      'Horizon (years)',
      'Measure',
      'P10 / debt remaining (USD)',
      'P50 / debt remaining (USD)',
      'P90 / debt remaining (USD)',
    ],
    ...items.map((r) => [
      r.title,
      r.kind,
      r.createdAt,
      r.years,
      r.kind === 'debt' ? 'Remaining debt (nominal USD)' : 'Ending net worth (saved dollar basis)',
      r.p10,
      r.p50,
      r.p90,
    ]),
  ];
}
