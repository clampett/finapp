import { API_BASE, parseGraph } from '../common/finance';
import type { GraphData } from '../common/finance';
import { sessionHeaders } from '../common/session';
import { decryptFromDemoStorage } from '../budgeting/budget-crypto';
import { resolveDemoTransactions } from '../budgeting/demo-budget';
import { syncGraphNodesToRecurring } from '../budgeting/budgeting-bridge';
import type { Transaction, RecurringTransaction, Stock } from '../budgeting/types';
import {
  DEFAULT_DEMO_HOLDINGS,
  holdingsToSynthetic,
  parseLocalHoldings,
} from '../investing/portfolio';
import { listRuns } from '../history/run-store';
import { validArticle } from '../news/news-model';
import {
  articleEntries,
  budgetEntries,
  graphEntries,
  runEntries,
  stockEntries,
} from './search-model';
import type { SearchEntry } from './search-model';

interface Owner {
  userId: number;
  demo: boolean;
}
// Loaded existing scoped records only when search opened; query text was never sent to a server or model.
export async function loadSearchSources(
  owner: Owner,
  signal: AbortSignal,
  latestGraph: () => GraphData | null,
  publish: (source: string, entries: SearchEntry[]) => void,
) {
  const { userId, demo } = owner,
    scope = `${demo ? 'demo' : 'user'}:${userId}`;
  const failed: string[] = [];
  const request = async (path: string) => {
    const response = await fetch(`${API_BASE}/${path}`, {
      headers: sessionHeaders(),
      credentials: 'include',
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    if (!response.ok) throw Error('Unavailable');
    return response.json();
  };
  const run = async (name: string, task: () => Promise<SearchEntry[]>) => {
    try {
      const entries = await task();
      if (!signal.aborted) publish(name, entries);
    } catch {
      if (!signal.aborted) failed.push(name);
    }
  };
  const graphPromise = (async () => {
    const memory = latestGraph();
    if (memory) return memory;
    try {
      const saved = localStorage.getItem(`finapp-scenario-v2:${scope}`);
      if (saved) return parseGraph(JSON.parse(saved));
    } catch {
      /* Retained server loading when a local draft was unreadable. */
    }
    const body = await request(`graph/${userId}`);
    if (!body.success) throw Error('Unavailable');
    return latestGraph() ?? parseGraph(body.data);
  })();
  await Promise.all([
    run('Goals & watchlists', async () => {
      const entries: SearchEntry[] = [];
      try {
        const coins = JSON.parse(
          localStorage.getItem(`finapp-holdings-v1:${scope}:crypto-list`) ?? '[]',
        );
        if (Array.isArray(coins))
          for (const coin of [...new Set(coins)].slice(0, 25))
            if (typeof coin === 'string' && /^[A-Z0-9]{1,15}$/.test(coin))
              entries.push({
                key: `crypto:${coin}`,
                title: coin,
                detail: 'Saved crypto watchlist',
                keywords: 'crypto coin cryptocurrency watchlist',
                category: 'investments',
                destination: { view: 'investing', kind: 'section', section: 'crypto', id: coin },
              });
      } catch {
        /* Ignored an unreadable optional coin list without affecting account records. */
      }
      try {
        const goals = JSON.parse(localStorage.getItem(`finapp-scenario-v2:${scope}:goals`) ?? '{}');
        for (const key of ['netWorth', 'income']) {
          const goal = goals?.[key];
          if (Number.isFinite(goal?.target))
            entries.push({
              key: `goal:${key}`,
              title: key === 'netWorth' ? 'Net worth goal' : 'Income goal',
              detail: `Target $${goal.target} · ${typeof goal.deadline === 'string' ? goal.deadline : ''}`,
              keywords: 'financial goals target deadline',
              category: 'pages',
              destination: { view: 'overview', kind: 'section', section: 'goals' },
            });
        }
      } catch {
        /* Retained other sources when a saved goal could not be read. */
      }
      return entries;
    }),
    run('Nodes & groups', async () => graphEntries(await graphPromise)),
    run('Budget records', async () => {
      let transactions: Transaction[], recurring: RecurringTransaction[];
      if (demo) {
        const key = `finapp-budget-v1:demo:${userId}`,
          raw = localStorage.getItem(key);
        const budget = await decryptFromDemoStorage<{
          transactions: Transaction[];
          recurring: RecurringTransaction[];
        }>(key, raw);
        if (raw && !budget) throw Error('Unreadable budget');
        transactions = resolveDemoTransactions(
          raw ? (Array.isArray(budget?.transactions) ? budget.transactions : []) : null,
          await graphPromise,
          !localStorage.getItem(`${key}:sample-ledger-v2`),
        );
        recurring = syncGraphNodesToRecurring(
          await graphPromise,
          Array.isArray(budget?.recurring) ? budget.recurring : [],
        ).updatedRecurring;
      } else {
        const [t, r] = await Promise.allSettled([
          request('transactions'),
          request('recurring-transactions'),
        ]);
        transactions = t.status === 'fulfilled' && Array.isArray(t.value?.data) ? t.value.data : [];
        recurring = r.status === 'fulfilled' && Array.isArray(r.value?.data) ? r.value.data : [];
        if (
          t.status === 'rejected' ||
          r.status === 'rejected' ||
          (t.status === 'fulfilled' && !Array.isArray(t.value?.data)) ||
          (r.status === 'fulfilled' && !Array.isArray(r.value?.data))
        ) {
          if (!signal.aborted) publish('Budget records', budgetEntries(transactions, recurring));
          throw Error('Partial budget records');
        }
      }
      return budgetEntries(transactions, recurring);
    }),
    run('Investments', async () => {
      let stocks: Stock[];
      if (demo) {
        const key = `finapp-holdings-v1:${scope}`;
        stocks = holdingsToSynthetic(
          localStorage.getItem(key) === null
            ? (DEFAULT_DEMO_HOLDINGS[userId] ?? [])
            : parseLocalHoldings(key),
          userId,
        ).stocks;
      } else {
        const body = await request('stocks');
        if (!Array.isArray(body.data)) throw Error('Invalid holdings');
        stocks = body.data;
      }
      return stockEntries(stocks);
    }),
    run('News', async () => {
      let saved: unknown = [];
      try {
        saved = JSON.parse(localStorage.getItem(`finapp-reading-list-v1:${scope}`) ?? '[]');
      } catch {
        /* Ignored unreadable reading-list metadata. */
      }
      const bookmarks = Array.isArray(saved) ? saved.filter(validArticle) : [];
      let cached: unknown = [];
      try {
        cached = JSON.parse(localStorage.getItem('finapp-public-news-search-v1') ?? '[]');
      } catch {
        /* Retained saved headlines. */
      }
      const available = [
        ...bookmarks,
        ...(Array.isArray(cached) ? cached.slice(0, 240).filter(validArticle) : []),
      ];
      if (!signal.aborted) publish('News', articleEntries(available));
      // Retained saved headlines when public feeds were unavailable without hiding the partial-source notice.
      try {
        const body = await request('market/news');
        if (!Array.isArray(body.articles)) throw Error('Invalid headlines');
        return articleEntries([...available, ...body.articles.filter(validArticle)]);
      } catch {
        // Searched saved and previously fetched headlines when the optional live feed was offline.
        // Kept feed availability and retry controls in Financial News, rather than blocking workspace search.
        return articleEntries(available);
      }
    }),
    run('Saved runs', async () => {
      // Read every saved-summary page within the existing account quota, including results beyond the first twelve.
      const first = await listRuns(owner, 0, AbortSignal.any([signal, AbortSignal.timeout(12000)]));
      const runs = [...first.items],
        pages = Math.ceil(Math.min(first.total, demo ? 20 : 100) / 12);
      if (!signal.aborted) publish('Saved runs', runEntries(runs));
      for (let page = 1; page < pages; page++) {
        const next = await listRuns(
          owner,
          page,
          AbortSignal.any([signal, AbortSignal.timeout(12000)]),
        );
        runs.push(...next.items);
        if (!signal.aborted) publish('Saved runs', runEntries(runs));
      }
      return runEntries(runs);
    }),
  ]);
  return failed;
}
