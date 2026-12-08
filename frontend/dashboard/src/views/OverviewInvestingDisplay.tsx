import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { API_BASE, dollars, money, type View } from '../common/finance';
import { downloadCsv } from '../common/csv-export';
import { sessionHeaders } from '../common/session';
import { revealSearchElement, useSearchTarget } from '../search/SearchNavigation';
import {
  annualizedDividendTotal,
  overviewCsv,
  summarizeHoldings,
  type overviewInsights,
} from '../common/overview-insights';
import { BalanceBridge } from '../common/OverviewGraphics';
import { MarketPriceChart } from '../investing/MarketPriceChart';
import { FinancialGoals } from '../investing/FinancialGoals';
import {
  PORTFOLIO_UPDATED_EVENT,
  getLastBoughtTicker,
  mostRecentBoughtFromTransactions,
  type Holding,
  type StockTransactionOrderItem,
} from '../investing/portfolio';

const OverviewComposition = lazy(() => import('../common/OverviewComposition'));

type OverviewModel = ReturnType<typeof overviewInsights>;

interface DividendFlow {
  kind: string;
  amount: number;
  frequency: string;
  interval_count: number;
}

interface OverviewInvestingDisplayProps {
  model: OverviewModel;
  userId: number;
  demo: boolean;
  portfolioValue: number;
  goalsStorageKey: string;
  holdings: Holding[];
  dividendFlows: DividendFlow[];
  paused: boolean;
  onTogglePause: () => void;
  onNavigate?: (view: View) => void;
}

function readCryptoWatchlist(userId: number, demo: boolean): string[] {
  if (typeof localStorage === 'undefined') return [];
  const scope = `${demo ? 'demo' : 'user'}:${demo ? userId || 1 : userId}`;
  try {
    const raw = localStorage.getItem(`finapp-holdings-v1:${scope}:crypto-list`);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && /^[A-Z0-9]{1,15}$/.test(item))
      .slice(0, 8);
  } catch {
    return [];
  }
}

