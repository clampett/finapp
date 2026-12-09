import { useCurrency, CurrencyCode } from '../common/CurrencyContext';

import type { CoachComparison, CoachSettings } from './coach-engine';
import { memo, useMemo, useState } from 'react';
import { comparisonCsv, comparisonPoints, comparisonSummary } from './comparison-graphics';
import { downloadCsv } from '../common/csv-export';
const probability = (value: number) => `${(value * 100).toFixed(1)}%`;

// Preserved real percentile paths while adding range bands, year exploration and goal-probability graphics.
export const Comparison = memo(function Comparison({
  result,
  settings,
  description = '',
}: {
  result: CoachComparison;
  settings?: CoachSettings & { volatility?: number };
  description?: string;
}) {
  const { dollars, money } = useCurrency();
  const [metric, setMetric] = useState<'range' | 'p10' | 'p50' | 'p90'>('range');
  const [focus, setFocus] = useState<number | null>(null);
  const chart = useMemo(() => comparisonPoints(result), [result]);
  const summary = comparisonSummary(result);
  const selected = chart[Math.min(focus ?? chart.length - 1, chart.length - 1)];
  const minimum = Math.min(0, ...chart.flatMap((p) => [p.baseline.p10, p.stress.p10]));
  const maximum = Math.max(1, ...chart.flatMap((p) => [p.baseline.p90, p.stress.p90]));
  const y = (v: number) => 25 + ((maximum - v) / (maximum - minimum)) * 205;
  const x = (year: number) => 78 + (year / (result.years || 1)) * 650;
  const line = (key: 'baseline' | 'stress', value: 'p10' | 'p50' | 'p90') =>
    chart.map((p, i) => `${i ? 'L' : 'M'}${x(p.year)} ${y(p[key][value])}`).join(' ');
  const band = (key: 'baseline' | 'stress') =>
    `${line(key, 'p90')} ${[...chart]
      .reverse()
      .map((p) => `L${x(p.year)} ${y(p[key].p10)}`)
      .join(' ')} Z`;
  const value = metric === 'range' ? 'p50' : metric;
  const rows = [
    [
      'Median ending net worth (P50)',
      dollars(result.baseline.median),
      dollars(result.stress.median),
    ],
    [
      'Downside ending net worth (P10)',
      dollars(result.baseline.downside),
      dollars(result.stress.downside),
    ],
    [
      'Chance of reaching the target',
      probability(result.baseline.targetChance),
      probability(result.stress.targetChance),
    ],
  ];
  return (
    <div className="ac-comparison ac-reveal" aria-label="Calculated scenario comparison">
      <div className="ac-result-heading">
        <div>
          <p className="ac-eyebrow">RESULTS</p>
          <h3>{result.years}-year comparison</h3>
          <p>
            {result.label} · Fixed simulated results in today’s <CurrencyCode />
          </p>
        </div>
        <button
          type="button"
          className="ac-button"
          onClick={() =>
            downloadCsv(comparisonCsv(result, settings, description), 'finapp-coach-comparison.csv')
          }
        >
          Export comparison CSV ↓
        </button>
      </div>
      <div className="ac-outcome-cards">
        {[
          { label: 'Baseline median', value: result.baseline.median, tone: 'baseline' },
          { label: 'Stress-case median', value: result.stress.median, tone: 'stress' },
          {
            label: 'Change in median',
            value: summary.medianDelta,
            tone: summary.medianDelta < 0 ? 'stress' : 'baseline',
          },
        ].map((c) => (
          <div key={c.label} className={`ac-outcome-${c.tone}`}>
            <span>{c.label}</span>
            <strong>{dollars(c.value)}</strong>
          </div>
        ))}
      </div>
      {chart.length > 0 ? (
        <>
          <div className="ac-chart-mode" role="group" aria-label="Chart outcome">
            {(['range', 'p10', 'p50', 'p90'] as const).map((v) => (
              <button
                type="button"
                key={v}
                aria-pressed={metric === v}
                onClick={() => setMetric(v)}
              >
                {v === 'range'
                  ? 'Range · P10–P90'
                  : v === 'p10'
                    ? 'Downside · P10'
                    : v === 'p50'
                      ? 'Middle · P50'
                      : 'Upper · P90'}
              </button>
            ))}
          </div>
          <div className="ac-chart-scroll" tabIndex={0} aria-label="Scrollable forecast comparison">
            <svg
              className="ac-forecast"
              viewBox="0 0 780 285"
              role="img"
              aria-label={`Baseline and stress-case ${metric === 'range' ? 'middle 80 percent ranges and medians' : metric} by actual simulated year. ${chart.map((p) => `Year ${p.year}: baseline ${dollars(p.baseline[value])}, stress ${dollars(p.stress[value])}`).join('; ')}`}
            >
              {[maximum, 0, ...(minimum < 0 ? [minimum] : [])].map((n, i) => (
                <g key={i}>
                  <line x1="78" x2="740" y1={y(n)} y2={y(n)} className="ac-grid-line" />
                  <text x="67" y={y(n) + 4} textAnchor="end" className="ac-svg-hint">
                    {money(n, true)}
                  </text>
                </g>
              ))}
              {(['baseline', 'stress'] as const).map((key) => (
                <g key={key}>
                  {metric === 'range' && (
                    <path
                      d={band(key)}
                      fill={key === 'baseline' ? 'var(--ui-paint-60a5fa)' : 'var(--color-coral)'}
                      opacity=".13"
                    />
                  )}
                  <path
                    d={line(key, value)}
                    fill="none"
                    stroke={key === 'baseline' ? 'var(--ui-paint-60a5fa)' : 'var(--color-coral)'}
                    strokeWidth="3"
                    strokeLinejoin="round"
                    strokeDasharray={key === 'stress' ? '7 4' : undefined}
                  />
                </g>
              ))}
              {selected && (
                <g>
                  <line
                    x1={x(selected.year)}
                    x2={x(selected.year)}
                    y1="20"
                    y2="235"
                    className="ac-grid-line"
                  />
                  {(['baseline', 'stress'] as const).map((key) => (
                    <circle
                      key={key}
                      cx={x(selected.year)}
                      cy={y(selected[key][value])}
                      r="5"
                      fill={key === 'baseline' ? 'var(--ui-paint-60a5fa)' : 'var(--color-coral)'}
                    />
                  ))}
                </g>
              )}
              {[
                chart[0].year,
                chart[Math.floor((chart.length - 1) / 2)].year,
                chart[chart.length - 1].year,
              ]
                .filter((v, i, a) => a.indexOf(v) === i)
                .map((year) => (
                  <text key={year} x={x(year)} y="266" textAnchor="middle" className="ac-svg-hint">
                    Year {year}
                  </text>
                ))}
            </svg>
          </div>
          <label className="ac-year-explorer">
            Explore forecast years
            <input
              aria-label="Explore forecast years"
              type="range"
              min="0"
              max={chart.length - 1}
              value={Math.min(focus ?? chart.length - 1, chart.length - 1)}
              disabled={chart.length < 2}
              onChange={(e) => setFocus(Number(e.target.value))}
            />
          </label>
          {selected && (
            <div className="ac-year-readout" aria-live="polite">
              <span>
                Year {selected.year}
                <small>{metric === 'range' ? 'Median · P50' : metric.toUpperCase()}</small>
              </span>
              <span>
                Baseline<strong>{dollars(selected.baseline[value])}</strong>
              </span>
              <span>
                Stress case<strong>{dollars(selected.stress[value])}</strong>
              </span>
            </div>
          )}
          <p className="ac-note">
            Blue: baseline. Dashed coral: stress case. Shaded P10–P90 bands contain the middle 80%
            of simulated outcomes at each year; they are not guaranteed paths. Percentiles at
            different years do not represent a single simulation path.
          </p>
        </>
      ) : (
        <p className="ac-note">
          No complete, shared yearly percentile data is available to plot. Ending metrics remain
          below.
        </p>
      )}
      <div className="ac-probability-panel">
        <div>
          <p className="ac-eyebrow">TARGET PROBABILITY</p>
          <h4>Chance of reaching the target</h4>
          <p>
            {summary.probabilityPoints === 0
              ? 'No change in the modeled probability.'
              : `${Math.abs(summary.probabilityPoints).toFixed(1)} percentage points ${summary.probabilityPoints < 0 ? 'lower' : 'higher'} in the stress case.`}
          </p>
        </div>
        {(['baseline', 'stress'] as const).map((key) => (
          <div className="ac-probability-row" key={key}>
            <span>{key === 'baseline' ? 'Baseline' : 'Stress case'}</span>
            <div>
              <span
                style={{
                  width: `${result[key].targetChance * 100}%`,
                  background: key === 'baseline' ? 'var(--ui-paint-60a5fa)' : 'var(--color-coral)',
                }}
              />
            </div>
            <strong>{probability(result[key].targetChance)}</strong>
          </div>
        ))}
      </div>
      <div className="ac-chart-scroll">
        <table className="ac-result-table">
          <thead>
            <tr>
              <th>Metric</th>
              <th>Baseline</th>
              <th>Stress case</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, b, s]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{b}</td>
                <td>{s}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
});
