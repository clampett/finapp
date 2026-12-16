const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { buildSync } = require('../../landing/node_modules/esbuild');
function load(file, extra = {}) {
  const values = new Map();
  const context = {
    module: { exports: {} },
    URL,
    AbortController,
    AbortSignal,
    TextEncoder,
    TextDecoder,
    crypto: webcrypto,
    btoa,
    atob,
    localStorage: { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) },
    sessionStorage: { getItem: () => null, setItem: () => {} },
    fetch: async () => ({ ok: true, json: async () => ({ articles: [] }) }),
    ...extra,
  };
  vm.runInNewContext(
    buildSync({
      entryPoints: [path.resolve(__dirname, '../../dashboard/src', file)],
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
      define: { 'import.meta.env.VITE_API_URL': '""' },
    }).outputFiles[0].text,
    context,
  );
  return { api: context.module.exports, context, values };
}
const model = load('search/search-model.ts').api;
const node = (id, name, more = {}) => ({
  id,
  name,
  nodeType: 'CHECKING',
  amountOrBalance: 1400,
  interestRateApr: 0,
  ...more,
});
test('search matched accents, case, several words, names, amounts and dates without regex interpretation', () => {
  const entries = model.budgetEntries(
    [
      {
        id: 7,
        description: 'Café groceries',
        kind: 'expense',
        amount: 1400,
        categoryName: 'Food',
        transactionDate: '2026-12-07',
        notes: 'Trader Joe',
      },
    ],
    [],
  );
  assert.equal(model.searchEntries(entries, '  CAFE  food  ')[0].destination.id, '7');
  assert.equal(model.searchEntries(entries, '$1,400').length, 1);
  assert.equal(model.searchEntries(entries, '2026-12-07').length, 1);
  assert.equal(model.searchEntries(entries, 'December groceries').length, 1);
  assert.equal(
    model.searchEntries(
      model.budgetEntries([{ id: 9, description: 'Coffee', kind: 'expense', amount: 112.5 }], []),
      '$112.50',
    ).length,
    1,
  );
  for (const query of ['.*', '[a-z]+', '<script>', 'not-in-this-workspace', '🦄'])
    assert.equal(model.searchEntries(entries, query).length, 0, query);
  assert.equal(model.searchEntries(entries, '      ').length, 1);
});
test('search preserved duplicate names and exact destination identifiers, removed nodes and what-if distinctions', () => {
  const graph = {
    nodes: [
      node('first', 'Savings'),
      node('second', 'Savings', { archived: true }),
      node('third', 'Salary', {
        nodeType: 'INCOME',
        scenarioKind: 'what-if',
        groupLabel: 'Less overtime',
      }),
    ],
    edges: [],
  };
  const entries = model.graphEntries(graph),
    before = JSON.stringify(entries);
  assert.equal(
    model.searchEntries(entries, 'savings', 'nodes').filter((e) => e.destination.kind === 'node')
      .length,
    2,
  );
  assert.equal(model.searchEntries(entries, 'removed')[0].destination.id, 'second');
  assert(model.searchEntries(entries, 'less overtime').some((e) => e.destination.kind === 'group'));
  assert.equal(JSON.stringify(entries), before);
});
test('search ranked exact item names first, deduplicated only stable identities, and combined category filters', () => {
  const pages = model.searchPages(false),
    records = model.runEntries([
      { id: 'a', title: 'Debt payoff', kind: 'debt', years: 10, createdAt: '2026-12-07', p50: 0 },
    ]);
  const combined = [...records, ...pages, ...records];
  assert.equal(model.searchEntries(combined, 'Debt payoff')[0].key, 'run:a');
  assert.equal(model.searchEntries(combined, 'Debt payoff', 'history').length, 1);
  assert.equal(model.searchEntries(combined, '', 'pages').length, pages.length);
  assert.equal(
    model.searchPages(true).some((e) => e.key === 'settings:Balances and currency'),
    false,
  );
  assert(
    model.searchEntries(pages, 'dark mode').some((e) => e.destination.section === 'Appearance'),
  );
});
test('malformed stored records were excluded before they could break the results renderer', () => {
  assert.equal(
    model.budgetEntries([null, { id: 1, description: { unsafe: 'object' } }], []).length,
    0,
  );
  assert.equal(model.runEntries([null, { id: 'x', title: { bad: 1 }, kind: 'unknown' }]).length, 0);
  assert.equal(
    model.stockEntries([null, { ticker: 'AAPL', companyName: { bad: 1 } }])[0].detail,
    'Portfolio holding',
  );
});
function run(i) {
  const inputs = { years: 1, sim_type: 'monte_carlo', inflation_rate: 0 };
  return {
    summary: {
      id: `run-${i}`,
      title: `Forecast ${i}`,
      kind: 'monte_carlo',
      createdAt: '2026-12-07T12:00:00Z',
      years: 1,
      p10: 10,
      p50: 20,
      p90: 30,
    },
    inputs,
    result: {
      model_version: 3,
      status: 'success',
      inputs,
      monte_carlo: [
        { year: 0, p10: 0, p50: 0, p90: 0, reference: 0 },
        { year: 1, p10: 10, p50: 20, p90: 30, reference: 20 },
      ],
    },
  };
}
test('read-only demo search loaded the right profile, preserved empty holdings, and found saved runs past page one', async () => {
  const { api, context, values } = load('search/search-sources.ts');
  values.set(
    'finapp-scenario-v2:demo:2',
    JSON.stringify({ nodes: [node('mine', 'My cash')], edges: [] }),
  );
  values.set(
    'finapp-scenario-v2:demo:1',
    JSON.stringify({ nodes: [node('other', 'Other profile secret')], edges: [] }),
  );
  values.set('finapp-holdings-v1:demo:2', '[]');
  values.set(
    'finapp-simulation-history-v1:demo:2',
    JSON.stringify(Array.from({ length: 14 }, (_, i) => run(i))),
  );
  const before = JSON.stringify([...values]),
    published = {};
  const failed = await api.loadSearchSources(
    { userId: 2, demo: true },
    new AbortController().signal,
    () => null,
    (name, rows) => (published[name] = rows),
  );
  assert.equal(failed.length, 0);
  assert.equal(published['Saved runs'].length, 14);
  assert.equal(published.Investments.length, 0);
  assert(published['Nodes & groups'].some((e) => e.title === 'My cash'));
  assert.equal(
    Object.values(published)
      .flat()
      .some((e) => e.title.includes('Other profile')),
    false,
  );
  assert(published['Budget records'].some((e) => e.title === 'Coffee Shop'));
  assert.equal(JSON.stringify([...values]), before);
  assert(context.localStorage);
});
test('private search read every history page with session headers and no cross-profile local fallback', async () => {
  const calls = [];
  const { api } = load('search/search-sources.ts', {
    sessionStorage: { getItem: () => 'test-tab-token' },
    fetch: async (url, options) => {
      calls.push({ url, options });
      const data = url.includes('simulation-runs')
        ? {
            items: [
              { ...run(Number(new URL('http://test' + url).searchParams.get('page'))).summary },
            ],
            total: 25,
            page: 0,
            size: 12,
          }
        : url.includes('graph/')
          ? { success: true, data: { nodes: [], edges: [] } }
          : url.includes('market/news')
            ? { articles: [] }
            : { data: [] };
      return { ok: true, json: async () => data };
    },
  });
  const published = {};
  await api.loadSearchSources(
    { userId: 99, demo: false },
    new AbortController().signal,
    () => null,
    (k, v) => (published[k] = v),
  );
  assert.equal(calls.filter((c) => c.url.includes('simulation-runs')).length, 3);
  assert.equal(published['Saved runs'].length, 3);
  assert(calls.every((c) => !c.options.method || c.options.method === 'GET'));
  assert(
    calls
      .filter((c) => c.url.includes('simulation-runs'))
      .every((c) => c.options.credentials === 'include'),
  );
  assert(calls.every((c) => !c.url.includes('query=') && !c.url.includes('search=')));
});
test('partial budget failures retained available records and listed the unavailable source', async () => {
  const { api } = load('search/search-sources.ts', {
    fetch: async (url) => ({
      ok: !url.includes('recurring'),
      json: async () =>
        url.includes('transactions')
          ? { data: [{ id: 1, description: 'Available groceries', kind: 'expense', amount: 12 }] }
          : url.includes('simulation-runs')
            ? { items: [], total: 0 }
            : url.includes('news')
              ? { articles: [] }
              : { data: [] },
    }),
  });
  const data = {};
  const failed = await api.loadSearchSources(
    { userId: 7, demo: false },
    new AbortController().signal,
    () => ({ nodes: [], edges: [] }),
    (k, v) => (data[k] = v),
  );
  assert(failed.includes('Budget records'));
  assert.equal(data['Budget records'][0].title, 'Available groceries');
});
test('aborted search never published late data and retained no results in a new scope', async () => {
  const ctrl = new AbortController();
  ctrl.abort();
  const { api } = load('search/search-sources.ts');
  let updates = 0;
  await api.loadSearchSources(
    { userId: 2, demo: true },
    ctrl.signal,
    () => ({ nodes: [], edges: [] }),
    () => updates++,
  );
  assert.equal(updates, 0);
});

