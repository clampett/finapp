import type { View, GraphData } from '../common/finance';
import type { Article } from '../news/news-model';
import type { RunSummary } from '../history/run-store';
import type { Transaction, RecurringTransaction, Stock } from '../budgeting/types';
import { cashFlowGroups } from '../workspace/cash-flow-groups';

export type SearchCategory = 'pages' | 'nodes' | 'budget' | 'investments' | 'news' | 'history';
export interface SearchDestination {
  view: View;
  kind:
    | 'page'
    | 'section'
    | 'node'
    | 'edge'
    | 'group'
    | 'transaction'
    | 'recurring'
    | 'stock'
    | 'holding'
    | 'run'
    | 'article';
  id?: string;
  section?: string;
  label?: string;
  article?: Article;
}
export type SearchTarget = SearchDestination & { request: number };
export interface SearchEntry {
  key: string;
  title: string;
  detail: string;
  category: SearchCategory;
  keywords: string;
  destination: SearchDestination;
}
export const searchCategories = [
  ['all', 'Everything'],
  ['pages', 'Pages & tools'],
  ['nodes', 'Nodes & groups'],
  ['budget', 'Budget records'],
  ['investments', 'Investments'],
  ['news', 'News'],
  ['history', 'Saved runs'],
] as const;

// Normalized literal text, including accents and punctuation, without treating user input as a pattern or executable source.
export function normalizeSearch(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\bwhat\s+if\b/g, 'whatif')
    .trim();
}
const dateWords = (value?: string) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : '';
const amountText = (value: number) => (Number.isFinite(value) ? value.toFixed(2) : '');
const plain = (value: unknown) =>
  typeof value === 'string'
    ? value.slice(0, 1000)
    : typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : '';
export const searchPages = (demo: boolean): SearchEntry[] =>
  [
    [
      'overview',
      'Overview',
      'Your financial snapshot',
      'dashboard net worth assets liabilities financial picture',
    ],
    [
      'graph',
      'Node Graph',
      'Edit connected cash-flow groups',
      'canvas nodes import csv spreadsheet lasso hand pan zoom auto arrange removed undo',
    ],
    [
      'cashflow',
      'Cash flow',
      'Understand your monthly money movements',
      'income expenses surplus budget flow transfers',
    ],
    [
      'budgeting',
      'Budgeting',
      'Manage transactions, recurring schedules and assets',
      'ledger money bills spending',
    ],
    [
      'investing',
      'Investments',
      'Explore your holdings and market charts',
      'portfolio stocks ticker shares dividends price quote',
    ],
    [
      'ai',
      'AI Coach',
      'Explore and discuss financial what-ifs',
      'chat ollama assistant planning stress test comparison',
    ],
    [
      'news',
      'Financial News',
      'Read and save publisher headlines',
      'markets economy technology reading list bookmarks sources',
    ],
    [
      'history',
      'Simulation History',
      'Open your saved simulations',
      'runs forecasts saved results export csv compare',
    ],
    [
      'settings',
      'Profile & settings',
      'Manage your profile and preferences',
      'account user name appearance theme dark light',
    ],
  ]
    .map(
      ([view, title, detail, keywords]) =>
        ({
          key: `page:${view}`,
          title,
          detail,
          keywords,
          category: 'pages',
          destination: { view: view as View, kind: 'page' },
        }) as SearchEntry,
    )
    .concat([
      {
        key: 'section:assets',
        title: 'Manage personal assets',
        detail: 'Budgeting · Assets',
        keywords: 'property cars vehicle valuations remove add asset',
        category: 'pages',
        destination: { view: 'budgeting', kind: 'section', section: 'assets' },
      },
      {
        key: 'section:transactions',
        title: 'Recorded transactions',
        detail: 'Budgeting · Income and expenses',
        keywords: 'ledger purchases receipts payments history',
        category: 'pages',
        destination: { view: 'budgeting', kind: 'section', section: 'transactions' },
      },
      {
        key: 'section:recurring',
        title: 'Recurring transactions',
        detail: 'Budgeting · Repeating income and bills',
        keywords: 'salary subscriptions schedules templates payroll',
        category: 'pages',
        destination: { view: 'budgeting', kind: 'section', section: 'recurring' },
      },
      {
        key: 'section:stocks',
        title: 'Trade ledger',
        detail: 'Budgeting · Stock positions and trades',
        keywords: 'buy sell dividends stocks shares',
        category: 'pages',
        destination: { view: 'budgeting', kind: 'section', section: 'stocks' },
      },
      {
        key: 'section:goals',
        title: 'Financial goals',
        detail: 'Overview · Net worth and income targets',
        keywords: 'goals deadline target savings retirement',
        category: 'pages',
        destination: { view: 'overview', kind: 'section', section: 'goals' },
      },
      {
        key: 'section:import',
        title: 'Import spreadsheet CSV',
        detail: 'Node Graph · Match columns and review connected nodes',
        keywords: 'file upload excel tsv data sample',
        category: 'pages',
        destination: { view: 'graph', kind: 'section', section: 'import' },
      },
      {
        key: 'section:removed',
        title: 'Recently removed nodes',
        detail: 'Node Graph · Restore removed nodes',
        keywords: 'trash archive deleted restore recover undo',
        category: 'pages',
        destination: { view: 'graph', kind: 'section', section: 'removed' },
      },
      {
        key: 'section:crypto',
        title: 'Crypto prices',
        detail: 'Investments · Saved crypto watchlist',
        keywords: 'bitcoin ethereum BTC ETH SOL coins cryptocurrency digital currency',
        category: 'pages',
        destination: { view: 'investing', kind: 'section', section: 'crypto' },
      },
      {
        key: 'section:currencies',
        title: 'Foreign currency exchange rates',
        detail: 'Investments · Prices in USD',
        keywords: 'forex currency dollar euro pound yen EUR GBP JPY CAD AUD conversion',
        category: 'pages',
        destination: { view: 'investing', kind: 'section', section: 'currencies' },
      },
      ...[
        ['lab', 'AI scenario lab', 'what if stress test assumptions comparison'],
        ['markets', 'AI Coach market briefing', 'markets news volatility benchmark'],
        ['saved', 'AI Coach comparison notebook', 'saved comparisons temporary notebook'],
        ['chat', 'Ask AI Coach', 'chat question assistant ollama conversation'],
      ].map(([section, title, keywords]) => ({
        key: `coach:${section}`,
        title,
        detail: 'AI Coach',
        keywords,
        category: 'pages' as const,
        destination: { view: 'ai' as const, kind: 'section' as const, section },
      })),
      ...['Monte Carlo', 'Markov regime', 'Debt payoff'].map((title, i) => ({
        key: `tool:${i}`,
        title,
        detail: 'Node Graph · Select nodes, then run this model',
        keywords:
          i === 2
            ? 'avalanche snowball repayment loan interest simulation simulator'
            : 'simulation simulator forecast wealth probability market',
        category: 'pages' as const,
        destination: {
          view: 'graph' as const,
          kind: 'section' as const,
          section: ['monte_carlo', 'markov', 'debt'][i],
        },
      })),
      ...[
        'Profile',
        'Appearance',
        ...(!demo ? ['Simulation defaults', 'Balances and currency'] : []),
      ].map((section) => ({
        key: `settings:${section}`,
        title: section,
        detail: 'Settings',
        keywords:
          section === 'Appearance'
            ? 'dark light system theme colors mode overview layout display budgeting portfolio'
            : section === 'Profile'
              ? 'name avatar account user picture'
              : 'preferences assumptions currency usd',
        category: 'pages' as const,
        destination: { view: 'settings' as const, kind: 'section' as const, section },
      })),
    ]);

