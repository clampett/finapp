import {
  resolveDemoTransactions,
  presentationDemoLedger,
  presentationDemoSchedules,
} from './demo-budget';
import { useState, useEffect, useCallback, useRef, useMemo, useLayoutEffect } from 'react';
import type { GraphData } from '../common/finance';
import { API_BASE, totals } from '../common/finance';
import { sessionHeaders } from '../common/session';
import {
  PORTFOLIO_UPDATED_EVENT,
  notifyPortfolioUpdated,
  loadUnifiedHoldings,
  saveStoredPortfolioValue,
} from '../investing/portfolio';
import { syncGraphNodesToRecurring, getAvailableBudgetAccounts } from './budgeting-bridge';
import {
  DemoBudgetStorageError,
  decryptFromDemoStorage,
  encryptForDemoStorage,
  archiveKeylessDemoBudget,
} from './budget-crypto';
import type {
  Transaction,
  Stock,
  StockPosition,
  RecurringTransaction,
  AccountOption,
  BudgetingTabProps,
} from './types';
import { initialTransaction, initialStock, initialRecurring } from './types';
import type { TradeModalData } from './TradeModal';

export function useBudgetData({
  graph,
  rawGraph,
  userId: propUserId,
  demo,
  portfolioValue: propPortfolioValue,
}: BudgetingTabProps) {
  const sessionUserId =
    Number(sessionStorage.getItem('finapp_user_id') || localStorage.getItem('finapp_user_id')) || 0;
  const userId = propUserId || sessionUserId;
  // Honored explicit account mode instead of treating an authenticated cookie session as a demo.
  const isDemo = demo ?? !userId;

  // Active view section
  const [activeSubTab, setActiveSubTab] = useState<
    'transactions' | 'recurring' | 'stocks' | 'assets'
  >('transactions');

  // Data states
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [positions, setPositions] = useState<StockPosition[]>([]);
  const [recurringList, setRecurringList] = useState<RecurringTransaction[]>([]);
  const [dbAccounts, setDbAccounts] = useState<AccountOption[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const scope = `${isDemo ? 'demo' : 'user'}:${userId}`;
  const initialLoaded = loadedScope === scope;
  // Tracked active requests so superseded loads and unmounted views could be cancelled.
  const activeLoad = useRef<AbortController | null>(null);
  const activeGeneration = useRef<AbortController | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'info' | 'error' | 'success';
    text: string;
  } | null>(null);
  const [demoRecovery, setDemoRecovery] = useState<{
    storageKey: string;
    raw: string;
    message: string;
  } | null>(null);

  // Transaction form state
  const [transDraft, setTransDraft] = useState<Transaction>(initialTransaction);
  const [showTransForm, setShowTransForm] = useState(false);
  const [showAiAssetForm, setShowAiAssetForm] = useState(false);
  const [editingTransId, setEditingTransId] = useState<number | null>(null);

  // Stock form state
  const [stockDraft, setStockDraft] = useState<Stock>(initialStock);
  const [showStockForm, setShowStockForm] = useState(false);
  const [editingStockId, setEditingStockId] = useState<number | null>(null);
  const [currentPrices, setCurrentPrices] = useState<Record<string, number>>({});
  const [quotePrice, setQuotePrice] = useState<number | null>(null);
  const [fetchingQuote, setFetchingQuote] = useState(false);
  const [detectedDividend, setDetectedDividend] = useState<{
    pays: boolean;
    perShare: number;
    frequency: string;
    yieldPct: number | null;
    rate: number | null;
  } | null>(null);

  // Debounce-fetch live market quote when typing ticker in stock form
  useEffect(() => {
    if (!showStockForm) return;
    if (editingStockId != null) return;
    const sym = stockDraft.ticker.trim().toUpperCase();
    if (!sym || sym.length < 1) {
      const timer = setTimeout(() => {
        setQuotePrice(null);
        setDetectedDividend(null);
        setFetchingQuote(false);
      }, 0);
      return () => clearTimeout(timer);
    }

    const controller = new AbortController();
    // Cleared the prior ticker quote before debouncing so it could not price a different stock.
    setQuotePrice(null);
    setDetectedDividend(null);
    setFetchingQuote(true);

    // Debounced ticker edits before requesting a quote to avoid a request on every keystroke.
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`${API_BASE}/market/stocks/${encodeURIComponent(sym)}`, {
          signal: controller.signal,
          headers: sessionHeaders(),
          credentials: 'include',
        });
        if (res.ok) {
          const data = await res.json();
          if (
            !controller.signal.aborted &&
            data &&
            Number.isFinite(data.latest_price) &&
            data.latest_price >= 0
          ) {
            setQuotePrice(data.latest_price);
            setCurrentPrices((prev) => ({ ...prev, [sym]: data.latest_price }));
            const hasDiv = Boolean(data.pays_dividend);
            const perShare =
              typeof data.dividend_per_share === 'number' ? data.dividend_per_share : 0;
            const freq = data.dividend_frequency || 'quarterly';
            setDetectedDividend({
              pays: hasDiv,
              perShare,
              frequency: freq,
              yieldPct: data.dividend_yield ?? null,
              rate: data.dividend_rate ?? null,
            });
            setStockDraft((prev) =>
              prev.ticker.trim().toUpperCase() !== sym
                ? prev
                : {
                    ...prev,
                    companyName: data.name || prev.companyName,
                    paysDividend: hasDiv,
                    dividendFrequency: hasDiv ? freq : prev.dividendFrequency,
                    dividendPerShare: hasDiv ? perShare : prev.dividendPerShare,
                  },
            );
          } else if (!controller.signal.aborted) {
            setQuotePrice(null);
            setDetectedDividend(null);
          }
        } else if (!controller.signal.aborted) {
          setQuotePrice(null);
          setDetectedDividend(null);
        }
      } catch (err: unknown) {
        if ((err as Error)?.name !== 'AbortError') {
          setQuotePrice(null);
          setDetectedDividend(null);
        }
      } finally {
        if (!controller.signal.aborted) setFetchingQuote(false);
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [stockDraft.ticker, showStockForm, editingStockId]);

  const lastQuoteRefresh = useRef<number>(0);
  const graphRef = useRef(graph);
  // Retained the latest unfiltered graph for asynchronous budget synchronization.
  const rawGraphRef = useRef(rawGraph);
  // Published committed graph references before asynchronous handlers or refresh effects consumed them.
  useLayoutEffect(() => {
    graphRef.current = graph;
    rawGraphRef.current = rawGraph;
  }, [graph, rawGraph]);

  // Refresh current market prices for all tracked stocks
  const refreshCurrentPrices = useCallback(
    async (stockList: Stock[], signal?: AbortSignal, force = false) => {
      // Limited automatic quote refreshes to once per minute while allowing explicit refreshes.
      if (!force && Date.now() - lastQuoteRefresh.current < 60000) {
        return;
      }
      const tickers = Array.from(
        new Set(stockList.map((s) => s.ticker.trim().toUpperCase())),
      ).filter(Boolean);
      if (tickers.length === 0) return;
      lastQuoteRefresh.current = Date.now();

      const results = await Promise.allSettled(
        // Collected successful quotes even when an individual ticker request failed.
        tickers.map(async (ticker) => {
          const res = await fetch(`${API_BASE}/market/stocks/${encodeURIComponent(ticker)}`, {
            ...(signal ? { signal } : {}),
            headers: sessionHeaders(),
            credentials: 'include',
          });
          if (!res.ok) throw new Error('Not found');
          const data = await res.json().catch(() => null);
          if (data && Number.isFinite(data.latest_price) && data.latest_price >= 0) {
            return { ticker, price: data.latest_price };
          }
          throw new Error('Invalid price data');
        }),
      );

      const priceMap: Record<string, number> = {};
      results.forEach((r) => {
        if (r.status === 'fulfilled' && r.value) {
          priceMap[r.value.ticker] = r.value.price;
        }
      });

      if (!signal?.aborted && Object.keys(priceMap).length > 0) {
        setCurrentPrices((prev) => ({ ...prev, ...priceMap }));

        // Keep database last_price synced if stale
        stockList.forEach((s) => {
          const sym = s.ticker.trim().toUpperCase();
          const livePrice = priceMap[sym];
          if (livePrice !== undefined && s.id && Number(s.lastPrice) !== livePrice) {
            fetch(`${API_BASE}/stocks/${s.id}`, {
              ...(signal ? { signal } : {}),
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                ...sessionHeaders(),
              },
              credentials: 'include',
              body: JSON.stringify({
                ticker: s.ticker,
                companyName: s.companyName,
                exchange: s.exchange,
                lastPrice: livePrice,
              }),
            }).catch(() => {});
          }
        });
      }
    },
    [],
  );

  // Stock Buy/Sell trade modal
  const [tradeModal, setTradeModal] = useState<TradeModalData>({
    open: false,
    stockId: null,
    ticker: '',
    type: 'buy',
    quantity: 1,
    price: 0,
    accountName: '',
    notes: '',
  });

  // Recurring form state
  const [recurDraft, setRecurDraft] = useState<RecurringTransaction>(initialRecurring);
  const [showRecurForm, setShowRecurForm] = useState(false);
  const [editingRecurId, setEditingRecurId] = useState<number | null>(null);

  // Load all budgeting and stock data from API or demo storage
  // Centralized demo restoration and authenticated loading for refreshes and portfolio updates.
  const loadData = useCallback(
    async (includePrices = false, forcePrices = false) => {
      // Demo mode or unauthenticated fallback
      if (isDemo) {
        activeLoad.current?.abort();
        const controller = new AbortController();
        activeLoad.current = controller;
        setRefreshing(true);
        try {
          const storageKey = `finapp-holdings-v1:demo:${userId || 1}`;
          const budgetStorageKey = `finapp-budget-v1:demo:${userId || 1}`;
          const { stocks: loadedStocks, positions: loadedPositions } = await loadUnifiedHoldings(
            storageKey,
            userId || 1,
            true,
            controller.signal,
          );
          if (controller.signal.aborted) return false;
          setStocks(loadedStocks);
          setPositions(loadedPositions);

          let demoTxns: Transaction[] = [];
          let demoRecur: RecurringTransaction[] = [];
          let savedRaw: string | null = null;
          try {
            savedRaw = localStorage.getItem(budgetStorageKey);
            const parsed = await decryptFromDemoStorage<Record<string, unknown>>(
              budgetStorageKey,
              savedRaw,
            );
            if (parsed) {
              demoTxns = Array.isArray(parsed.transactions)
                ? (parsed.transactions as Transaction[])
                : [];
              demoRecur = Array.isArray(parsed.recurring)
                ? (parsed.recurring as RecurringTransaction[])
                : [];
            }
          } catch (err) {
            if (controller.signal.aborted) return false;
            if (savedRaw && err instanceof DemoBudgetStorageError && err.reason === 'missing-key') {
              try {
                await archiveKeylessDemoBudget(budgetStorageKey, savedRaw);
                setStatusMessage({
                  type: 'info',
                  text: 'This demo was reopened with sample budget records because its old recovery key was missing. The original encrypted copy was preserved in this browser. Your graph and investment holdings were kept.',
                });
              } catch (failure) {
                setDemoRecovery({
                  storageKey: budgetStorageKey,
                  raw: savedRaw,
                  message:
                    failure instanceof Error
                      ? failure.message
                      : 'A recovery copy could not be preserved.',
                });
                return false;
              }
            } else {
              if (savedRaw && err instanceof DemoBudgetStorageError) {
                setDemoRecovery({
                  storageKey: budgetStorageKey,
                  raw: savedRaw,
                  message: err.message,
                });
              }
              setStatusMessage({ type: 'error', text: (err as Error).message });
              return false;
            }
          }

          // Migrated the untouched sample once; retained user deletions and modified ledgers.
          const sampleVersionKey = `${budgetStorageKey}:sample-ledger-v2`;
          const resolved = resolveDemoTransactions(
            localStorage.getItem(budgetStorageKey) ? demoTxns : null,
            rawGraphRef.current ?? graphRef.current,
            !localStorage.getItem(sampleVersionKey),
          );
          const presentationKey = `${budgetStorageKey}:presentation-dec17-v1`;
          const preparePresentation = !localStorage.getItem(presentationKey);
          const sampleChanged = resolved !== demoTxns || preparePresentation;
          demoTxns = preparePresentation ? presentationDemoLedger(resolved) : resolved;

          if (controller.signal.aborted) return false;
          const { updatedRecurring: baseDemoRecur, hasChanges } = syncGraphNodesToRecurring(
            rawGraphRef.current ?? graphRef.current,
            demoRecur,
          );
          const syncedDemoRecur = preparePresentation
            ? presentationDemoSchedules(baseDemoRecur, rawGraphRef.current ?? graphRef.current)
            : baseDemoRecur;
          if (hasChanges || sampleChanged || !localStorage.getItem(budgetStorageKey))
            try {
              const encrypted = await encryptForDemoStorage(budgetStorageKey, {
                transactions: demoTxns,
                recurring: syncedDemoRecur,
              });
              // Cancelled superseded storage writes after asynchronous encryption completed.
              if (controller.signal.aborted) return false;
              localStorage.setItem(budgetStorageKey, encrypted);
            } catch {
              setStatusMessage({
                type: 'error',
                text: 'Browser storage is unavailable. Changes cannot be kept on this device.',
              });
              return false;
            }

          if (controller.signal.aborted) return false;
          // Stored only a non-sensitive marker after the encrypted budget was retained.
          localStorage.setItem(sampleVersionKey, '2');
          localStorage.setItem(presentationKey, '1');
          setDemoRecovery(null);
          setTransactions(demoTxns);
          setRecurringList(syncedDemoRecur);
          isInitialLoaded.current = true;
          lastSyncedGraph.current = graphRef.current;
          if (includePrices)
            await refreshCurrentPrices(loadedStocks, controller.signal, forcePrices);
          return true;
        } catch (error) {
          if (!controller.signal.aborted)
            setStatusMessage({
              type: 'error',
              text: error instanceof Error ? error.message : 'Could not load the demo budget.',
            });
          return false;
        } finally {
          if (activeLoad.current === controller) {
            activeLoad.current = null;
            if (!controller.signal.aborted) setLoadedScope(`demo:${userId}`);
            setRefreshing(false);
          }
        }
      }

      if (!userId) return false;
      activeLoad.current?.abort();
      const controller = new AbortController();
      activeLoad.current = controller;
      setRefreshing(true);
      try {
        const headers = { ...sessionHeaders() };
        let loadedStocks: Stock[] = [];
        const read = async <T>(path: string, apply: (data: T) => void | Promise<void>) => {
          if (controller.signal.aborted) return;
          const response = await fetch(`${API_BASE}/${path}`, {
            headers,
            credentials: 'include',
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          if (!response.ok) {
            let errorMsg = `Could not refresh ${path}.`;
            try {
              const errJson = await response.json();
              if (errJson?.message) errorMsg = errJson.message;
            } catch {}
            throw new Error(errorMsg);
          }
          let json: any = null;
          try {
            json = await response.json();
          } catch {
            throw new Error(`Invalid response for ${path}.`);
          }
          if (!Array.isArray(json?.data)) throw new Error(`Invalid response for ${path}.`);
          if (!controller.signal.aborted) await apply(json.data);
        };

        const synchronizeRecurring = (task: () => Promise<void>) =>
          navigator.locks ? navigator.locks.request('finapp-recurring:' + userId, task) : task();

        const results = await Promise.allSettled([
          read<Transaction[]>('transactions', setTransactions),
          read<Stock[]>('stocks', (data) => {
            loadedStocks = data;
            setStocks(data);
          }),
          read<StockPosition[]>('positions', setPositions),
          synchronizeRecurring(() =>
            read<RecurringTransaction[]>('recurring-transactions', async (data) => {
              const { newRules, updatedRules } = syncGraphNodesToRecurring(
                rawGraphRef.current ?? graphRef.current,
                data,
              );
              const write = async (rule: RecurringTransaction, existing: boolean) => {
                const path = existing
                  ? '/recurring-transactions/' + rule.id
                  : '/recurring-transactions';
                const response = await fetch(API_BASE + path, {
                  method: existing ? 'PUT' : 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    ...sessionHeaders(),
                  },
                  credentials: 'include',
                  body: JSON.stringify(
                    existing
                      ? {
                          amount: rule.amount,
                          kind: rule.kind,
                          isActive: rule.isActive,
                        }
                      : { ...rule, id: undefined, userId },
                  ),
                });
                if (!response.ok) throw new Error('Could not synchronize recurring rules.');
                return (await response.json()).data as RecurringTransaction;
              };

              const saved = [...data];
              for (const rule of updatedRules) {
                if (controller.signal.aborted) return;
                const result = await write(rule, true);
                const index = saved.findIndex((row) => row.id === result.id);
                if (index >= 0) saved[index] = result;
              }
              for (const rule of newRules) {
                if (controller.signal.aborted) return;
                saved.push(await write(rule, false));
              }
              if (!controller.signal.aborted) setRecurringList(saved);
            }),
          ),
          read<AccountOption[]>('accounts', setDbAccounts),
        ]);
        if (controller.signal.aborted) return false;
        if (results.some((result) => result.status === 'rejected')) {
          if (controller.signal.aborted) return false;
          throw new Error(
            'Some budgeting data could not be refreshed. Previous values have been kept.',
          );
        }
        isInitialLoaded.current = true;
        lastSyncedGraph.current = graphRef.current;
        if (includePrices) await refreshCurrentPrices(loadedStocks, controller.signal, forcePrices);
        return !controller.signal.aborted;
      } catch (err) {
        if (controller.signal.aborted) return false;
        console.error('Failed to load budgeting data:', err);
        setStatusMessage({
          type: 'error',
          text:
            err instanceof Error ? err.message : 'We couldn’t load your budget. Please try again.',
        });
        return false;
      } finally {
        if (activeLoad.current === controller) {
          activeLoad.current = null;
          if (!controller.signal.aborted) setLoadedScope(`user:${userId}`);
          setRefreshing(false);
        }
      }
    },
    [userId, isDemo, refreshCurrentPrices],
  );

  const isSelfUpdate = useRef(false);
  const isInitialLoaded = useRef(false);
  const lastSyncedGraph = useRef<GraphData | null>(null);

  useEffect(() => {
    setDemoRecovery(null);
    isInitialLoaded.current = false;
    lastSyncedGraph.current = null;
    void loadData(false);
    return () => {
      activeLoad.current?.abort();
      activeLoad.current = null;
      activeGeneration.current?.abort();
      activeGeneration.current = null;
    };
  }, [userId, isDemo, loadData]);

  // Synchronize stocks when prices are updated at login or page refresh
  useEffect(() => {
    const handlePortfolioUpdated = () => {
      if (isSelfUpdate.current) return;
      void loadData(false);
    };
    window.addEventListener(PORTFOLIO_UPDATED_EVENT, handlePortfolioUpdated);
    return () => window.removeEventListener(PORTFOLIO_UPDATED_EVENT, handlePortfolioUpdated);
  }, [loadData]);

  // Reloaded recurring rules when the active graph changed while this tab was open.
  useEffect(() => {
    if (!isInitialLoaded.current || lastSyncedGraph.current === graph) return;
    lastSyncedGraph.current = graph;
    void loadData(false);
  }, [graph, loadData]);

  const availableAccounts = useMemo(
    () => getAvailableBudgetAccounts(graph, dbAccounts),
    [graph, dbAccounts],
  );

  useEffect(() => {
    if (
      transDraft.accountName &&
      !availableAccounts.some(
        (a) => a.toLowerCase() === transDraft.accountName?.trim().toLowerCase(),
      )
    ) {
      setTransDraft((prev) => ({
        ...prev,
        accountName: availableAccounts[0] || 'Checking',
        accountId: undefined,
      }));
    }
  }, [availableAccounts, transDraft.accountName]);

  const totalPurchasedValue =
    positions.length > 0
      ? positions.reduce((sum, p) => sum + Number(p.costBasis || 0), 0)
      : stocks.reduce((sum, s) => {
          const shares = Number(s.sharesOwned || 0);
          const purchasePrice = Number(s.purchasePrice ?? s.lastPrice ?? 0);
          return sum + shares * purchasePrice;
        }, 0);

  const totalPortfolioValue =
    positions.length > 0
      ? positions.reduce((sum, p) => {
          const sym = p.ticker?.toUpperCase() || '';
          const currentPrice =
            currentPrices[sym] !== undefined ? currentPrices[sym] : Number(p.lastPrice || 0);
          return sum + Number(p.sharesOwned || 0) * Number(currentPrice);
        }, 0)
      : stocks.reduce((sum, s) => {
          const sym = s.ticker?.toUpperCase() || '';
          const currentPrice =
            currentPrices[sym] !== undefined ? currentPrices[sym] : Number(s.lastPrice || 0);
          return sum + Number(s.sharesOwned || 0) * Number(currentPrice);
        }, 0);

  const activePortfolioValue =
    propPortfolioValue !== undefined ? propPortfolioValue : totalPortfolioValue;
  const currentTotals = totals(graph, activePortfolioValue);
  const currentNetWorth = currentTotals.netWorth;

  useEffect(() => {
    const storageKey = `finapp-holdings-v1:${isDemo ? 'demo' : 'user'}:${userId || 1}`;
    // Published valuations only after loading, so initial empty state could not erase a saved balance.
    if (initialLoaded && !refreshing && !demoRecovery && totalPortfolioValue >= 0) {
      if (saveStoredPortfolioValue(storageKey, totalPortfolioValue)) {
        isSelfUpdate.current = true;
        notifyPortfolioUpdated();
        queueMicrotask(() => {
          isSelfUpdate.current = false;
        });
      }
    }
  }, [totalPortfolioValue, isDemo, userId, initialLoaded, refreshing, demoRecovery]);

  async function resetDemoBudget() {
    if (!isDemo || !demoRecovery || activeLoad.current) return;
    try {
      const { storageKey, raw } = demoRecovery;
      // Retained the unreadable copy before an explicitly confirmed reset; refused to discard newer data.
      if (localStorage.getItem(storageKey) !== raw) {
        await loadData(false);
        return;
      }
      localStorage.setItem(`${storageKey}:recovery:${crypto.randomUUID()}`, raw);
      localStorage.removeItem(storageKey);
      if (await loadData(false))
        setStatusMessage({
          type: 'success',
          text: 'Demo budget restarted. The previous saved copy was retained in this browser.',
        });
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'The demo budget could not be restarted. Your saved copy was retained.',
      });
    }
  }

  return {
    userId,
    isDemo,
    activeSubTab,
    setActiveSubTab,
    transactions,
    setTransactions,
    stocks,
    setStocks,
    positions,
    setPositions,
    recurringList,
    setRecurringList,
    dbAccounts,
    initialLoaded,
    refreshing,
    generating,
    setGenerating,
    statusMessage,
    setStatusMessage,
    demoRecovery,
    resetDemoBudget,
    activeLoad,
    activeGeneration,
    transDraft,
    setTransDraft,
    showTransForm,
    setShowTransForm,
    showAiAssetForm,
    setShowAiAssetForm,
    editingTransId,
    setEditingTransId,
    stockDraft,
    setStockDraft,
    showStockForm,
    setShowStockForm,
    editingStockId,
    setEditingStockId,
    currentPrices,
    setCurrentPrices,
    quotePrice,
    setQuotePrice,
    fetchingQuote,
    detectedDividend,
    setDetectedDividend,
    tradeModal,
    setTradeModal,
    recurDraft,
    setRecurDraft,
    showRecurForm,
    setShowRecurForm,
    editingRecurId,
    setEditingRecurId,
    availableAccounts,
    totalPurchasedValue,
    totalPortfolioValue,
    currentTotals,
    currentNetWorth,
    loadData,
    refreshCurrentPrices,
    rawGraphRef,
    graphRef,
  };
}
