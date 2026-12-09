import { useId, useMemo } from 'react';
import { hierarchy, treemap, line, scaleLinear, scaleUtc } from 'd3';
import { useCurrency } from '../common/CurrencyContext';
import { summarizeHoldings } from '../common/overview-insights';
import type { Holding } from './portfolio';
import type { Instrument, MarketSnapshot } from './market-desk-model';
import { alignMarketPerformance } from './market-comparison';

const colors = [
  'var(--color-blue)',
  'var(--color-mint)',
  'var(--color-primary)',
  '#eabf74',
  '#e98094',
  '#65cbd1',
];
export function MarketSparkline({ snapshot }: { snapshot?: MarketSnapshot }) {
  const id = useId().replace(/:/g, '');
  if (!snapshot?.points.length)
    return <div className="md-spark-empty">Price history unavailable</div>;
  const values = snapshot.points.map((p) => p.close),
    low = Math.min(...values),
    high = Math.max(...values);
  const x = scaleLinear()
    .domain([0, Math.max(1, values.length - 1)])
    .range([2, 338]);
  const y = scaleLinear()
    .domain(low === high ? [low * 0.99, high * 1.01] : [low, high])
    .range([88, 8]);
  const path =
    line<number>()
      .x((_, i) => x(i))
      .y((v) => y(v))(values) ?? '';
  const color = snapshot.change < 0 ? 'var(--color-coral)' : 'var(--color-mint)';
  return (
    <svg viewBox="0 0 340 100" className="md-sparkline" aria-hidden="true">
      <defs>
        <linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={color} stopOpacity=".23" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Anchored major/minor graph-paper rules behind the actual price observations. */}
      <g className="md-spark-grid" fill="none">
        {Array.from({ length: 17 }, (_, i) => (
          <line
            key={`v${i}`}
            x1={2 + i * 21}
            x2={2 + i * 21}
            y1="4"
            y2="96"
            className={i % 4 === 0 ? 'md-spark-major' : 'md-spark-minor'}
          />
        ))}
        {Array.from({ length: 9 }, (_, i) => (
          <line
            key={`h${i}`}
            x1="2"
            x2="338"
            y1={8 + i * 10}
            y2={8 + i * 10}
            className={i % 4 === 0 ? 'md-spark-major' : 'md-spark-minor'}
          />
        ))}
      </g>
      <path d={`${path} L338 100 L2 100 Z`} fill={`url(#spark-${id})`} />
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
        className="md-spark-path"
        pathLength="1"
      />
      <circle cx={x(values.length - 1)} cy={y(values.at(-1)!)} r="3" fill={color} />
    </svg>
  );
}

// Compared actual common observation dates only; kept the first shared closing price at an index of 100.
export function MarketComparison({ snapshots }: { snapshots: MarketSnapshot[] }) {
  const id = useId();
  const [width, height] = [700, 230];
  const { dates, series } = alignMarketPerformance(snapshots);
  const valid = dates.length >= 2;
  const values = series.flatMap((s) => s.values.map((p) => p.value));
  const x = scaleUtc()
    .domain(
      valid
        ? [new Date(series[0].values[0].time), new Date(series[0].values.at(-1)!.time)]
        : [new Date(0), new Date(1)],
    )
    .range([55, width - 22]);
  const y = scaleLinear()
    .domain([Math.min(99, ...values) - 0.5, Math.max(101, ...values) + 0.5])
    .nice()
    .range([height - 34, 18]);
  return (
    <article className="md-panel md-comparison" aria-labelledby={id}>
      <div className="md-panel-heading">
        <div>
          <span className="md-eyebrow">RELATIVE PERFORMANCE</span>
          <h3 id={id}>Compare your watchlist</h3>
          <p>Indexed to 100 on the first shared date. Select up to three symbols in the table.</p>
        </div>
        <span className="md-badge">1M observations</span>
      </div>
      {valid ? (
        <>
          <div className="md-comparison-legend">
            {series.map((s, i) => (
              <span key={snapshots[i].kind + s.symbol}>
                <i style={{ background: colors[i] }} />
                {s.symbol}
                <strong>{(s.values.at(-1)!.value - 100).toFixed(2)}%</strong>
              </span>
            ))}
          </div>
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`Indexed comparison from ${dates[0]} through ${dates.at(-1)}: ${series.map((s) => `${s.symbol} ${(s.values.at(-1)!.value - 100).toFixed(2)} percent`).join(', ')}`}
          >
            {y.ticks(4).map((v) => (
              <g key={v}>
                <line x1="55" x2={width - 22} y1={y(v)} y2={y(v)} className="md-grid-line" />
                <text x="45" y={y(v) + 4} textAnchor="end" className="md-svg-label">
                  {v.toFixed(0)}
                </text>
              </g>
            ))}
            <line x1="55" x2={width - 22} y1={y(100)} y2={y(100)} className="md-reference-line" />
            {series.map((s, i) => (
              <path
                key={snapshots[i].kind + s.symbol}
                d={
                  line<{ time: number; value: number }>()
                    .x((p) => x(new Date(p.time)))
                    .y((p) => y(p.value))(s.values) ?? ''
                }
                fill="none"
                stroke={colors[i]}
                strokeWidth="2"
                className="md-comparison-line"
                pathLength="1"
              />
            ))}
            <text x="55" y={height - 10} className="md-svg-label">
              {dates[0]}
            </text>
            <text x={width - 22} y={height - 10} textAnchor="end" className="md-svg-label">
              {dates.at(-1)}
            </text>
          </svg>
          <p className="md-note">
            Price performance over shared dates, not a total-return forecast. Different trading
            calendars are matched before comparison.
            {snapshots.some((s) => s.stale) ? ' Includes marked cached histories.' : ''}
          </p>
        </>
      ) : (
        <div className="md-empty">
          {snapshots.length < 2
            ? 'Choose at least two available symbols to compare.'
            : 'These symbols do not have enough compatible observations for a comparison.'}
        </div>
      )}
    </article>
  );
}

