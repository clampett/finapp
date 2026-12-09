import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import { API_BASE } from '../common/finance';
import { useCurrency } from '../common/CurrencyContext';
import { downloadCsv } from '../common/csv-export';
import {
  DEFAULT_WATCHLIST,
  MARKET_CATALOG,
  MAX_WATCHLIST,
  filterCatalog,
  instrumentKey,
  normalizeInstrument,
  readWatchlist,
  saveWatchlist,
} from './market-desk-data';
import type { Instrument } from './market-desk-model';
import { useMarketDeskData } from './useMarketDeskData';
import type { Holding } from './portfolio';
import { MarketComparison, MarketSparkline, PortfolioMap } from './MarketDeskVisuals';
import { createTradingPriceFormatter } from './trading-chart-model';
import './market-desk.css';

const TradingChart = lazy(() =>
  import('./TradingChart').then((module) => ({ default: module.TradingChart })),
);
const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
const changeClass = (value?: number) =>
  value === undefined ? '' : value < 0 ? 'md-negative' : value > 0 ? 'md-positive' : '';

function MarketClock() {
  const [time, setTime] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) setTime(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="md-clock">
      <i aria-hidden="true" />
      New York{' '}
      <time>
        {time.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour12: false })}
      </time>
    </span>
  );
}