export function OverviewInvestingDisplay({
  model,
  userId,
  demo,
  portfolioValue,
  goalsStorageKey,
  holdings,
  dividendFlows,
  paused,
  onTogglePause,
  onNavigate,
}: OverviewInvestingDisplayProps) {
  const { t } = model;
  const searchTarget = useSearchTarget('overview');
  useEffect(() => {
    if (searchTarget?.section === 'goals')
      revealSearchElement(document.querySelector<HTMLElement>('.ov-goals'));
  }, [searchTarget]);
  const holdingsSummary = useMemo(() => summarizeHoldings(holdings), [holdings]);
  const annualDividends = useMemo(() => annualizedDividendTotal(dividendFlows), [dividendFlows]);
  const cryptoWatchlist = useMemo(() => readCryptoWatchlist(userId, demo), [userId, demo]);
  const holdingsStorageKey = `finapp-holdings-v1:${demo ? 'demo' : 'user'}:${demo ? userId || 1 : userId}`;
  const datalistId = useId();

  const [portfolioVersion, setPortfolioVersion] = useState(0);
  const [serverTransactionsState, setServerTransactionsState] = useState<{
    scope: string;
    items: StockTransactionOrderItem[];
  }>({ scope: '', items: [] });
  const ownedSymbols = useMemo(
    () => new Set(holdingsSummary.positions.map((p) => p.symbol)),
    [holdingsSummary.positions],
  );
  const serverRecentBuy = useMemo(() => {
    if (demo || !userId || serverTransactionsState.scope !== holdingsStorageKey) return null;
    if (ownedSymbols.size === 0) return null;
    return mostRecentBoughtFromTransactions(serverTransactionsState.items, ownedSymbols);
  }, [demo, userId, holdingsStorageKey, serverTransactionsState, ownedSymbols]);
  const localRecentBuy = useMemo(() => {
    void portfolioVersion;
    if (ownedSymbols.size === 0) return null;
    const candidate = getLastBoughtTicker(holdingsStorageKey);
    return candidate && ownedSymbols.has(candidate) ? candidate : null;
  }, [holdingsStorageKey, ownedSymbols, portfolioVersion]);
  const [suggestions, setSuggestions] = useState<{ symbol: string; name: string }[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchingStock, setSearchingStock] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchedStock, setSearchedStock] = useState<{
    symbol: string;
    name: string | null;
  } | null>(null);
  const searchControllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => searchControllerRef.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE}/market/stocks`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => {
        if (!controller.signal.aborted && Array.isArray(list)) {
          setSuggestions(
            list.filter(
              (item): item is { symbol: string; name: string } =>
                typeof item?.symbol === 'string' && typeof item?.name === 'string',
            ),
          );
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let disposed = false;
    let activeController: AbortController | undefined;

    const loadRecentBuy = async () => {
      if (demo || !userId) return;
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      try {
        const res = await fetch(`${API_BASE}/stock-transactions`, {
          headers: sessionHeaders(),
          credentials: 'include',
          signal: controller.signal,
        });
        if (!res.ok) return;
        const body = await res.json().catch(() => null);
        if (!disposed && !controller.signal.aborted && Array.isArray(body?.data)) {
          setServerTransactionsState({
            scope: holdingsStorageKey,
            items: body.data as StockTransactionOrderItem[],
          });
        }
      } catch {
        /* Fallback to local recent buy or holdings list when unavailable. */
      }
    };

    void loadRecentBuy();
    const handleUpdate = () => {
      setPortfolioVersion((v) => v + 1);
      void loadRecentBuy();
    };
    window.addEventListener(PORTFOLIO_UPDATED_EVENT, handleUpdate);
    return () => {
      disposed = true;
      activeController?.abort();
      window.removeEventListener(PORTFOLIO_UPDATED_EVENT, handleUpdate);
    };
  }, [demo, userId, holdingsStorageKey]);

  const investmentNodes = useMemo(
    () =>
      model.graph.nodes
        .filter((n) => !n.disabled && ['INVESTMENT', 'SAVINGS'].includes(n.nodeType))
        .sort((a, b) => b.amountOrBalance - a.amountOrBalance),
    [model.graph.nodes],
  );
  const nodeInvestmentsTotal = useMemo(
    () =>
      investmentNodes
        .filter((n) => n.nodeType === 'INVESTMENT')
        .reduce((sum, n) => sum + n.amountOrBalance, 0),
    [investmentNodes],
  );
  const totalInvestments = portfolioValue + nodeInvestmentsTotal;

  const lastOwnedSymbol = useMemo(() => {
    for (let i = holdings.length - 1; i >= 0; i--) {
      const item = holdings[i];
      if (!Number.isFinite(item?.shares) || item.shares <= 0) continue;
      const sym = item.symbol?.trim().toUpperCase();
      if (sym) return sym;
    }
    return null;
  }, [holdings]);

  const datalistOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: { symbol: string; name: string }[] = [];
    for (const pos of holdingsSummary.positions) {
      if (!seen.has(pos.symbol)) {
        seen.add(pos.symbol);
        options.push({ symbol: pos.symbol, name: pos.companyName || pos.symbol });
      }
    }
    for (const item of suggestions) {
      const sym = item.symbol.trim().toUpperCase();
      if (sym && !seen.has(sym)) {
        seen.add(sym);
        options.push({ symbol: sym, name: item.name });
      }
    }
    return options;
  }, [holdingsSummary.positions, suggestions]);

  const mostRecentBoughtSymbol =
    (!demo ? serverRecentBuy : null) ?? localRecentBuy ?? lastOwnedSymbol;

  const defaultSymbol = mostRecentBoughtSymbol ?? holdingsSummary.positions[0]?.symbol ?? 'SPY';
  const activeSymbol = searchedStock?.symbol ?? defaultSymbol;
  const activeStockName =
    (searchedStock?.symbol === activeSymbol ? searchedStock.name : null) ||
    holdingsSummary.positions.find((p) => p.symbol === activeSymbol)?.companyName ||
    suggestions.find((s) => s.symbol.toUpperCase() === activeSymbol)?.name ||
    null;
  const isBenchmark = !searchedStock && holdingsSummary.positions.length === 0;

  async function handleStockSearch(event: FormEvent) {
    event.preventDefault();
    const sym = searchQuery.trim().toUpperCase();
    if (!sym) return;
    if (!/^[A-Z0-9][A-Z0-9.-]{0,9}$/.test(sym)) {
      setSearchError('Enter a valid ticker symbol (1 to 10 letters, numbers, dots, or hyphens).');
      return;
    }
    searchControllerRef.current?.abort();
    const controller = new AbortController();
    searchControllerRef.current = controller;
    setSearchingStock(true);
    setSearchError('');
    try {
      const res = await fetch(`${API_BASE}/market/stocks/${encodeURIComponent(sym)}`, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(14000)]),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          typeof body?.detail === 'string' ? body.detail : `Could not find ticker "${sym}".`,
        );
      }
      if (body?.currency !== 'USD') {
        throw new Error('A verified USD price is unavailable for this stock.');
      }
      if (controller.signal.aborted) return;
      const resolvedSymbol =
        typeof body?.symbol === 'string' ? body.symbol.trim().toUpperCase() : sym;
      setSearchedStock({
        symbol: resolvedSymbol,
        name: typeof body?.name === 'string' ? body.name : null,
      });
      setSearchQuery('');
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      setSearchError(err instanceof Error ? err.message : `Could not load ${sym}.`);
    } finally {
      if (searchControllerRef.current === controller) {
        searchControllerRef.current = null;
        setSearchingStock(false);
      }
    }
  }

  const topHolding = holdingsSummary.positions[0];
  const highConcentration =
    holdingsSummary.positions.length > 0 && holdingsSummary.topConcentrationPct >= 50;

  const investShare = t.assets > 0 ? Math.min(100, (totalInvestments / t.assets) * 100) : 0;
  const stockShareWithinAssets =
    t.assets > 0 ? Math.min(100, (portfolioValue / t.assets) * 100) : 0;
  const nodeShareWithinAssets = Math.max(0, investShare - stockShareWithinAssets);

  return (
    <>
      <header className="ov-hero ov-hero-investing ov-reveal">
        <div>
          <p className="ov-eyebrow">
            <span className="ov-live-dot" />
            PORTFOLIO &amp; MARKETS FOCUS
          </p>
          <h1>Investments &amp; wealth overview</h1>
          <p>
            Monitor tracked stock positions, live price action, projected dividends, and total net
            worth.
          </p>
          <div className="ov-actions">
            {onNavigate && (
              <button
                className="ov-button ov-button-accent"
                type="button"
                onClick={() => onNavigate('investing')}
              >
                Manage investments →
              </button>
            )}
            {onNavigate && (
              <button className="ov-button" type="button" onClick={() => onNavigate('graph')}>
                Run simulation →
              </button>
            )}
            <button
              className="ov-button"
              type="button"
              aria-pressed={paused}
              onClick={onTogglePause}
            >
              {paused ? 'Resume motion' : 'Pause motion'}
            </button>
            <button
              className="ov-button"
              type="button"
              onClick={() => downloadCsv(overviewCsv(model), 'finapp-overview-snapshot.csv')}
            >
              Export snapshot CSV ↓
            </button>
          </div>
        </div>

        <div className="ov-balance-visual ov-investing-visual">
          <div className="ov-orbit" aria-hidden="true" />
          <span>TOTAL INVESTED CAPITAL</span>
          <strong className="positive text-mint">{money(totalInvestments, true)}</strong>
          <small>
            {holdingsSummary.positions.length} tracked stock{' '}
            {holdingsSummary.positions.length === 1 ? 'position' : 'positions'} ·{' '}
            {investmentNodes.length} scenario{' '}
            {investmentNodes.length === 1 ? 'account' : 'accounts'}
          </small>
          <div
            className="ov-segmented-track"
            aria-label={`Invested capital makes up ${investShare.toFixed(0)}% of total assets`}
          >
            <i style={{ width: `${stockShareWithinAssets}%` }} title="Tracked stocks" />
            <em style={{ width: `${nodeShareWithinAssets}%` }} title="Investment accounts" />
          </div>
          <dl>
            <div>
              <dt>Stock portfolio</dt>
              <dd>{dollars(portfolioValue)}</dd>
            </div>
            <div>
              <dt>Invest accounts</dt>
              <dd>{dollars(nodeInvestmentsTotal)}</dd>
            </div>
            <div>
              <dt>Net worth</dt>
              <dd>{dollars(t.netWorth)}</dd>
            </div>
          </dl>
        </div>
      </header>

      <div className="ov-metrics grid gap-3.5">
        {[
          {
            label: 'Total investments',
            value: totalInvestments,
            hint: 'Tracked stocks + investment nodes',
            tone: 'purple',
          },
          {
            label: 'Tracked stock portfolio',
            value: portfolioValue,
            hint: `${holdingsSummary.positions.length} active ${holdingsSummary.positions.length === 1 ? 'ticker' : 'tickers'}`,
            tone: 'mint',
          },
          {
            label: 'Projected annual dividends',
            value: annualDividends,
            hint: `${dividendFlows.length} dividend-paying ${dividendFlows.length === 1 ? 'position' : 'positions'}`,
            tone: 'blue',
          },
          {
            label: 'Total net worth',
            value: t.netWorth,
            hint: `${dollars(t.assets)} assets − ${dollars(t.debt)} debt`,
            tone: t.netWorth < 0 ? 'coral' : 'mint',
          },
        ].map((k) => (
          <article key={k.label} className={`ov-kpi bg-surface ov-tone-${k.tone}`}>
            <span>{k.label}</span>
            <strong>{dollars(k.value)}</strong>
            <small>{k.hint}</small>
          </article>
        ))}
      </div>

      <div className={`ov-status ${highConcentration ? 'ov-status-warning' : ''}`} role="status">
        <span aria-hidden="true">{highConcentration ? '!' : '↗'}</span>
        <div>
          <strong>
            {!holdingsSummary.positions.length
              ? 'No tracked stock positions yet.'
              : highConcentration && topHolding
                ? `High concentration in ${topHolding.symbol} (${topHolding.weightPct.toFixed(1)}% of tracked stocks)`
                : topHolding
                  ? `Top holding: ${topHolding.symbol} at ${topHolding.weightPct.toFixed(1)}% of tracked stocks`
                  : 'Portfolio valuation ready'}
          </strong>
          <p>
            {!holdingsSummary.positions.length
              ? 'Add stocks in Investments to track live prices, dividend income, and portfolio weights here.'
              : `${dollars(t.plannedInvestment)} per month scheduled for investment transfers · ${dollars(model.reserves)} in liquid reserves.`}
          </p>
        </div>
        {onNavigate && (
          <button type="button" className="ov-button" onClick={() => onNavigate('investing')}>
            Open portfolio →
          </button>
        )}
      </div>

      <div className="ov-chart-grid">
        <article className="ov-panel ov-reveal">
          <div className="ov-panel-heading">
            <div>
              <p className="ov-eyebrow">MARKET PERFORMANCE</p>
              <h3>
                {isBenchmark
                  ? 'S&P 500 benchmark (SPY)'
                  : activeStockName
                    ? `${activeSymbol} · ${activeStockName}`
                    : `${activeSymbol} price history`}
              </h3>
            </div>
          </div>

          <form className="ov-market-search" onSubmit={(e) => void handleStockSearch(e)}>
            <input
              type="search"
              aria-label="Search stock ticker"
              placeholder="Search any stock ticker (e.g. NVDA, TSLA)"
              list={datalistId}
              maxLength={10}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (searchError) setSearchError('');
              }}
            />
            <datalist id={datalistId}>
              {datalistOptions.map((item) => (
                <option key={item.symbol} value={item.symbol}>
                  {item.name}
                </option>
              ))}
            </datalist>
            <button
              type="submit"
              className="ov-button ov-button-accent"
              disabled={!searchQuery.trim() || searchingStock}
            >
              {searchingStock ? 'Looking up…' : 'View chart'}
            </button>
            {searchedStock && (
              <button
                type="button"
                className="ov-button"
                onClick={() => {
                  searchControllerRef.current?.abort();
                  searchControllerRef.current = null;
                  setSearchingStock(false);
                  setSearchedStock(null);
                  setSearchError('');
                }}
              >
                Reset to {defaultSymbol}
              </button>
            )}
          </form>

          {searchError && (
            <p className="ov-note ov-coral" role="alert">
              {searchError}
            </p>
          )}

          <MarketPriceChart
            key={`${isBenchmark ? 'benchmark' : 'stock'}:${activeSymbol}`}
            symbol={activeSymbol}
            kind={isBenchmark ? 'benchmark' : 'stock'}
            initialPeriod="1mo"
          />
        </article>

        <article className="ov-panel ov-reveal">
          <div className="ov-panel-heading">
            <div>
              <p className="ov-eyebrow">HOLDINGS ALLOCATION</p>
              <h3>Tracked stock positions</h3>
              <p>Market value, portfolio share, and cost-basis gain/loss.</p>
            </div>
            <span className="ov-chip">{holdingsSummary.positions.length} positions</span>
          </div>

          {holdingsSummary.positions.length > 0 ? (
            <div className="ov-holdings-list">
              {holdingsSummary.positions.slice(0, 6).map((pos) => (
                <div key={pos.symbol} className="ov-holding-row">
                  <div className="ov-holding-top">
                    <div className="ov-holding-identity">
                      <span className="ov-ticker-badge">{pos.symbol}</span>
                      <div>
                        <strong>{pos.companyName || pos.symbol}</strong>
                        <small>
                          {pos.shares.toLocaleString('en-US', { maximumFractionDigits: 4 })} sh
                          {pos.lastPrice > 0 ? ` @ ${dollars(pos.lastPrice)}` : ''}
                        </small>
                      </div>
                    </div>
                    <div className="ov-holding-values">
                      <strong>{dollars(pos.marketValue)}</strong>
                      <small>
                        {pos.weightPct.toFixed(1)}%
                        {pos.gainLossPct !== null && (
                          <span className={pos.gainLossPct >= 0 ? 'ov-mint' : 'ov-coral'}>
                            {' '}
                            · {pos.gainLossPct >= 0 ? '+' : ''}
                            {pos.gainLossPct.toFixed(1)}%
                          </span>
                        )}
                      </small>
                    </div>
                  </div>
                  <div className="ov-category-track" aria-hidden="true">
                    <span
                      style={{
                        width: `${Math.min(100, pos.weightPct)}%`,
                        background: 'var(--ui-paint-a78bfa)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="ov-note">
              No stock positions recorded yet. Visit the Investments tab to add holdings and unlock
              allocation weights.
            </p>
          )}

          {onNavigate && (
            <button
              type="button"
              className="ov-link-button"
              onClick={() => onNavigate('investing')}
            >
              View all holdings &amp; market prices →
            </button>
          )}
        </article>
      </div>

      <div className="ov-next-grid">
        <BalanceBridge model={model} />

        <article className="ov-panel ov-reveal">
          <div className="ov-panel-heading">
            <div>
              <p className="ov-eyebrow">ACCOUNTS &amp; WATCHLIST</p>
              <h3>Investment accounts &amp; crypto</h3>
              <p>Active investment &amp; savings nodes plus your saved crypto watchlist.</p>
            </div>
            <span className="ov-chip">{investmentNodes.length} accounts</span>
          </div>

          {investmentNodes.length > 0 ? (
            <div className="ov-account-list">
              {investmentNodes.slice(0, 5).map((node) => (
                <div key={node.id} className="ov-account-item">
                  <div>
                    <strong>{node.name}</strong>
                    <small>
                      {node.nodeType === 'INVESTMENT' ? 'Investment account' : 'Savings account'}
                      {node.interestRateApr > 0 ? ` · ${node.interestRateApr.toFixed(1)}% APR` : ''}
                    </small>
                  </div>
                  <strong>{dollars(node.amountOrBalance)}</strong>
                </div>
              ))}
            </div>
          ) : (
            <p className="ov-note">No active investment or savings nodes in your current plan.</p>
          )}

          {cryptoWatchlist.length > 0 && (
            <div className="ov-watchlist-block">
              <span className="ov-watchlist-label">Crypto watchlist</span>
              <div className="ov-watchlist-chips">
                {cryptoWatchlist.map((coin) => (
                  <span key={coin} className="ov-chip">
                    {coin}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="ov-inline-links">
            {onNavigate && (
              <button
                type="button"
                className="ov-link-button"
                onClick={() => onNavigate('investing')}
              >
                Manage crypto &amp; currencies →
              </button>
            )}
            {onNavigate && (
              <button type="button" className="ov-link-button" onClick={() => onNavigate('news')}>
                Financial news →
              </button>
            )}
          </div>
        </article>
      </div>

      <Suspense
        fallback={
          <div className="ov-panel" role="status">
            Loading financial breakdown…
          </div>
        }
      >
        <OverviewComposition
          graph={model.graph}
          portfolioValue={portfolioValue}
          holdings={holdings}
          initialMode="assets"
          initialAssetView="breakdown"
        />
      </Suspense>

      <div className="ov-goals">
        <FinancialGoals
          key={goalsStorageKey}
          netWorth={t.netWorth}
          income={t.takeHome}
          storageKey={goalsStorageKey}
        />
      </div>

      <p className="ov-note">
        Current scenario snapshot · USD. Stock prices reflect the latest available quotes; long-term
        forecasts remain in Node Graph.
      </p>
    </>
  );
}