export function graphEntries(graph: GraphData): SearchEntry[] {
  return [
    ...graph.nodes.map((n) => ({
      key: `node:${n.id}`,
      title: n.name,
      detail: `${n.nodeType.toLowerCase()} · ${n.archived ? 'Removed · ' : n.disabled ? 'Excluded · ' : ''}${n.scenarioKind === 'what-if' ? 'What-if · ' : ''}${n.amountOrBalance.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}`,
      category: 'nodes' as const,
      keywords: [
        'node account cash flow',
        n.nodeType,
        n.nodeType === 'DEBT' ? 'loan credit payment APR interest' : '',
        n.groupLabel,
        n.amountOrBalance,
        n.interestRateApr,
        n.minPayment,
        n.frequency,
        n.scenarioKind,
        n.archived ? 'removed archived restore' : '',
        n.disabled ? 'disabled excluded' : '',
      ]
        .map(plain)
        .join(' '),
      destination: { view: 'graph' as const, kind: 'node' as const, id: n.id, label: n.name },
    })),
    ...cashFlowGroups(graph).map((g) => ({
      key: `group:${g.id}`,
      title: g.name,
      detail: `Cash-flow group · ${g.ids.length} nodes · ${g.kind}`,
      category: 'nodes' as const,
      keywords: `group family scenario ${g.kind}`,
      destination: { view: 'graph' as const, kind: 'group' as const, id: g.id, label: g.name },
    })),
    ...graph.edges.flatMap((edge) => {
      const source = graph.nodes.find((n) => n.id === edge.sourceNodeId && !n.archived),
        target = graph.nodes.find((n) => n.id === edge.targetNodeId && !n.archived);
      if (!source || !target) return [];
      return [
        {
          key: `edge:${edge.id}`,
          title: `${source.name} → ${target.name}`,
          detail: `Connection · ${edge.monthlyFixedFlow != null ? `$${edge.monthlyFixedFlow} / month` : `${edge.percentageFlow}%`}`,
          category: 'nodes' as const,
          keywords: 'route connection transfer allocation cash flow',
          destination: { view: 'graph' as const, kind: 'edge' as const, id: edge.id },
        },
      ];
    }),
  ];
}
export function budgetEntries(
  transactions: Transaction[],
  recurring: RecurringTransaction[],
): SearchEntry[] {
  return [
    ...transactions
      .filter((t) => t && typeof t.description === 'string')
      .map((t) => ({
        key: `transaction:${t.id}`,
        title: t.description,
        detail: `Transaction · ${t.transactionDate ?? t.date ?? ''} · ${t.accountName ?? ''} · $${amountText(t.amount)}`,
        category: 'budget' as const,
        keywords: [
          t.kind,
          t.categoryName,
          t.notes,
          t.amount,
          t.accountName,
          dateWords(t.transactionDate ?? t.date),
        ]
          .map(plain)
          .join(' '),
        destination: {
          view: 'budgeting' as const,
          kind: 'transaction' as const,
          id: String(t.id),
          label: t.description,
        },
      })),
    ...recurring
      .filter((t) => t && typeof t.description === 'string')
      .map((t) => ({
        key: `recurring:${t.id}`,
        title: t.description,
        detail: `Recurring · ${t.frequency} · ${t.isActive ? 'Active' : 'Paused'} · $${amountText(t.amount)}`,
        category: 'budget' as const,
        keywords: [
          t.kind,
          t.categoryName,
          t.notes,
          t.accountName,
          t.amount,
          t.nextDueDate,
          t.startDate,
          dateWords(t.nextDueDate),
        ]
          .map(plain)
          .join(' '),
        destination: {
          view: 'budgeting' as const,
          kind: 'recurring' as const,
          id: String(t.id),
          label: t.description,
        },
      })),
  ].filter((e) => e.title && e.destination.id !== 'undefined');
}
export function stockEntries(stocks: Stock[]): SearchEntry[] {
  return stocks
    .filter((s) => s && typeof s.ticker === 'string' && s.ticker.length > 0)
    .map((s) => ({
      key: `stock:${s.ticker}`,
      title: s.ticker,
      detail: plain(s.companyName) || 'Portfolio holding',
      category: 'investments',
      keywords: [s.companyName, s.exchange, s.sharesOwned, s.paysDividend ? 'dividend' : '']
        .map(plain)
        .join(' '),
      destination: { view: 'investing', kind: 'holding', id: s.ticker, label: s.ticker },
    }));
}
export const articleEntries = (articles: Article[]): SearchEntry[] =>
  articles.map((a) => ({
    key: `article:${a.id}`,
    title: a.title,
    detail: `${a.source} · ${new Date(a.published_at).toLocaleDateString()}`,
    category: 'news',
    keywords: `${a.source} ${a.topic} ${a.published_at} ${dateWords(a.published_at)} ${a.url}`,
    destination: { view: 'news', kind: 'article', id: a.id, article: a },
  }));
