import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  area,
  axisBottom,
  axisRight,
  bisector,
  line,
  pointer,
  scaleLinear,
  scaleUtc,
  select,
  zoom,
  zoomIdentity,
} from 'd3';
import type { D3ZoomEvent, ZoomBehavior, ZoomTransform } from 'd3';
import { API_BASE } from '../common/finance';
import { useCurrency } from '../common/CurrencyContext';
import { downloadCsv } from '../common/csv-export';
import {
  createTradingPriceFormatter,
  historyStats,
  movingAverage,
  parseTradingHistory,
  revealObservationTranslation,
  tradingPeriods,
} from './trading-chart-model';
import type { TradingHistory, TradingPeriod, TradingPoint } from './trading-chart-model';
import './trading-chart.css';

export type { TradingPeriod } from './trading-chart-model';
const historyCache = new Map<string, { at: number; history: TradingHistory }>();
const labels: Record<TradingPeriod, string> = {
  '1d': '1D',
  '5d': '5D',
  '1mo': '1M',
  '6mo': '6M',
  '1y': '1Y',
  '5y': '5Y',
};
const nearestPoint = bisector<TradingPoint, number>((p) => p.time).center;
const EMPTY_POINTS: TradingPoint[] = [];

// Kept the interaction layer in D3 and the data/controls in React; never fabricated ticks between fetched observations.
export function TradingChart({
  symbol,
  kind,
  paused,
  onPeriodChange,
}: {
  symbol: string;
  kind: 'stock' | 'crypto';
  paused: boolean;
  onPeriodChange?: (period: TradingPeriod) => void;
}) {
  const { money, currency, rate, convert } = useCurrency();
  // Preserved meaningful precision for small crypto prices instead of rounding them to zero cents.
  const price = useMemo(() => createTradingPriceFormatter(currency, rate), [currency, rate]);
  const axisPrice = useCallback(
    (value: number) =>
      value !== 0 && Math.abs(convert(value)) < 1 ? price(value) : money(value, true),
    [convert, price, money],
  );
  const [period, setPeriod] = useState<TradingPeriod>('1mo');
  const [data, setData] = useState<{ key: string; history: TradingHistory } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [percent, setPercent] = useState(false);
  const [average, setAverage] = useState(false);
  const [width, setWidth] = useState(900);
  const [transform, setTransform] = useState<ZoomTransform>(zoomIdentity);
  const [hover, setHover] = useState<number | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const overlay = useRef<SVGRectElement>(null);
  const axisX = useRef<SVGGElement>(null),
    axisY = useRef<SVGGElement>(null);
  const zoomBehavior = useRef<ZoomBehavior<SVGRectElement, unknown> | null>(null);
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const key = `${kind}:${symbol}:${period}`;
  const refreshAttempt = useRef(-Infinity);
  useEffect(() => {
    const target = container.current;
    if (!target) return;
    const measure = () => setWidth(Math.max(240, Math.round(target.getBoundingClientRect().width)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort('timeout'), 15000);
    setLoading(true);
    setError('');
    setHover(null);
    setTransform(zoomIdentity);
    const cached = historyCache.get(key);
    const ttl = period === '1d' || period === '5d' ? 60000 : 300000;
    async function load() {
      try {
        if (cached && Date.now() - cached.at < ttl) {
          setData({ key, history: cached.history });
          return;
        }
        const response = await fetch(
          `${API_BASE}/market/${kind === 'crypto' ? 'crypto' : 'stocks'}/${encodeURIComponent(symbol)}/chart?period=${period}`,
          { signal: controller.signal },
        );
        if (!response.ok)
          throw Error(
            'This range is unavailable from the price provider. Try another range or refresh.',
          );
        const history = parseTradingHistory(await response.json(), symbol, period);
        if (controller.signal.aborted) return;
        if (historyCache.size >= 32 && !historyCache.has(key))
          historyCache.delete(historyCache.keys().next().value!);
        historyCache.set(key, { at: Date.now(), history });
        setData({ key, history });
      } catch (failure) {
        if (!controller.signal.aborted || controller.signal.reason === 'timeout')
          setError(
            controller.signal.reason === 'timeout'
              ? 'Price history took too long to load. Refresh to try again.'
              : failure instanceof Error
                ? failure.message
                : 'Price history is unavailable.',
          );
      } finally {
        window.clearTimeout(timeout);
        if (!controller.signal.aborted || controller.signal.reason === 'timeout') setLoading(false);
      }
    }
    void load();
    return () => {
      window.clearTimeout(timeout);
      controller.abort('replaced');
    };
  }, [key, symbol, kind, period, refresh]);
  // Matched the entire request identity so a stock and coin sharing a symbol could never borrow each other's result.
  const current = data?.key === key ? data.history : null;
  const points = current?.points ?? EMPTY_POINTS;
  const stats = useMemo(() => historyStats(points), [points]);
  const sma = useMemo(() => movingAverage(points), [points]);
  const height = width < 520 ? 310 : 385;
  const margin = { left: 14, top: 26, bottom: 35, right: width < 520 ? 70 : 86 };
  const innerWidth = Math.max(80, width - margin.left - margin.right),
    innerHeight = height - margin.top - margin.bottom;
  const baseX = useMemo(() => {
    const first = points[0]?.time ?? 0,
      last = points.at(-1)?.time ?? 1;
    return scaleUtc()
      .domain(first === last ? [first - 3600000, last + 3600000] : [first, last])
      .range([margin.left, margin.left + innerWidth]);
  }, [points, margin.left, innerWidth]);
  const x = useMemo(() => transform.rescaleX(baseX), [baseX, transform]);
  const normalized = useCallback(
    (value: number) => (percent && stats ? (value / stats.first.close - 1) * 100 : value),
    [percent, stats],
  );
  // Included the enabled trailing average in the visible domain and reused geometry during crosshair-only updates.
  const y = useMemo(() => {
    const domain = x.domain();
    const indices = points.flatMap((p, index) =>
      p.time >= +domain[0] && p.time <= +domain[1] ? [index] : [],
    );
    const included = indices.length ? indices : points.map((_, i) => i);
    const values = included.flatMap((i) => [
      normalized(points[i].close),
      ...(average && sma[i] !== null ? [normalized(sma[i]!)] : []),
    ]);
    const low = Math.min(...values),
      high = Math.max(...values);
    const padding = Math.max((high - low) * 0.12, (Math.abs(high) || 1) * 0.002);
    return scaleLinear()
      .domain(Number.isFinite(low) ? [low - padding, high + padding] : [0, 1])
      .range([margin.top + innerHeight, margin.top])
      .nice(5);
  }, [x, points, normalized, average, sma, innerHeight, margin.top]);
  const changePositive = (stats?.change ?? 0) >= 0;
  const color = changePositive ? 'var(--color-mint)' : 'var(--color-coral)';
  const paths = useMemo(
    () => ({
      price:
        line<TradingPoint>()
          .x((p) => x(p.time))
          .y((p) => y(normalized(p.close)))(points) ?? '',
      fill:
        area<TradingPoint>()
          .x((p) => x(p.time))
          .y0(margin.top + innerHeight)
          .y1((p) => y(normalized(p.close)))(points) ?? '',
      average:
        line<{ point: TradingPoint; value: number | null }>()
          .defined((p) => p.value !== null)
          .x((p) => x(p.point.time))
          .y((p) => y(normalized(p.value!)))(
          points.map((point, index) => ({ point, value: sma[index] })),
        ) ?? '',
    }),
    [points, x, y, normalized, sma, innerHeight, margin.top],
  );
  const date = useCallback(
    (time: number, full = false) =>
      new Intl.DateTimeFormat('en-US', {
        timeZone:
          kind === 'stock' && (period === '1d' || period === '5d') ? 'America/New_York' : 'UTC',
        month: 'short',
        day: 'numeric',
        ...(full ? { year: 'numeric' as const } : {}),
        ...(period === '1d' || period === '5d'
          ? { hour: 'numeric' as const, minute: '2-digit' as const }
          : {}),
      }).format(time),
    [kind, period],
  );
  useEffect(() => {
    if (!overlay.current) return;
    const target = select(overlay.current);
    const behavior = zoom<SVGRectElement, unknown>()
      .scaleExtent([1, 32])
      .extent([
        [margin.left, margin.top],
        [margin.left + innerWidth, margin.top + innerHeight],
      ])
      .translateExtent([
        [margin.left, margin.top],
        [margin.left + innerWidth, margin.top + innerHeight],
      ])
      .on('zoom', (event: D3ZoomEvent<SVGRectElement, unknown>) => {
        setTransform(event.transform);
        setHover(null);
      });
    zoomBehavior.current = behavior;
    target.call(behavior).call(behavior.transform, zoomIdentity);
    return () => {
      target.on('.zoom', null);
      zoomBehavior.current = null;
    };
  }, [key, innerWidth, innerHeight, margin.left, margin.top]);
  useEffect(() => {
    if (!axisX.current || !axisY.current) return;
    select(axisX.current).call(
      axisBottom(x)
        .ticks(Math.max(2, Math.floor(innerWidth / 115)))
        .tickSize(0)
        .tickPadding(15)
        .tickFormat((value) => date(+value)),
    );
    select(axisY.current).call(
      axisRight(y)
        .ticks(5)
        .tickSize(-innerWidth)
        .tickPadding(10)
        .tickFormat((value) =>
          percent ? `${Number(value).toFixed(1)}%` : axisPrice(Number(value)),
        ),
    );
  }, [x, y, innerWidth, percent, axisPrice, date]);
  const inspected = hover === null ? null : points[hover];
  function changeZoom(scale: number) {
    if (overlay.current && zoomBehavior.current)
      select(overlay.current).call(zoomBehavior.current.scaleBy, scale);
  }
  function resetZoom() {
    if (overlay.current && zoomBehavior.current)
      select(overlay.current).call(zoomBehavior.current.transform, zoomIdentity);
  }
  function refreshHistory() {
    if (Date.now() - refreshAttempt.current < 5000) return;
    refreshAttempt.current = Date.now();
    historyCache.delete(key);
    setRefresh((value) => value + 1);
  }
  const latestVisible =
    !!stats && x(stats.last.time) >= margin.left && x(stats.last.time) <= margin.left + innerWidth;
  return (
    <section
      className={`trading-chart ${paused ? 'tc-paused' : ''}`}
      aria-label={`${symbol} interactive price chart`}
    >
      <header className="tc-header">
        <div className="tc-price-block">
          <span>
            {inspected ? date(inspected.time, true) : 'Last observation in selected range'}
          </span>
          <strong style={{ color }}>{stats ? price((inspected ?? stats.last).close) : '—'}</strong>
          <small style={{ color }}>
            {stats && points.length > 1
              ? `${stats.change >= 0 ? '+' : ''}${price(stats.change)} · ${stats.changePercent >= 0 ? '+' : ''}${stats.changePercent.toFixed(2)}%`
              : stats
                ? 'One closing-price observation'
                : 'Awaiting price history'}
            {points.length > 1 && <span> range change</span>}
          </small>
        </div>
        <div className="tc-periods" aria-label={`${symbol} trading chart timeframe`}>
          {tradingPeriods.map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={value === period}
              onClick={() => {
                setPeriod(value);
                onPeriodChange?.(value);
              }}
            >
              {labels[value]}
            </button>
          ))}
        </div>
      </header>
      <div className="tc-tools">
        <div className="tc-segment" aria-label="Price chart measurement">
          <button type="button" aria-pressed={!percent} onClick={() => setPercent(false)}>
            Price · {currency}
          </button>
          <button type="button" aria-pressed={percent} onClick={() => setPercent(true)}>
            Return %
          </button>
        </div>
        <label title="A complete 20-observation window is needed before the average appears">
          <input
            type="checkbox"
            disabled={!stats}
            checked={average}
            onChange={(e) => setAverage(e.target.checked)}
          />
          20-point average
        </label>
        <div className="tc-zoom-tools">
          <button
            type="button"
            aria-label="Zoom price chart in"
            disabled={!stats}
            onClick={() => changeZoom(1.5)}
          >
            ＋
          </button>
          <button
            type="button"
            aria-label="Zoom price chart out"
            disabled={!stats}
            onClick={() => changeZoom(1 / 1.5)}
          >
            −
          </button>
          <button type="button" disabled={!stats} onClick={resetZoom}>
            Reset view
          </button>
          <button type="button" disabled={loading} onClick={refreshHistory}>
            Refresh chart
          </button>
        </div>
      </div>
      <div className="tc-plot" ref={container} aria-busy={loading}>
        <svg
          ref={svg}
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height={height}
          role="group"
          aria-label={`${symbol}: ${points.length} fetched closing prices. Scroll to zoom, drag to pan, use arrow keys to inspect observations.`}
        >
          <defs>
            <linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity=".18" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
            <clipPath id={`${id}-clip`}>
              <rect x={margin.left} y={margin.top} width={innerWidth} height={innerHeight} />
            </clipPath>
          </defs>
          <g
            ref={axisY}
            transform={`translate(${margin.left + innerWidth},0)`}
            className="tc-y-axis"
          />
          <g
            ref={axisX}
            transform={`translate(0,${margin.top + innerHeight})`}
            className="tc-x-axis"
          />
          {!!stats && (
            <g clipPath={`url(#${id}-clip)`}>
              <line
                x1={margin.left}
                x2={margin.left + innerWidth}
                y1={y(normalized(stats.first.close))}
                y2={y(normalized(stats.first.close))}
                className="tc-baseline"
              />
              <path d={paths.fill} fill={`url(#${id}-fill)`} />
              <path
                key={key}
                d={paths.price}
                fill="none"
                stroke={color}
                strokeWidth="2.2"
                className="tc-price-line"
                pathLength={1}
              />
              {average && <path d={paths.average} className="tc-average" />}
              {latestVisible && (
                <g
                  transform={`translate(${x(stats.last.time)},${y(normalized(stats.last.close))})`}
                >
                  <circle r="8" fill="none" stroke={color} className="tc-last-halo" />
                  <circle r="3" fill={color} />
                </g>
              )}
              {inspected && (
                <g>
                  <line
                    x1={x(inspected.time)}
                    x2={x(inspected.time)}
                    y1={margin.top}
                    y2={margin.top + innerHeight}
                    className="tc-crosshair"
                  />
                  <line
                    x1={margin.left}
                    x2={margin.left + innerWidth}
                    y1={y(normalized(inspected.close))}
                    y2={y(normalized(inspected.close))}
                    className="tc-crosshair"
                  />
                  <circle
                    cx={x(inspected.time)}
                    cy={y(normalized(inspected.close))}
                    r="4"
                    fill={color}
                    stroke="var(--color-raised)"
                    strokeWidth="2"
                  />
                </g>
              )}
            </g>
          )}
          <rect
            ref={overlay}
            x={margin.left}
            y={margin.top}
            width={innerWidth}
            height={innerHeight}
            fill="transparent"
            className="tc-interaction"
            tabIndex={stats ? 0 : -1}
            role="slider"
            aria-disabled={!stats}
            aria-orientation="horizontal"
            aria-label="Inspect price observations"
            aria-valuemin={1}
            aria-valuemax={Math.max(1, points.length)}
            aria-valuenow={(hover ?? Math.max(0, points.length - 1)) + 1}
            aria-valuetext={
              stats
                ? `${date((inspected ?? stats.last).time, true)}, ${price((inspected ?? stats.last).close)}`
                : 'No prices loaded'
            }
            onPointerMove={(event) => {
              if (!svg.current || !points.length || event.buttons) return;
              const [px] = pointer(event.nativeEvent, svg.current);
              setHover(nearestPoint(points, +x.invert(px)));
            }}
            onPointerDown={(event) => {
              if (event.pointerType === 'touch' && svg.current && points.length) {
                const [px] = pointer(event.nativeEvent, svg.current);
                setHover(nearestPoint(points, +x.invert(px)));
              }
            }}
            onPointerLeave={(event) => {
              if (event.pointerType !== 'touch') setHover(null);
            }}
            onFocus={() => {
              if (points.length) setHover(points.length - 1);
            }}
            onKeyDown={(event) => {
              if (
                !points.length ||
                ![
                  'ArrowLeft',
                  'ArrowRight',
                  'ArrowUp',
                  'ArrowDown',
                  'Home',
                  'End',
                  'Escape',
                ].includes(event.key)
              )
                return;
              event.preventDefault();
              if (event.key === 'Escape') {
                setHover(null);
                return;
              }
              const increment = event.shiftKey ? 10 : 1;
              const index =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? points.length - 1
                    : Math.max(
                        0,
                        Math.min(
                          points.length - 1,
                          (hover ?? points.length - 1) +
                            (event.key === 'ArrowLeft' || event.key === 'ArrowDown'
                              ? -increment
                              : increment),
                        ),
                      );
              const px = x(points[index].time),
                left = margin.left,
                right = margin.left + innerWidth;
              if (overlay.current && zoomBehavior.current && (px < left || px > right)) {
                const tx = revealObservationTranslation(px, left, right, transform.k, transform.x);
                select(overlay.current).call(
                  zoomBehavior.current.transform,
                  zoomIdentity.translate(tx, transform.y).scale(transform.k),
                );
              }
              setHover(index);
            }}
          />
        </svg>
        {(loading || error) && (
          <div className="tc-status" role="status">
            <span className={loading ? 'tc-loading-bar' : ''} aria-hidden="true" />
            <strong>{loading ? `Loading ${symbol} price history…` : error}</strong>
            {!loading && (
              <button type="button" onClick={refreshHistory}>
                Retry price history
              </button>
            )}
          </div>
        )}
      </div>
      <div className="tc-chart-meta">
        <span>Scroll to zoom · drag to pan · arrow keys to inspect</span>
        <span>
          {transform.k > 1.01 ? `${transform.k.toFixed(1)}× zoom` : 'Full range'}
          {average
            ? points.length >= 20
              ? ' · 20-observation SMA'
              : ' · SMA needs 20 observations'
            : ''}
        </span>
      </div>
      {stats && (
        <div className="tc-range-stats">
          <div>
            <span>First close</span>
            <strong>{price(stats.first.close)}</strong>
          </div>
          <div>
            <span>Highest close</span>
            <strong>{price(stats.high)}</strong>
          </div>
          <div>
            <span>Lowest close</span>
            <strong>{price(stats.low)}</strong>
          </div>
          <div>
            <span>Observations</span>
            <strong>{points.length.toLocaleString()}</strong>
          </div>
        </div>
      )}
      <footer className="tc-footer">
        <p>
          {stats
            ? `${date(stats.first.time, true)} – ${date(stats.last.time, true)} · ${current?.interval || 'Available'} closing-price observations. `
            : ''}
          {kind === 'stock'
            ? `${current?.adjusted ? 'Adjusted' : 'Available'} closing prices; intraday times are Eastern Time.`
            : 'Crypto dates are shown in UTC.'}{' '}
          {current?.fetchedAt ? `Fetched ${new Date(current.fetchedAt).toLocaleString()}. ` : ''}{' '}
          {current?.stale ? 'Showing cached history while the provider is unavailable. ' : ''}Quotes
          may be delayed. This chart does not execute trades.
        </p>
        <button
          type="button"
          disabled={!stats || loading || !!error}
          onClick={() =>
            downloadCsv(
              [
                ['FinApp price history'],
                ['Symbol', symbol],
                ['Asset type', kind],
                ['Period', period],
                ['Currency', 'USD'],
                ['Series', 'Closing prices; not trade executions'],
                ['Fetched at', current?.fetchedAt ?? 'Unavailable'],
                ['Adjusted', current?.adjusted ?? false],
                ['Cached fallback', current?.stale ?? false],
                [],
                ['Timestamp', 'Close (USD)', '20-point average (USD)'],
                ...points.map((point, index) => [point.date, point.close, sma[index]]),
              ],
              `finapp-${symbol}-${period}-prices.csv`,
            )
          }
        >
          Export chart CSV ↓
        </button>
      </footer>
    </section>
  );
}
