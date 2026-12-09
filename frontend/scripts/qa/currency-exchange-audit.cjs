const assert = require('node:assert/strict');

// Exercised real UI conversions against explicit fixture quotes, including unavailable and stale-cache states.
module.exports = async ({ call, invoke, evaluate, wait, click, shot, base, errors }) => {
  const navigate = async (view) => {
    await call('Page.navigate', { url: `${base}/dashboard/?demo=true&profile=2&view=${view}` });
    await wait(`location.search.includes('view=${view}') && document.querySelector('main')`);
  };
  const set = (selector, value) =>
    invoke(
      (selector, value) => {
        const e = document.querySelector(selector);
        if (!e) throw Error('Missing ' + selector);
        Object.getOwnPropertyDescriptor(
          e.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype,
          'value',
        ).set.call(e, value);
        e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      },
      selector,
      value,
    );
  const result = () =>
    evaluate(`document.querySelector('[aria-label="Converted currency amount"]').textContent`);
  await navigate('settings');
  await wait(`document.body.textContent.includes('Balances and currency')`);
  await click('Balances and currency');
  await wait(`document.querySelector('[aria-label="Fetched display exchange rate"]')`);
  const select = `[aria-label="Fetched display exchange rate"]`;
  assert.equal(await evaluate(`document.querySelector('input[name="rate"]')`), null);
  const codes = await evaluate(
    `Array.from(document.querySelectorAll('select')).find(s=>s.options.length===10).options.length`,
  );
  assert.equal(codes, 10);
  await invoke(() => {
    const e = [...document.querySelectorAll('select')].find((s) => s.options.length === 10);
    e.value = 'CNY';
    e.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await wait(`document.querySelector('${select}').textContent.includes('7.2')`);
  await click('Apply display currency');
  await wait(`document.body.textContent.includes('Applied: CNY')`);
  assert.deepEqual(
    await evaluate(`JSON.parse(localStorage.getItem('finapp-balance-display-v2:demo:2'))`),
    { currency: 'CNY' },
  );
  await shot('fx-settings');
  await navigate('investing');
  await wait(`document.querySelector('[aria-label="Currency conversion"]')`);
  await wait(
    `document.querySelector('[aria-label="Converted currency amount"]').textContent.includes('900')`,
  );
  assert.equal(await result(), '€900.00');
  await set('#fx-amount', '123.45');
  await set('[aria-label="Convert from currency"]', 'EUR');
  await set('[aria-label="Convert to currency"]', 'JPY');
  assert.equal(await result(), '¥20,575');
  await evaluate(`document.querySelector('[aria-label="Swap conversion currencies"]').click()`);
  assert.equal(await result(), '€0.74');
  for (const [from, to, expected] of [
    ['GBP', 'AUD', 'A$231.47'],
    ['INR', 'MXN', 'MX$27.43'],
    ['CHF', 'CAD', 'CA$188.81'],
  ]) {
    await set('[aria-label="Convert from currency"]', from);
    await set('[aria-label="Convert to currency"]', to);
    assert.equal(await result(), expected);
  }
  await set('#fx-amount', '0');
  assert.equal(await result(), 'CA$0.00');
  for (const invalid of ['', '-1', '1e4', '1,000', '<script>', '1000000000001']) {
    await set('#fx-amount', invalid);
    assert.equal(await result(), '—');
  }
  await invoke(() => document.querySelector('[aria-label="Convert EUR"]').click());
  await set('#fx-amount', '1000');
  assert.equal(await result(), '€900.00');
  await click('Use EUR for balances');
  await wait(`document.body.textContent.includes('Applied EUR to workspace balances')`);
  assert.equal(
    await evaluate(`JSON.parse(localStorage.getItem('finapp-balance-display-v2:demo:2')).currency`),
    'EUR',
  );
  await invoke(() => document.querySelector('.fx-converter').scrollIntoView({ block: 'center' }));
  await shot('fx-converter-desktop');
  await click('Pause converter motion');
  assert.equal(
    await evaluate(
      `getComputedStyle(document.querySelector('.fx-route-packet')).animationPlayState`,
    ),
    'paused',
  );
  await click('Resume converter motion');
  assert.equal(
    await evaluate(
      `getComputedStyle(document.querySelector('.fx-route-packet')).animationPlayState`,
    ),
    'running',
  );
  for (const width of [320, 390, 768, 1024]) {
    await call('Emulation.setDeviceMetricsOverride', {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: width < 500,
    });
    await invoke(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    assert(
      await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),
      'FX overflow at ' + width,
    );
    if (width === 390) await shot('fx-converter-mobile');
  }
  await call('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1040,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  assert.equal(
    await evaluate(`getComputedStyle(document.querySelector('.fx-route-packet')).animationName`),
    'none',
  );
  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  });
  await invoke(() => document.documentElement.setAttribute('data-theme', 'light'));
  await shot('fx-converter-light');
  await invoke(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await invoke(async () => new Promise((resolve) => setTimeout(resolve, 5100)));
  await invoke(() => {
    const original = window.fetch.bind(window);
    window.fetch = (url, options) => {
      if (String(url).includes('/market/currencies')) {
        const quotes = JSON.parse(localStorage.getItem('finapp-fx-quotes-v1')).map((q) => ({
          ...q,
          ...(q.code === 'EUR' ? { per_usd: 0.95, usd_per_unit: 1 / 0.95 } : {}),
          as_of: new Date().toISOString(),
        }));
        return Promise.resolve(new Response(JSON.stringify(quotes), { status: 200 }));
      }
      return original(url, options);
    };
  });
  await click('Refresh exchange rates');
  await wait(
    `document.querySelector('[aria-label="Converted currency amount"]').textContent==='€950.00'`,
  );
  assert(
    await evaluate(`document.body.textContent.includes('0.95 per USD')`),
    'Refreshed rate did not update workspace display',
  );
  assert.equal(
    await evaluate(
      `JSON.parse(localStorage.getItem('finapp-scenario-v2:demo:2')).nodes.find(n=>n.id==='cash').amountOrBalance`,
    ),
    10000,
  );
  await invoke(async () => new Promise((resolve) => setTimeout(resolve, 5100)));
  await invoke(() => {
    const original = window.fetch.bind(window);
    window.auditRateRequests = 0;
    window.fetch = (url, options) => {
      if (String(url).includes('/market/currencies')) {
        window.auditRateRequests++;
        return Promise.resolve(new Response('{}', { status: 503 }));
      }
      return original(url, options);
    };
  });
  await click('Refresh exchange rates');
  await wait(`document.querySelector('.fx-warning')`);
  assert.equal(await result(), '€950.00', 'Refresh failure discarded the last rate');
  await click('Refresh exchange rates');
  assert.equal(await evaluate('window.auditRateRequests'), 1, 'Refresh was not throttled');
  await invoke(() => {
    const cache = JSON.parse(localStorage.getItem('finapp-fx-quotes-v1'));
    localStorage.setItem(
      'finapp-fx-quotes-v1',
      JSON.stringify(
        cache.map((q) => ({ ...q, as_of: new Date(Date.now() - 3600000).toISOString() })),
      ),
    );
  });
  await call('Page.addScriptToEvaluateOnNewDocument', {
    source: `{
    const original = window.fetch.bind(window);
    window.fetch = (url, options) => String(url).includes('/market/currencies') ? Promise.resolve(new Response('{}', { status: 503 })) : original(url, options);
  }`,
  });
  await navigate('overview');
  await wait(`document.querySelector('.wealth-map')`);
  await wait(`document.body.textContent.includes('last available rate')`);
  assert(
    (await evaluate(`document.querySelector('.wealth-map').textContent`)).includes('What you owe'),
  );
  assert(
    !(await evaluate(`document.querySelector('.wealth-map').textContent`)).includes('Liabilities'),
  );
  await shot('fx-net-worth');
  await click('Pause motion');
  assert.equal(
    await evaluate(
      `getComputedStyle(document.querySelector('.wealth-branch-active')).animationPlayState`,
    ),
    'paused',
  );
  await click('Resume motion');
  await invoke(() => localStorage.removeItem('finapp-fx-quotes-v1'));
  await navigate('investing');
  await wait(`document.querySelector('.fx-warning')`);
  assert.equal(await result(), '—');
  await wait(`document.body.textContent.includes('Showing USD until a valid rate is fetched')`);
  await set('[aria-label="Convert to currency"]', 'USD');
  assert.equal(await result(), '$1,000.00');
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(
    'Passed automatic settings rates, all currency options, cross conversions, swapping, input validation, pause/reduced motion, responsive layouts, throttled outage fallback, cached reload and missing-rate disclosure.',
  );
};