test('later history-page failures retained already checked summaries and reported the partial source', async () => {
  const { api } = load('search/search-sources.ts', {
    fetch: async (url) => ({
      ok: !url.includes('page=1'),
      json: async () =>
        url.includes('simulation-runs')
          ? { items: [run(0).summary], total: 14, page: 0, size: 12 }
          : url.includes('news')
            ? { articles: [] }
            : { data: [] },
    }),
  });
  const sources = {};
  const failed = await api.loadSearchSources(
    { userId: 7, demo: false },
    new AbortController().signal,
    () => ({ nodes: [], edges: [] }),
    (key, entries) => (sources[key] = entries),
  );
  assert(failed.includes('Saved runs'));
  assert.equal(sources['Saved runs'][0].key, 'run:run-0');
});

test('crypto watchlists and goal amounts remained profile scoped and opened the existing feature', async () => {
  const { api, values } = load('search/search-sources.ts');
  values.set('finapp-holdings-v1:demo:2:crypto-list', '["BTC","BTC","ETH","https://bad.example"]');
  values.set(
    'finapp-scenario-v2:demo:2:goals',
    JSON.stringify({ income: { target: 987654, deadline: '2035-01-01' } }),
  );
  values.set('finapp-holdings-v1:demo:1:crypto-list', '["OTHER"]');
  const sources = {};
  await api.loadSearchSources(
    { userId: 2, demo: true },
    new AbortController().signal,
    () => ({ nodes: [], edges: [] }),
    (key, entries) => (sources[key] = entries),
  );
  const records = sources['Goals & watchlists'];
  assert.equal(records.length, 3);
  assert.equal(model.searchEntries(records, '987654')[0].destination.section, 'goals');
  assert.equal(model.searchEntries(records, 'BTC')[0].destination.section, 'crypto');
  assert.equal(model.searchEntries(records, 'OTHER').length, 0);
});

test('offline optional news retained saved headlines without failing workspace search', async () => {
  const { api, values } = load('search/search-sources.ts', {
    fetch: async () => {
      throw Error('offline');
    },
  });
  values.set('finapp-holdings-v1:demo:2', '[]');
  const article = {
    id: 'a'.repeat(24),
    title: 'Saved market briefing',
    url: 'https://finance.yahoo.com/news/example',
    source_id: 'yahoo',
    source: 'Yahoo Finance',
    topic: 'markets',
    published_at: '2026-12-14T12:00:00Z',
  };
  values.set('finapp-reading-list-v1:demo:2', JSON.stringify([article]));
  const published = {};
  const failures = await api.loadSearchSources(
    { userId: 2, demo: true },
    new AbortController().signal,
    () => ({ nodes: [], edges: [] }),
    (name, rows) => {
      published[name] = rows;
    },
  );
  assert.equal(failures.includes('News'), false);
  assert(published.News.some((row) => row.title === article.title));
});
