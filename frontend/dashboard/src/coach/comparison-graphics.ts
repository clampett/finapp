import type { CoachComparison, CoachPoint, CoachSettings } from './coach-engine';
import type { CsvRows } from '../common/csv-export';

// Joined only actual, ordered percentile points shared by both forecast runs; invented no intermediate years.
export function comparisonPoints(result: CoachComparison) {
  const valid = (p: CoachPoint) =>
    [p.year, p.p10, p.p50, p.p90].every(Number.isFinite) &&
    p.year >= 0 &&
    p.year <= result.years &&
    p.p10 <= p.p50 &&
    p.p50 <= p.p90;
  const baseline = new Map(result.baseline.path?.filter(valid).map((p) => [p.year, p]));
  const stress = new Map(result.stress.path?.filter(valid).map((p) => [p.year, p]));
  return [...baseline]
    .filter(([year]) => stress.has(year))
    .sort((a, b) => a[0] - b[0])
    .map(([year, p]) => ({ year, baseline: p, stress: stress.get(year)! }));
}

// Kept probability-point changes separate from relative percentages and dollar differences.
export function comparisonSummary(result: CoachComparison) {
  return {
    medianDelta: result.stress.median - result.baseline.median,
    probabilityPoints: (result.stress.targetChance - result.baseline.targetChance) * 100,
  };
}

// Exported immutable result values and optional saved assumptions rather than rerunning a forecast for a download.
export function comparisonCsv(
  result: CoachComparison,
  settings?: CoachSettings & { volatility?: number },
  description = '',
): CsvRows {
  const percent = (value: number) => Number((value * 100).toFixed(10));
  const rows: CsvRows = [
    ['FinApp scenario comparison'],
    ['Experiment', result.label],
    ['Source / model', description],
    ['Horizon (years)', result.years],
    [
      'All monetary results are inflation-adjusted, in today’s USD. Simulations are not predictions.',
    ],
    [],
    ['Metric', 'Baseline', 'Stress case'],
    ['Median ending net worth (USD)', result.baseline.median, result.stress.median],
    ['Downside ending net worth (USD)', result.baseline.downside, result.stress.downside],
    [
      'Target probability (%)',
      percent(result.baseline.targetChance),
      percent(result.stress.targetChance),
    ],
  ];
  if (settings)
    rows.push(
      [],
      ['Baseline assumptions'],
      ['Annual return (%)', percent(settings.annualReturn)],
      ['Inflation (%)', percent(settings.inflation)],
      ['Annual fees (%)', percent(settings.fee)],
      [
        'Annual volatility (%)',
        settings.volatility === undefined ? 'Not provided' : percent(settings.volatility),
      ],
      ['Unallocated surplus invested (%)', settings.investmentRate],
      ['Stress intensity', settings.intensity],
      ['Target (today’s USD)', settings.target],
    );
  rows.push(
    [],
    [
      'Year',
      'Baseline P10 (USD)',
      'Baseline P50 (USD)',
      'Baseline P90 (USD)',
      'Stress P10 (USD)',
      'Stress P50 (USD)',
      'Stress P90 (USD)',
    ],
    ...comparisonPoints(result).map((p) => [
      p.year,
      p.baseline.p10,
      p.baseline.p50,
      p.baseline.p90,
      p.stress.p10,
      p.stress.p50,
      p.stress.p90,
    ]),
  );
  return rows;
}
