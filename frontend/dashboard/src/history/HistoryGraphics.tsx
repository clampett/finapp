import type { RunSummary } from './run-store';
import { historyPageStats } from './history-insights';

// Summarized saved model counts instead of combining incompatible financial outcomes into an average.
export function HistoryOverview({
  items,
  total,
  quota,
}: {
  items: RunSummary[];
  total: number | null;
  quota: number;
}) {
  const stats = historyPageStats(items),
    colors = ['var(--ui-paint-60a5fa)', 'var(--color-mint)', 'var(--ui-paint-fbbf24)'];
  return (
    <section className="history-overview" aria-label="Saved library overview">
      <article>
        <span>Library capacity</span>
        <strong>
          {total ?? '—'}
          <small> / {quota} saved runs</small>
        </strong>
        <div className="history-capacity-track">
          <span style={{ width: `${Math.min(100, ((total ?? 0) / quota) * 100)}%` }} />
        </div>
        <p>Saving a new run never silently discards an older one.</p>
      </article>
      <article>
        <span>Models on this page</span>
        <div
          className="history-model-track"
          role="img"
          aria-label={`Monte Carlo ${stats.counts.monte_carlo}, Markov ${stats.counts.markov}, debt ${stats.counts.debt}`}
        >
          {Object.entries(stats.counts).map(([kind, count], i) => (
            <span
              key={kind}
              style={{
                width: `${stats.loaded ? (count / stats.loaded) * 100 : 0}%`,
                background: colors[i],
              }}
            />
          ))}
        </div>
        <div className="history-model-legend">
          {[
            ['Monte Carlo', stats.counts.monte_carlo],
            ['Markov', stats.counts.markov],
            ['Debt', stats.counts.debt],
          ].map(([label, count], i) => (
            <span key={label}>
              <i style={{ background: colors[i] }} />
              {label}
              <strong>{count}</strong>
            </span>
          ))}
        </div>
        <p>{stats.loaded} loaded summaries · not the whole library.</p>
      </article>
      <article>
        <span>Horizons on this page</span>
        <strong>
          {stats.minYears === null
            ? '—'
            : stats.minYears === stats.maxYears
              ? `${stats.minYears}`
              : `${stats.minYears}–${stats.maxYears}`}
          <small> years</small>
        </strong>
        <p>Different time horizons stay separate. Choose compatible runs to compare outcomes.</p>
      </article>
    </section>
  );
}

// Placed the median within this run's own P10–P90 interval; widths were not comparable across cards.
export function RunRangeGraphic({ run }: { run: RunSummary }) {
  if (run.kind === 'debt')
    return (
      <div className="history-debt-glyph" aria-label="Saved deterministic debt repayment result">
        <svg viewBox="0 0 250 55" aria-hidden="true">
          <path d="M30 28H220" stroke="var(--color-border)" strokeWidth="3" strokeDasharray="4 7" />
          {[30, 125, 220].map((x) => (
            <g key={x}>
              <circle
                cx={x}
                cy="28"
                r="15"
                fill="var(--color-raised)"
                stroke="var(--ui-paint-fbbf24)"
              />
              <path
                d={`M${x - 5} 28l4 4 7-8`}
                stroke="var(--ui-paint-fbbf24)"
                fill="none"
                strokeWidth="2"
              />
            </g>
          ))}
        </svg>
        <span>Deterministic payoff schedule · open to inspect</span>
      </div>
    );
  const span = run.p90 - run.p10,
    position = span > 0 ? (run.p50 - run.p10) / span : 0.5;
  return (
    <div className="history-range-graphic">
      <svg
        viewBox="0 0 250 55"
        role="img"
        aria-label={`This run's P10 ${run.p10}, median ${run.p50}, P90 ${run.p90}`}
      >
        <rect
          x="12"
          y="21"
          width="226"
          height="14"
          rx="7"
          fill="var(--ui-paint-60a5fa)"
          opacity=".14"
        />
        <path d="M12 20V36M238 20V36" stroke="var(--ui-paint-60a5fa)" strokeWidth="2" />
        <circle
          cx={12 + Math.max(0, Math.min(1, position)) * 226}
          cy="28"
          r="6"
          fill="var(--ui-paint-60a5fa)"
        />
        <text x="12" y="12">
          P10
        </text>
        <text x="238" y="12" textAnchor="end">
          P90
        </text>
      </svg>
      <span>Median within this run’s range · relative scale</span>
    </div>
  );
}
