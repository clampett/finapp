const assert = require('node:assert/strict');

// Exercised persisted settings through the actual UI and compared display changes with unconverted model inputs.
module.exports = async ({
  call,
  invoke,
  evaluate,
  wait,
  click,
  shot,
  base,
  errors,
  simulationInputs,
  simulationResults,
}) => {
  const navigate = async (view, profile = 2) => {
    await call('Page.navigate', {
      url: `${base}/dashboard/?demo=true&profile=${profile}&view=${view}`,
    });
    await wait(`location.search.includes('view=${view}') && document.querySelector('main')`);
    if (view === 'settings')
      await wait(`document.body.textContent.includes('Balances and currency')`);
  };
  const set = (selector, value) =>
    invoke(
      (selector, value) => {
        const input = document.querySelector(selector);
        if (!input) throw Error('Missing field ' + selector);
        const proto =
          input.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, String(value));
        input.dispatchEvent(
          new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
        );
      },
      selector,
      value,
    );
  await invoke(() => {
    const key = 'finapp-scenario-v2:demo:2';
    const graph = JSON.parse(localStorage.getItem(key));
    graph.nodes.push({
      id: 'loan',
      name: 'Test loan',
      nodeType: 'DEBT',
      amountOrBalance: 5000,
      interestRateApr: 12,
      minPayment: 100,
    });
    localStorage.setItem(key, JSON.stringify(graph));
  });
  await navigate('settings');
  await click('Balances and currency');
  await wait(`document.body.textContent.includes('Apply display currency')`);
  await invoke(() => {
    const label = [...document.querySelectorAll('label')].find((e) =>
      e.textContent.includes('Display currency'),
    );
    label.querySelector('select').value = 'EUR';
    label.querySelector('select').dispatchEvent(new Event('change', { bubbles: true }));
  });

  await click('Apply display currency');
  await wait(`document.body.textContent.includes('Applied EUR across')`);
  await set('input[name="cash"]', 12345.67);
  await click('Apply starting balances');
  await wait(`document.body.textContent.includes('Starting balances applied')`);
  await click('Simulation defaults');
  const defaults = {
    years: 17,
    contribution: 31.5,
    inflation: 1.1,
    annualReturn: 4.3,
    volatility: 21.2,
    fee: 0.7,
    borrowingApr: 18,
    target: 123456.78,
  };
  for (const [key, value] of Object.entries(defaults)) await set(`input[name="${key}"]`, value);
  await invoke(() => {
    const field = (text) =>
      [...document.querySelectorAll('label')]
        .find((l) => l.textContent.includes(text))
        .querySelector('select');
    for (const [text, value] of [
      ['Default graph simulation', 'markov'],
      ['Historical asset class', 'BONDS'],
      ['Market return source', 'manual'],
      ['Debt comparison shown first', 'snowball'],
    ]) {
      const e = field(text);
      e.value = value;
      e.dispatchEvent(new Event('change', { bubbles: true }));
    }
    [...document.querySelectorAll('label')]
      .find((l) => l.textContent.includes('Include scheduled investment'))
      .querySelector('input')
      .click();
  });
  await click('Save simulation defaults');
  await wait(`document.body.textContent.includes('New simulations in this profile')`);
  await navigate('overview');
  await wait(`document.querySelector('[data-workspace-animation="balance"]')`);
  assert((await evaluate(`document.querySelector('.balance-equation').textContent`)).includes('€'));
  assert.equal(
    await evaluate(
      `JSON.parse(localStorage.getItem('finapp-scenario-v2:demo:2')).nodes.find(n=>n.id==='cash').amountOrBalance`,
    ),
    12345.67,
  );
  await shot('settings-currency-overview');
  await click('Pause motion');
  assert.equal(
    await evaluate(
      `getComputedStyle(document.querySelector('.equation-value')).animationPlayState`,
    ),
    'paused',
  );
  await click('Resume motion');
  assert.equal(
    await evaluate(
      `getComputedStyle(document.querySelector('.equation-value')).animationPlayState`,
    ),
    'running',
  );
  await navigate('graph');
  await wait(`document.querySelector('.canvas-node')`);
  assert((await evaluate(`document.querySelector('.financial-canvas').textContent`)).includes('€'));
  for (const [currency, rate, symbol] of [
    ['GBP', 0.8, '£'],
    ['EUR', 0.9, '€'],
  ]) {
    await invoke(
      (currency, rate) => {
        const key = 'finapp-balance-display-v2:demo:2';
        localStorage.setItem(key, JSON.stringify({ currency, rate }));
        window.dispatchEvent(new StorageEvent('storage', { key }));
      },
      currency,
      rate,
    );
    await wait(`document.querySelector('.financial-canvas').textContent.includes('${symbol}')`);
  }
  assert.equal(
    await evaluate(`document.querySelector('[aria-label="Simulation model"]').value`),
    'markov',
  );
  await click('Select plan groups');
  for (const model of ['markov', 'monte_carlo', 'debt']) {
    await set('[aria-label="Simulation model"]', model);
    await click('Simulate selection');
    await wait(
      `(()=>{const e=[...document.querySelectorAll('[role="dialog"] button')].find(b=>b.textContent.includes('Export results CSV'));return e&&!e.disabled})()`,
    );
    const payload = simulationInputs.at(-1);
    assert.equal(simulationResults.at(-1).result.status, 'success');
    assert.equal(payload.sim_type, model);
    assert.equal(payload.years, 17);
    assert.equal(payload.investment_rate, 31.5);
    assert(Math.abs(payload.inflation_rate - 0.011) < 1e-12);
    assert.equal(payload.annual_return, 0.043);
    assert.equal(payload.annual_volatility, 0.212);
    assert(Math.abs(payload.annual_fee - 0.007) < 1e-12);
    assert.equal(payload.borrowing_apr, 0.18);
    assert.equal(payload.asset_class, 'BONDS');
    assert.equal(payload.market_source, 'manual');
    assert.equal(payload.target, 123456.78);
    assert.equal(payload.nodes.find((n) => n.id === 'cash').balance, 12345.67);
    if (model === 'monte_carlo') {
      await click('Save simulation');
      await wait(
        `document.querySelector('[aria-label="Save simulation run"]').textContent.includes('Saved. Find')`,
      );
    }
    await evaluate(`document.querySelector('[aria-label="Close simulation"]').click()`);
  }
  await navigate('history');
  await wait(`document.querySelector('.saved-run-preview')`);
  assert(
    (await evaluate(`document.querySelector('.saved-run-stack').textContent`)).includes('17 years'),
  );
  await shot('settings-history-animation');
  await navigate('budgeting');
  await wait(`document.querySelector('[data-workspace-animation="ledger"]')`);
  assert((await evaluate(`document.querySelector('.ledger-activity').textContent`)).includes('€'));
  await shot('settings-ledger-animation');
  for (const width of [320, 390, 768, 1024]) {
    await call('Emulation.setDeviceMetricsOverride', {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: width < 500,
    });
    assert(
      await evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'),
      'Overflow at ' + width,
    );
  }
  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await navigate('overview');
  await wait(`document.querySelector('.equation-value')`);
  assert.equal(
    await evaluate(`getComputedStyle(document.querySelector('.equation-value')).animationName`),
    'none',
  );
  await shot('settings-overview-mobile');
  await navigate('overview', 1);
  await wait(`document.querySelector('.ov-balance-visual')`);
  assert(
    !(await evaluate(`document.querySelector('.ov-balance-visual').textContent`)).includes('€'),
    'Display preference leaked into another demo',
  );
  await navigate('settings');
  await click('Simulation defaults');
  assert.equal(await evaluate(`document.querySelector('input[name="years"]').value`), '17');
  await click('Balances and currency');
  await wait(`document.body.textContent.includes('Applied: EUR')`);
  assert.equal(await evaluate(`document.querySelector('input[name="rate"]')`), null);
  await call('Page.navigate', { url: `${base}/dashboard/?view=settings` });
  await wait(`document.querySelector('#user-display-name:not(:disabled)')`);
  await click('Balances and currency');
  await wait(`document.body.textContent.includes('Applied: USD')`);
  await invoke(() => {
    const select = [...document.querySelectorAll('label')]
      .find((e) => e.textContent.includes('Display currency'))
      .querySelector('select');
    select.value = 'JPY';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });

  await click('Apply display currency');
  await wait(`document.body.textContent.includes('Applied: JPY')`);
  assert.equal(
    await evaluate(`JSON.parse(localStorage.getItem('finapp-balance-display-v2:demo:2')).currency`),
    'EUR',
  );
  assert.equal(
    await evaluate(`JSON.parse(localStorage.getItem('finapp-balance-display-v2:user:7')).currency`),
    'JPY',
  );
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(
    'Verified applied currency, balance persistence, all three real model defaults, profile isolation, saved-run animations, responsive layouts and reduced motion.',
  );
};