export const runEntries = (runs: RunSummary[]): SearchEntry[] =>
  runs
    .filter(
      (r) =>
        r &&
        typeof r.id === 'string' &&
        typeof r.title === 'string' &&
        ['monte_carlo', 'markov', 'debt'].includes(r.kind),
    )
    .map((r) => ({
      key: `run:${r.id}`,
      title: r.title,
      detail: `Saved ${r.kind === 'debt' ? 'Debt payoff' : r.kind === 'markov' ? 'Markov' : 'Monte Carlo'} · ${r.years} years`,
      category: 'history',
      keywords: `${r.kind.replaceAll('_', ' ')} simulation forecast ${r.createdAt} ${r.years} ${r.p50}`,
      destination: { view: 'history', kind: 'run', id: r.id, label: r.title },
    }));

// Ranked all query words against one scoped index and retained duplicate names as distinct records.
export function searchEntries(entries: SearchEntry[], query: string, category = 'all') {
  const q = normalizeSearch(query.slice(0, 160)),
    words = q.split(' ').filter(Boolean),
    seen = new Set<string>();
  if (query.trim() && !q) return [];
  return entries
    .flatMap((entry, order) => {
      if (seen.has(entry.key) || (category !== 'all' && entry.category !== category)) return [];
      seen.add(entry.key);
      const title = normalizeSearch(entry.title),
        text = normalizeSearch(`${entry.title} ${entry.detail} ${entry.keywords}`);
      if (!words.every((word) => text.includes(word))) return [];
      const rank = !q
        ? entry.category === 'pages'
          ? 100
          : 0
        : title === q
          ? 1000
          : title.startsWith(q)
            ? 600
            : title.includes(q)
              ? 400
              : words.filter((w) => title.includes(w)).length * 30;
      return [{ entry, rank, order }];
    })
    .sort((a, b) => b.rank - a.rank || a.order - b.order)
    .map((r) => r.entry);
}