// Sized positions by actual available portfolio value; excluded unpriced lots instead of inventing weights.
export function PortfolioMap({
  holdings,
  onSelect,
}: {
  holdings: Holding[];
  onSelect: (instrument: Instrument) => void;
}) {
  const { dollars } = useCurrency();
  const model = useMemo(() => summarizeHoldings(holdings), [holdings]);
  const root = hierarchy<{
    name: string;
    value: number;
    children?: { name: string; value: number }[];
  }>({
    name: 'Portfolio',
    value: 0,
    children: model.positions
      .filter((p) => p.marketValue > 0)
      .map((p) => ({ name: p.symbol, value: p.marketValue })),
  })
    .sum((d) => d.value)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  treemap<typeof root.data>().size([600, 230]).paddingInner(5).round(true)(root);
  const leaves = root.leaves() as (typeof root & {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  })[];
  return (
    <article className="md-panel md-portfolio-map" aria-label="Portfolio allocation map">
      <div className="md-panel-heading">
        <div>
          <span className="md-eyebrow">YOUR PORTFOLIO</span>
          <h3>Position weights</h3>
          <p>Available valuations · separate from your research watchlist</p>
        </div>
        <strong>{dollars(model.totalValue)}</strong>
      </div>
      {model.totalValue > 0 ? (
        <>
          <svg viewBox="0 0 600 230" role="group" aria-label="Holdings weighted by market value">
            {leaves.map((cell, index) => (
              <g
                key={cell.data.name}
                role="button"
                tabIndex={0}
                aria-label={`Open ${cell.data.name}, ${dollars(cell.data.value)}, ${((cell.data.value / model.totalValue) * 100).toFixed(1)} percent`}
                onClick={() =>
                  onSelect({
                    symbol: cell.data.name,
                    name:
                      model.positions.find((p) => p.symbol === cell.data.name)?.companyName ??
                      cell.data.name,
                    kind: 'stock',
                  })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect({ symbol: cell.data.name, name: cell.data.name, kind: 'stock' });
                  }
                }}
              >
                <rect
                  x={cell.x0}
                  y={cell.y0}
                  width={cell.x1 - cell.x0}
                  height={cell.y1 - cell.y0}
                  rx="6"
                  fill={colors[index % colors.length]}
                  fillOpacity=".18"
                  stroke={colors[index % colors.length]}
                  strokeOpacity=".5"
                />
                {cell.x1 - cell.x0 > 65 && cell.y1 - cell.y0 > 40 && (
                  <>
                    <text
                      x={cell.x0 + 12}
                      y={cell.y0 + 25}
                      fill="var(--color-text)"
                      fontSize="14"
                      fontWeight="600"
                    >
                      {cell.data.name}
                    </text>
                    <text x={cell.x0 + 12} y={cell.y0 + 45} fill="var(--color-muted)" fontSize="11">
                      {((cell.data.value / model.totalValue) * 100).toFixed(1)}%
                    </text>
                  </>
                )}
                <title>
                  {cell.data.name} · {dollars(cell.data.value)}
                </title>
              </g>
            ))}
          </svg>
          <p className="md-note">
            {model.positions.filter((p) => p.marketValue > 0).length} priced positions · largest
            weight {model.topConcentrationPct.toFixed(1)}%. Position values use available holding
            quotes, not the watchlist chart timeframe.
          </p>
        </>
      ) : (
        <div className="md-empty">
          Your holdings will appear here when a priced position is available. Add holdings below;
          browsing charts does not create a position.
        </div>
      )}
    </article>
  );
}
