// Exercised app-wide search with scoped hypothetical records and normal destination components.
const assert = require('node:assert/strict');
module.exports = async ({ call, evaluate, invoke, wait, click, aria, shot, base, errors }) => {
  const value = async (selector, text) =>
    invoke(
      (s, v) => {
        const e = document.querySelector(s);
        if (!e) throw Error('Missing ' + s);
        Object.getOwnPropertyDescriptor(
          e instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype,
          'value',
        ).set.call(e, v);
        e.dispatchEvent(new Event('input', { bubbles: true }));
        e.dispatchEvent(new Event('change', { bubbles: true }));
      },
      selector,
      text,
    );
  const key = async (key, modifiers = 0) => {
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key, modifiers });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key, modifiers });
  };
  const search = async (query, category) => {
    await aria('Search workspace');
    await wait(`document.querySelector('.workspace-search-dialog[open]')`);
    assert.equal(
      await evaluate(`document.activeElement.getAttribute('aria-label')`),
      'Search all application content',
    );
    await value('.workspace-search-field input', query);
    if (category)
      await invoke(
        (label) =>
          [...document.querySelectorAll('.workspace-search-dialog nav button')]
            .find((b) => b.textContent === label)
            .click(),
        category,
      );
    await wait(
      `!document.querySelector('.workspace-search-status').textContent.includes('Checking')`,
    );
  };
  const result = async (id) => {
    await invoke((id) => {
      const option = [...document.querySelectorAll('[data-result-key]')].find(
        (e) => e.dataset.resultKey === id,
      );
      if (!option) throw Error('Missing result ' + id);
      option.click();
    }, id);
    await wait(`!document.querySelector('.workspace-search-dialog[open]')`);
  };
  await invoke(() => {
    const n = (id, name, nodeType, amountOrBalance, more = {}) => ({
      id,
      name,
      nodeType,
      amountOrBalance,
      interestRateApr: 0,
      ...more,
    });
    const graph = {
      nodes: [
        n('salary', 'Café Salary', 'INCOME', 7000),
        n('cash', 'Shared checking', 'CHECKING', 2000, { groupLabel: 'Core living plan' }),
        n('expense', 'Groceries & utilities', 'EXPENSE', 1200),
        n('loan', 'Credit union loan', 'DEBT', 3000, { interestRateApr: 6, minPayment: 100 }),
        n('cash2', 'Shared checking', 'CHECKING', 300),
        n('bike', 'Family bicycle', 'ASSET', 1000),
        n('removed', 'Old savings', 'SAVINGS', 500, { archived: true }),
        n('whatif', 'Extra shifts', 'INCOME', 500, {
          scenarioKind: 'what-if',
          groupLabel: 'More overtime',
        }),
      ],
      edges: [
        { id: 'e1', sourceNodeId: 'salary', targetNodeId: 'cash', monthlyFixedFlow: 7000 },
        { id: 'e2', sourceNodeId: 'cash', targetNodeId: 'expense', monthlyFixedFlow: 1200 },
        { id: 'e3', sourceNodeId: 'cash', targetNodeId: 'loan', monthlyFixedFlow: 100 },
      ],
      assumptions: { incomeBasis: 'net', taxRate: 0 },
    };
    localStorage.setItem('finapp-scenario-v2:demo:2', JSON.stringify(graph));
    localStorage.setItem(
      'finapp-budget-v1:demo:2',
      JSON.stringify({
        transactions: [
          {
            id: 101,
            description: 'Café groceries',
            kind: 'expense',
            amount: 112.5,
            accountName: 'Checking',
            categoryName: 'Food',
            transactionDate: '2026-12-07',
            notes: 'Costco receipt',
          },
        ],
        recurring: [
          {
            id: 201,
            description: 'Netflix subscription',
            kind: 'expense',
            amount: 18,
            accountName: 'Checking',
            frequency: 'monthly',
            intervalCount: 1,
            startDate: '2026-01-01',
            nextDueDate: '2026-12-10',
            isActive: true,
          },
        ],
      }),
    );
    localStorage.setItem(
      'finapp-holdings-v1:demo:2',
      JSON.stringify([
        {
          symbol: 'VTI',
          companyName: 'Vanguard Total Stock Market',
          shares: 20,
          lastPrice: 200,
          purchasePrice: 180,
          stockId: 1,
        },
      ]),
    );
    localStorage.setItem('finapp-holdings-v1:demo:2:crypto-list', JSON.stringify(['BTC', 'ETH']));
    localStorage.setItem(
      'finapp-scenario-v2:demo:2:goals',
      JSON.stringify({ netWorth: { target: 987654, deadline: '2035-01-01', startValue: 1000 } }),
    );
    const runs = Array.from({ length: 14 }, (_, i) => {
      const inputs = {
        years: 1,
        sim_type: 'monte_carlo',
        inflation_rate: 0,
        annual_return: 0.07,
        annual_volatility: 0.15,
        target: 1000,
        nodes: [],
      };
      return {
        summary: {
          id: `run-${i}`,
          title: i === 13 ? 'Long forgotten retirement' : 'Saved run ' + i,
          kind: 'monte_carlo',
          createdAt: new Date(Date.now() - i * 1000).toISOString(),
          years: 1,
          p10: 10,
          p50: 20,
          p90: 30,
        },
        inputs,
        result: {
          status: 'success',
          model_version: 3,
          inputs,
          monte_carlo: [
            { year: 0, p10: 0, p50: 0, p90: 0, reference: 0 },
            { year: 1, p10: 10, p50: 20, p90: 30, reference: 20 },
          ],
          warnings: [],
        },
      };
    });
    localStorage.setItem('finapp-simulation-history-v1:demo:2', JSON.stringify(runs));
    localStorage.setItem(
      'finapp-scenario-v2:demo:1',
      JSON.stringify({
        nodes: [n('private-other', 'Other profile secret', 'CHECKING', 10)],
        edges: [],
      }),
    );
  });
  await call('Page.reload');
  await wait(`document.querySelectorAll('.canvas-node').length===7`);
  await search('cafe salary', 'Nodes & groups');
  await shot('workspace-search-desktop');
  await result('node:salary');
  await wait(`document.querySelector('[aria-label="Close node editor"]')`);
  assert(
    await evaluate(`document.querySelector('.canvas-host').textContent.includes('Café Salary')`),
  );
  await search('connection groceries');
  await result('edge:e2');
  await wait(`document.querySelector('[aria-label="Close connection editor"]')`);
  await search('Core living plan', 'Nodes & groups');
  await result('group:cash');
  await wait(`document.body.innerText.includes('Selected Core living plan · 4 nodes')`);
  await search('Shared checking', 'Nodes & groups');
  assert.equal(
    await evaluate(
      `[...document.querySelectorAll('[data-result-key]')].filter(e=>e.dataset.resultKey.startsWith('node:')).length`,
    ),
    2,
  );
  await result('node:cash2');
  await wait(`document.body.innerText.includes('Opened Shared checking from workspace search')`);
  await search('old savings');
  await result('node:removed');
  await wait(`document.body.innerText.includes('Recently removed nodes')`);
  await search('costco', 'Budget records');
  await result('transaction:101');
  await wait(`[...document.querySelectorAll('input')].some(e=>e.value==='Café groceries')`);
  assert(
    await evaluate(`[...document.querySelectorAll('input')].some(e=>e.value==='Café groceries')`),
  );
  await click('Cancel');
  await search('Netflix', 'Budget records');
  await result('recurring:201');
  await wait(`[...document.querySelectorAll('input')].some(e=>e.value==='Netflix subscription')`);
  assert(
    await evaluate(
      `[...document.querySelectorAll('input')].some(e=>e.value==='Netflix subscription')`,
    ),
  );
  await click('Cancel');
  await search('Vanguard', 'Investments');
  await result('stock:VTI');
  await wait(
    `document.querySelector('[aria-label="Stock holdings"]')?.textContent.includes('VTI')`,
  );
  await search('Long forgotten', 'Saved runs');
  await result('run:run-13');
  await wait(
    `document.querySelector('#run-detail-title')?.textContent==='Long forgotten retirement'`,
  );
  await search('Technology companies', 'News');
  await result('article:' + 'c'.repeat(24));
  await wait(
    `document.querySelector('.news-search-spotlight')?.textContent.includes('Technology companies')`,
  );
  assert.equal(
    await evaluate(`document.querySelector('.news-search-spotlight a').hostname`),
    'www.cnbc.com',
  );
  await search('goals');
  await result('section:goals');
  await wait(`document.querySelector('.ov-goals')===document.activeElement`);
  await search('987654');
  await result('goal:netWorth');
  await wait(`document.querySelector('.ov-goals')===document.activeElement`);
  await search('BTC', 'Investments');
  await result('crypto:BTC');
  await wait(`document.activeElement?.getAttribute('data-search-coin')==='BTC'`);
  await search('exchange rates');
  await result('section:currencies');
  await wait(`document.activeElement?.getAttribute('aria-label')==='Foreign currency prices'`);
  await search('market briefing');
  await result('coach:markets');
  await wait(
    `document.querySelector('[aria-label="Coach workspace"] [aria-current="page"]')?.textContent==='Markets & news'`,
  );
  await search('comparison notebook');
  await result('coach:saved');
  await wait(
    `document.querySelector('[aria-label="Coach workspace"] [aria-current="page"]')?.textContent.includes('Saved comparisons')`,
  );
  await search('Ask AI Coach');
  await result('coach:chat');
  await wait(`document.activeElement?.getAttribute('aria-label')==='Ask FinApp a question'`);
  await search('Core living plan');
  await result('group:cash');
  await aria('Enter canvas fullscreen');
  await wait(
    `document.fullscreenElement || document.querySelector('.canvas-host').dataset.canvasExpanded==='true'`,
  );
  await invoke(() => document.querySelector('.canvas-host').focus());
  await key('k', 2);
  await wait(`document.querySelector('.workspace-search-dialog').open`);
  await key('Escape');
  await wait(`!document.querySelector('.workspace-search-dialog').open`);
  await aria('Exit canvas fullscreen');
  await invoke(() => {
    document.querySelector('[aria-label="Search workspace"]').click();
    document.querySelector('[aria-label="Close workspace search"]').click();
    document.querySelector('[aria-label="Search workspace"]').click();
  });
  await wait(
    `!document.querySelector('.workspace-search-status').textContent.includes('Checking')`,
  );
  await key('Escape');
  await invoke(() =>
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, isComposing: true, bubbles: true }),
    ),
  );
  assert.equal(await evaluate(`document.querySelector('.workspace-search-dialog').open`), false);
  await search('dark mode');
  await result('settings:Appearance');
  await wait(`document.querySelector('[aria-label="Close settings"]')`);
  await search('no-possible-matching-record-999999');
  assert.equal(await evaluate(`document.querySelectorAll('[data-result-key]').length`), 0);
  await key('Enter');
  assert(await evaluate(`document.querySelector('.workspace-search-dialog').open`));
  await value('.workspace-search-field input', '[.*]');
  await wait(`document.querySelector('.workspace-search-empty')`);
  await key('Escape');
  await wait(`!document.querySelector('.workspace-search-dialog').open`);
  assert.equal(
    await evaluate(`document.activeElement.getAttribute('aria-label')`),
    'Search workspace',
  );
  await key('k', 2);
  await wait(`document.querySelector('.workspace-search-dialog').open`);
  await value('.workspace-search-field input', 'Financial News');
  await key('ArrowDown');
  await key('ArrowUp');
  await key('Enter');
  await wait(`document.querySelector('.news-tab')`);
  await key('k', 4);
  await wait(`document.querySelector('.workspace-search-dialog').open`);
  await key('Escape');
  await aria('User profile and settings');
  await click('Workspace shortcuts');
  await wait(`document.querySelector('.workspace-search-dialog').open`);
  await key('Escape');
  await aria('User profile and settings');
  await click('Manage my assets');
  await wait(`document.body.innerText.includes('Your personal assets')`);
  await aria('User profile and settings');
  await click('My saved simulations');
  await wait(`document.querySelector('.history-tab')`);
  for (const view of [
    'overview',
    'graph',
    'cashflow',
    'budgeting',
    'investing',
    'ai',
    'news',
    'history',
    'settings',
  ]) {
    await call('Page.navigate', { url: `${base}/dashboard/?demo=true&profile=2&view=${view}` });
    await wait(`document.querySelector('[aria-label="Search workspace"]')`);
    assert(
      await evaluate(
        `document.querySelector('[aria-label="Search workspace"]').getBoundingClientRect().width>50`,
      ),
      view,
    );
  }
  // Checked scoped data after switching profiles while the search component was remounted.
  await value('#profile', '1');
  await search('Other profile secret');
  assert(
    await evaluate(
      `[...document.querySelectorAll('[data-result-key]')].some(e=>e.dataset.resultKey==='node:private-other')`,
    ),
  );
  await value('.workspace-search-field input', 'Café Salary');
  assert.equal(await evaluate(`document.querySelectorAll('[data-result-key]').length`), 0);
  await key('Escape');
  for (const width of [320, 390, 768, 1024]) {
    await call('Emulation.setDeviceMetricsOverride', {
      width,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await search('cash');
    assert(
      await evaluate(`document.documentElement.scrollWidth<=innerWidth+1`),
      `page overflow ${width}`,
    );
    assert(
      await evaluate(
        `document.querySelector('.workspace-search-dialog').getBoundingClientRect().width<=innerWidth`,
      ),
      `search overflow ${width}`,
    );
    if (width === 390) await shot('workspace-search-mobile');
    await key('Escape');
  }
  await invoke(() => localStorage.setItem('user-theme', 'light'));
  await call('Page.reload');
  await wait(`document.querySelector('[aria-label="Search workspace"]')`);
  await search('cash');
  await shot('workspace-search-light');
  await key('Escape');
  await call('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1040,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await call('Page.navigate', { url: `${base}/dashboard/?view=settings` });
  await wait(
    `document.querySelector('#user-display-name') && !document.querySelector('#user-display-name').disabled`,
  );
  await value('#user-display-name', 'Unsaved searchable account');
  await search('Financial News');
  await result('page:news');
  await wait(`document.querySelector('#settings-exit-title')?.closest('dialog').open`);
  await click('Keep editing');
  assert.equal(
    await evaluate(`document.querySelector('#user-display-name').value`),
    'Unsaved searchable account',
  );
  await search('Financial News');
  await result('page:news');
  await wait(`document.querySelector('#settings-exit-title')?.closest('dialog').open`);
  await click('Discard and leave');
  await wait(`document.querySelector('.news-tab')`);
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(
    'Passed shared search on every tab; node/group/removed-node framing, budget records, holdings, news, history beyond page one, goals/settings, menu shortcuts, literal/empty queries, keyboard/IME-safe handlers, profile scope, draft guards and responsive themes.',
  );
};