// Kept research/watchlist actions separate from portfolio writes and used one bounded page of fetched charts.
export function MarketDesk({
  storageKey,
  holdings,
  onAddHolding,
}: {
  storageKey: string;
  holdings: Holding[];
  onAddHolding: (symbol: string) => void;
}) {
  const { currency, rate } = useCurrency();
  // Retained meaningful precision for sub-cent instruments throughout the research workspace.
  const price = useMemo(() => createTradingPriceFormatter(currency, rate), [currency, rate]);
  const [watchlist, setWatchlist] = useState(() => readWatchlist(storageKey));
  const [selected, setSelected] = useState<Instrument>(
    () => readWatchlist(storageKey)[0] ?? DEFAULT_WATCHLIST[0],
  );
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'all' | 'stock' | 'crypto'>('all');
  const [remote, setRemote] = useState<{ query: string; items: Instrument[] }>({
    query: '',
    items: [],
  });
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [focused, setFocused] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [notice, setNotice] = useState('');
  const [page, setPage] = useState(0);
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const [reduced, setReduced] = useState(
    () =>
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [deckSize, setDeckSize] = useState({ width: 1000, visible: 3 });
  const [compare, setCompare] = useState(() =>
    readWatchlist(storageKey).slice(0, 3).map(instrumentKey),
  );
  const [sort, setSort] = useState<'name' | 'move'>('name');
  const deck = useRef<HTMLDivElement>(null);
  const chart = useRef<HTMLElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const listId = useId().replace(/:/g, '');
  const filtered = watchlist.filter((item) => kind === 'all' || item.kind === kind);
  const pages = Math.max(1, Math.ceil(filtered.length / 8));
  const currentPage = Math.min(page, pages - 1);
  const visibleItems = filtered.slice(currentPage * 8, currentPage * 8 + 8);
  const selectionKey = instrumentKey(selected);
  // Reserved capacity for cross-page comparisons while keeping every visible card within the 12-chart budget.
  const requestItems = [
    ...new Map(
      [
        selected,
        ...watchlist.filter((item) => compare.includes(instrumentKey(item))),
        ...visibleItems,
      ].map((item) => [instrumentKey(item), item]),
    ).values(),
  ];
  const data = useMarketDeskData(requestItems, storageKey);
  const snapshots = data.snapshots;
  const known = visibleItems.flatMap((item) =>
    snapshots[instrumentKey(item)] ? [snapshots[instrumentKey(item)]] : [],
  );
  const up = known.filter((s) => s.change > 0).length,
    down = known.filter((s) => s.change < 0).length;
  const searchItems = useMemo(() => {
    const items = [
      ...filterCatalog(query, kind, 10),
      ...(remote.query === query
        ? remote.items.filter((item) => kind === 'all' || item.kind === kind)
        : []),
    ];
    const unique = new Map(items.map((item) => [instrumentKey(item), item]));
    return [...unique.values()]
      .sort(
        (a, b) =>
          Number(b.symbol === query.toUpperCase()) - Number(a.symbol === query.toUpperCase()),
      )
      .slice(0, 12);
  }, [query, kind, remote]);
  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setReduced(preference.matches);
    preference.addEventListener('change', change);
    return () => preference.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    const target = deck.current;
    if (!target) return;
    const resize = () => {
      const width = target.getBoundingClientRect().width;
      setDeckSize({ width, visible: width >= 900 ? 3 : width >= 570 ? 2 : 1 });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  const maxSlide = Math.max(0, visibleItems.length - deckSize.visible);
  const currentSlide = Math.min(slide, maxSlide);
  useEffect(() => {
    if (paused || reduced || hovered || focusWithin || maxSlide === 0) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setSlide((value) => (value >= maxSlide ? 0 : value + 1));
    }, 6500);
    return () => window.clearInterval(timer);
  }, [paused, reduced, hovered, focusWithin, maxSlide]);
  useEffect(() => {
    const controller = new AbortController();
    if (query.trim().length < 2) {
      setSearching(false);
      setSearchError('');
      return;
    }
    setSearching(true);
    setSearchError('');
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(
          `${API_BASE}/market/stocks/search?q=${encodeURIComponent(query.trim())}`,
          { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) },
        );
        if (!response.ok)
          throw Error(
            'Provider search is unavailable. Try a suggested symbol or enter an exact ticker.',
          );
        const body: unknown = await response.json();
        if (!Array.isArray(body) || body.length > 30)
          throw Error('Symbol search returned an invalid list.');
        const items = body
          .filter(
            (item) =>
              item &&
              typeof item === 'object' &&
              (item as { currency?: unknown }).currency === 'USD',
          )
          .map(normalizeInstrument)
          .filter((value): value is Instrument => value !== null);
        if (!controller.signal.aborted) setRemote({ query, items });
      } catch (error) {
        if (!controller.signal.aborted)
          setSearchError(error instanceof Error ? error.message : 'Symbol search unavailable.');
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key !== `finapp-market-watchlist-v1:${storageKey}` && event.key !== null) return;
      const next = readWatchlist(storageKey);
      setWatchlist(next);
      setPage(0);
      setSlide(0);
      setCompare((current) =>
        current.filter((key) => next.some((item) => instrumentKey(item) === key)),
      );
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [storageKey]);
  function selectInstrument(item: Instrument, scroll = false) {
    setSelected(item);
    setQuery('');
    setFocused(false);
    setHighlight(0);
    if (scroll)
      requestAnimationFrame(() =>
        chart.current?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' }),
      );
  }
  function save(next: Instrument[]) {
    try {
      const saved = saveWatchlist(storageKey, next);
      setWatchlist(saved);
      setNotice('Watchlist saved to this profile.');
      return true;
    } catch {
      setNotice('Browser storage could not save the watchlist. Your previous list is unchanged.');
      return false;
    }
  }
  function add(item: Instrument) {
    if (watchlist.some((value) => instrumentKey(value) === instrumentKey(item))) {
      setNotice(`${item.symbol} is already on your watchlist.`);
      return;
    }
    if (watchlist.length >= MAX_WATCHLIST) {
      setNotice(`Your watchlist holds up to ${MAX_WATCHLIST} symbols. Remove one to add another.`);
      return;
    }
    if (save([...watchlist, item])) {
      setPage(Math.floor(watchlist.length / 8));
      setSlide(0);
      setKind('all');
    }
  }
  function remove(item: Instrument) {
    if (save(watchlist.filter((value) => instrumentKey(value) !== instrumentKey(item)))) {
      setSlide(0);
      setCompare((current) => current.filter((key) => key !== instrumentKey(item)));
    }
  }
  function toggleCompare(key: string) {
    setCompare((current) =>
      current.includes(key)
        ? current.filter((k) => k !== key)
        : current.length < 3
          ? [...current, key]
          : current,
    );
  }
  const watched = watchlist.some((item) => instrumentKey(item) === selectionKey);
  const table = [...visibleItems].sort((a, b) =>
    sort === 'move'
      ? (snapshots[instrumentKey(b)]?.change ?? -Infinity) -
        (snapshots[instrumentKey(a)]?.change ?? -Infinity)
      : a.symbol.localeCompare(b.symbol),
  );
  return (
    <section
      className={`market-desk ${paused ? 'md-paused' : ''}`}
      aria-label="Investment market workspace"
    >
      <header className="md-masthead">
        <div>
          <div className="md-overline">
            <span className="md-accent-line" />
            MARKETS & PORTFOLIO
            <MarketClock />
          </div>
          <h1>Investment workspace</h1>
          <p>
            Research US-listed stocks and funds, follow digital assets, and understand your
            positions.
          </p>
        </div>
        <div className="md-header-actions">
          <button type="button" aria-pressed={paused} onClick={() => setPaused(!paused)}>
            {paused ? 'Resume market motion' : 'Pause market motion'}
          </button>
          <button
            type="button"
            disabled={data.loading}
            onClick={() => {
              if (!data.refresh())
                setNotice(
                  'Charts were just refreshed. Please wait a few seconds before refreshing again.',
                );
            }}
          >
            ↻ Refresh watchlist
          </button>
        </div>
      </header>
      <div className="md-search-row">
        <div
          className="md-search"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
          }}
        >
          <label htmlFor={`search-${listId}`}>
            <span aria-hidden="true">⌕</span>
            <input
              ref={searchInput}
              id={`search-${listId}`}
              type="search"
              role="combobox"
              aria-label="Search market symbols"
              aria-expanded={focused && query.length > 0}
              aria-controls={focused && query ? listId : undefined}
              aria-autocomplete="list"
              aria-activedescendant={
                focused && query && searchItems[highlight] ? `${listId}-${highlight}` : undefined
              }
              value={query}
              maxLength={64}
              placeholder="Search a company, US ticker or cryptocurrency"
              onFocus={() => setFocused(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setFocused(true);
                setHighlight(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setFocused(false);
                  return;
                }
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  setFocused(true);
                  setHighlight((value) =>
                    Math.max(
                      0,
                      Math.min(searchItems.length - 1, value + (e.key === 'ArrowDown' ? 1 : -1)),
                    ),
                  );
                }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (searchItems[highlight]) selectInstrument(searchItems[highlight], true);
                  else {
                    const raw = query.trim().toUpperCase();
                    const item = normalizeInstrument({
                      symbol: kind === 'crypto' ? raw.replace(/-USD$/, '') : raw,
                      kind: kind === 'crypto' ? 'crypto' : 'stock',
                      name: raw,
                    });
                    if (item) selectInstrument(item, true);
                  }
                }
              }}
            />
          </label>
          {focused && query && (
            <div className="md-search-menu">
              <div className="md-search-status">
                {searching
                  ? 'Searching symbol coverage…'
                  : `${searchItems.length} matching instruments`}
              </div>
              <ul id={listId} role="listbox" aria-label="Market symbol results">
                {searchItems.map((item, index) => (
                  <li
                    key={instrumentKey(item)}
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={highlight === index}
                  >
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => selectInstrument(item, true)}
                    >
                      <span
                        className={`md-symbol-icon ${item.kind === 'crypto' ? 'md-crypto-icon' : ''}`}
                      >
                        {item.symbol.slice(0, 1)}
                      </span>
                      <strong>
                        {item.symbol}
                        <small>{item.name}</small>
                      </strong>
                      <span>{item.kind === 'crypto' ? 'Crypto' : 'US listing'}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {searchError && <p>{searchError}</p>}
              {!searchItems.length && !searching && (
                <p>No matches. Enter an exact ticker and press Enter to check its availability.</p>
              )}
            </div>
          )}
        </div>
        <div className="md-filter" aria-label="Watchlist market type">
          {(['all', 'stock', 'crypto'] as const).map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={kind === value}
              onClick={() => {
                setKind(value);
                setPage(0);
                setSlide(0);
                setHighlight(0);
              }}
            >
              {value === 'all' ? 'All markets' : value === 'stock' ? 'US stocks & ETFs' : 'Crypto'}
            </button>
          ))}
        </div>
      </div>
      <div className="md-data-note">
        <span>Fetched price history · not a live order book</span>
        <span>
          {MARKET_CATALOG.filter((i) => i.kind === 'stock').length} stock/fund suggestions ·{' '}
          {MARKET_CATALOG.filter((i) => i.kind === 'crypto').length} crypto suggestions · more
          through provider search
        </span>
      </div>
      {notice && (
        <p role="status" className="md-notice">
          {notice}
        </p>
      )}
      {data.error && (
        <p role="status" className="md-warning">
          {data.error}
        </p>
      )}
      <div className="md-ticker-window" aria-label="Watchlist price ticker">
        <div className="md-ticker-track">
          {[0, 1].map((copy) => (
            <div key={copy} className="md-ticker-group" aria-hidden={copy === 1 ? true : undefined}>
              {known.length ? (
                known.map((s) => (
                  <span key={instrumentKey(s)}>
                    <strong>{s.symbol}</strong>
                    <b>{price(s.last)}</b>
                    <i className={changeClass(s.change)}>
                      {signed(s.change)} <small>1M</small>
                    </i>
                  </span>
                ))
              ) : (
                <span>Watchlist prices will appear after their history is fetched.</span>
              )}
            </div>
          ))}
        </div>
      </div>
      <section className="md-carousel-section" aria-label="Market chart carousel">
        <div className="md-section-heading">
          <div>
            <span className="md-eyebrow">WATCHLIST / 1 MONTH</span>
            <h2>Markets in focus</h2>
          </div>
          <div className="md-carousel-controls">
            <span>
              {visibleItems.length
                ? `${currentSlide + 1}–${Math.min(visibleItems.length, currentSlide + deckSize.visible)} of ${visibleItems.length}`
                : 'Empty watchlist'}
            </span>
            <button
              type="button"
              aria-label="Previous market charts"
              disabled={currentSlide === 0}
              onClick={() => setSlide(Math.max(0, currentSlide - 1))}
            >
              ←
            </button>
            <button
              type="button"
              aria-label="Next market charts"
              disabled={currentSlide === maxSlide}
              onClick={() => setSlide(Math.min(maxSlide, currentSlide + 1))}
            >
              →
            </button>
          </div>
        </div>
        <div
          ref={deck}
          className="md-carousel-window"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocus={() => setFocusWithin(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setFocusWithin(false);
          }}
        >
          <div
            className="md-carousel-track"
            style={
              {
                transform: `translateX(-${(currentSlide * (deckSize.width + 16)) / deckSize.visible}px)`,
                '--md-visible': deckSize.visible,
              } as React.CSSProperties
            }
          >
            {visibleItems.map((item, index) => {
              const s = snapshots[instrumentKey(item)];
              const inView = index >= currentSlide && index < currentSlide + deckSize.visible;
              return (
                <button
                  key={instrumentKey(item)}
                  type="button"
                  className={`md-market-card ${instrumentKey(item) === selectionKey ? 'md-card-selected' : ''}`}
                  tabIndex={inView ? 0 : -1}
                  aria-hidden={!inView || undefined}
                  aria-pressed={selectionKey === instrumentKey(item)}
                  aria-label={`Open ${item.symbol} chart`}
                  onClick={() => selectInstrument(item, true)}
                >
                  <div className="md-card-head">
                    <span
                      className={`md-symbol-icon ${item.kind === 'crypto' ? 'md-crypto-icon' : ''}`}
                    >
                      {item.symbol.slice(0, 1)}
                    </span>
                    <div>
                      <strong>{item.symbol}</strong>
                      <span>{item.name}</span>
                    </div>
                    <small>{item.kind === 'crypto' ? 'CRYPTO' : 'US'}</small>
                  </div>
                  <div className="md-card-price">
                    <strong>{s ? price(s.last) : '—'}</strong>
                    <span className={changeClass(s?.change)}>
                      {s ? signed(s.change) : data.loading ? 'Fetching…' : 'Unavailable'}
                    </span>
                  </div>
                  <MarketSparkline snapshot={s} />
                  <footer>
                    <span>
                      {s ? `As of ${s.date.slice(0, 10)}` : 'No invented price history'}
                      {s?.stale ? ' · cached' : ''}
                    </span>
                    <span>Open chart ↗</span>
                  </footer>
                </button>
              );
            })}
          </div>
        </div>
        {!visibleItems.length && (
          <div className="md-empty">
            Add symbols from search to build your watchlist.
            {watchlist.length === 0 && (
              <button type="button" onClick={() => save(DEFAULT_WATCHLIST)}>
                Restore starter watchlist
              </button>
            )}
          </div>
        )}
        <div className="md-carousel-footer">
          <div className="md-breadth">
            <span>Visible watchlist direction</span>
            <div aria-hidden="true">
              <i style={{ width: `${known.length ? (up / known.length) * 100 : 0}%` }} />
              <b style={{ width: `${known.length ? (down / known.length) * 100 : 0}%` }} />
            </div>
            <small>
              {up} up · {down} down · {known.length} priced / 1M
            </small>
          </div>
          <div className="md-page-controls">
            <button
              type="button"
              disabled={currentPage === 0}
              onClick={() => {
                setPage(currentPage - 1);
                setSlide(0);
              }}
            >
              Previous page
            </button>
            <span>
              {currentPage + 1} / {pages}
            </span>
            <button
              type="button"
              disabled={currentPage === pages - 1}
              onClick={() => {
                setPage(currentPage + 1);
                setSlide(0);
              }}
            >
              Next page
            </button>
          </div>
        </div>
      </section>
      <section
        ref={chart}
        className="md-panel md-research"
        aria-label="Selected instrument research"
      >
        <div className="md-research-heading">
          <div className="md-research-name">
            <span
              className={`md-symbol-icon ${selected.kind === 'crypto' ? 'md-crypto-icon' : ''}`}
            >
              {selected.symbol.slice(0, 1)}
            </span>
            <div>
              <span className="md-eyebrow">
                {selected.kind === 'crypto' ? 'DIGITAL ASSET / USD PAIR' : 'US-LISTED SECURITY'}
              </span>
              <h2>
                {selected.symbol}
                <span>{selected.name}</span>
              </h2>
            </div>
          </div>
          <div className="md-header-actions">
            <button
              type="button"
              onClick={() => (watched ? remove(selected) : add(selected))}
              aria-pressed={watched}
            >
              {watched ? '★ Watching' : '☆ Add to watchlist'}
            </button>
            {selected.kind === 'stock' && (
              <button type="button" onClick={() => onAddHolding(selected.symbol)}>
                Add to holdings ↘
              </button>
            )}
          </div>
        </div>
        <Suspense fallback={<div className="md-empty">Loading interactive chart…</div>}>
          <TradingChart
            key={selectionKey}
            symbol={selected.symbol}
            kind={selected.kind}
            paused={paused}
          />
        </Suspense>
        <div className="md-quick-picks">
          <span>Research another market</span>
          {['SPY', 'QQQ', 'IWM', 'TLT', 'GLD', 'BTC', 'ETH'].map((symbol) => {
            const item = MARKET_CATALOG.find((i) => i.symbol === symbol)!;
            return (
              <button type="button" key={symbol} onClick={() => selectInstrument(item)}>
                {symbol}
              </button>
            );
          })}
        </div>
      </section>
      <div className="md-lower-grid">
        <section className="md-panel md-watchlist" aria-label="Research watchlist">
          <div className="md-panel-heading">
            <div>
              <span className="md-eyebrow">RESEARCH LIST</span>
              <h3>
                Your watchlist{' '}
                <span>
                  {watchlist.length}/{MAX_WATCHLIST}
                </span>
              </h3>
              <p>Watchlists track prices. They do not change your holdings.</p>
            </div>
            <button
              type="button"
              disabled={!known.length}
              onClick={() =>
                downloadCsv(
                  [
                    ['FinApp watchlist / fetched 1M price history'],
                    ['Amounts in USD; indicative fetched prices.'],
                    [
                      'Symbol',
                      'Name',
                      'Type',
                      'Last USD close',
                      '1M price change (%)',
                      'Observation date',
                      'Fetched UTC',
                      'Cached',
                    ],
                    ...visibleItems.map((item) => {
                      const s = snapshots[instrumentKey(item)];
                      return [
                        item.symbol,
                        item.name,
                        item.kind,
                        s?.last,
                        s?.change,
                        s?.date,
                        s ? new Date(s.fetchedAt).toISOString() : '',
                        s?.stale ?? 'Unavailable',
                      ];
                    }),
                  ],
                  'finapp-watchlist.csv',
                )
              }
            >
              Export CSV ↓
            </button>
          </div>
          <div className="md-watchlist-controls">
            <span>
              Page {currentPage + 1} · {compare.length}/3 compared
            </span>
            <button type="button" disabled={!compare.length} onClick={() => setCompare([])}>
              Clear comparison
            </button>
            <label>
              Sort
              <select
                aria-label="Sort market watchlist"
                value={sort}
                onChange={(e) => setSort(e.target.value as typeof sort)}
              >
                <option value="name">Symbol</option>
                <option value="move">1M price move</option>
              </select>
            </label>
          </div>
          <div className="md-table-scroll" tabIndex={0} aria-label="Scrollable research watchlist">
            <table>
              <thead>
                <tr>
                  <th>Compare</th>
                  <th>Symbol</th>
                  <th>Last close · {currency}</th>
                  <th>1M move</th>
                  <th>
                    <span className="sr-only">Remove symbol</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {table.map((item) => {
                  const key = instrumentKey(item),
                    s = snapshots[key];
                  return (
                    <tr key={key} className={selectionKey === key ? 'md-row-selected' : ''}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Compare ${item.symbol}`}
                          checked={compare.includes(key)}
                          disabled={!compare.includes(key) && compare.length >= 3}
                          onChange={() => toggleCompare(key)}
                        />
                      </td>
                      <td>
                        <button type="button" onClick={() => selectInstrument(item, true)}>
                          <strong>{item.symbol}</strong>
                          <small>
                            {item.kind === 'crypto' ? 'Crypto' : (item.sector ?? 'US listing')}
                          </small>
                        </button>
                      </td>
                      <td>
                        {s ? price(s.last) : '—'}
                        {s?.stale && <small>Cached</small>}
                      </td>
                      <td className={changeClass(s?.change)}>
                        {s ? signed(s.change) : 'Unavailable'}
                      </td>
                      <td>
                        <button
                          type="button"
                          aria-label={`Remove ${item.symbol} from watchlist`}
                          onClick={() => remove(item)}
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
        <PortfolioMap holdings={holdings} onSelect={(item) => selectInstrument(item, true)} />
      </div>
      <MarketComparison
        snapshots={compare.flatMap((key) => (snapshots[key] ? [snapshots[key]] : []))}
      />
      <details className="md-coverage md-panel">
        <summary>
          Explore supported markets <span>{MARKET_CATALOG.length} discovery suggestions</span>
        </summary>
        <p>
          Search by company name or exact ticker for additional US-priced listings and USD crypto
          pairs. The discovery list is a starting point, not a fixed whitelist. Availability depends
          on the provider. Up to 24 watchlist symbols and 25 stock holdings are tracked per profile.
        </p>
        <div className="md-discovery-grid">
          {Object.entries(
            MARKET_CATALOG.reduce<Record<string, Instrument[]>>((all, item) => {
              const group = item.kind === 'crypto' ? 'Crypto' : (item.sector ?? 'US stocks');
              (all[group] ??= []).push(item);
              return all;
            }, {}),
          ).map(([sector, items]) => (
            <div key={sector}>
              <h4>{sector}</h4>
              <div>
                {items.map((item) => (
                  <button
                    type="button"
                    key={instrumentKey(item)}
                    title={item.name}
                    onClick={() => selectInstrument(item, true)}
                  >
                    {item.symbol}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
