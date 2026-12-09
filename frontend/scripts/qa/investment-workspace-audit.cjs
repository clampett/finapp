const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Verified research interactions against explicitly synthetic price histories in a disposable profile.
module.exports = async ({
  call,
  invoke,
  evaluate,
  wait,
  click,
  shot,
  base,
  errors,
  exportFolder,
}) => {
  await call('Page.navigate', { url: `${base}/dashboard/?demo=true&profile=2&view=investing` });
  await wait(`document.querySelector('[aria-label="Investment market workspace"]')`);
  await wait(`document.querySelectorAll('.md-market-card .md-sparkline').length===8`);
  await wait(`document.querySelector('.tc-price-line')`);
  await shot('investment-workspace-desktop');
  assert.equal(await evaluate(`document.querySelectorAll('.md-market-card').length`), 8);
  assert.equal(
    await evaluate(`document.querySelector('.md-spark-grid').querySelectorAll('line').length`),
    26,
  );
  const key = 'finapp-market-watchlist-v1:finapp-holdings-v1:demo:2';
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
  const choose = async (symbol) => {
    await invoke(
      (symbol) =>
        document
          .querySelector(`.md-quick-picks button`)
          .parentElement.querySelectorAll('button')
          .forEach((b) => {
            if (b.textContent === symbol) b.click();
          }),
      symbol,
    );
    await wait(
      `document.querySelector('.md-research-name h2').textContent.startsWith('${symbol}')`,
    );
    await wait(`document.querySelector('.tc-price-line')`);
  };
  await evaluate(`document.querySelector('[aria-label="Next market charts"]').click()`);
  assert(
    (await evaluate(`document.querySelector('.md-carousel-track').style.transform`)).includes('-'),
  );
  await click('Pause market motion');
  assert.equal(
    await evaluate(
      `getComputedStyle(document.querySelector('.md-ticker-track')).animationPlayState`,
    ),
    'paused',
  );
  await click('Resume market motion');
  await set('[aria-label="Search market symbols"]', 'Berkshire');
  await wait(`document.querySelector('[role="listbox"]').textContent.includes('BRK-B')`);
  await invoke(() =>
    [...document.querySelectorAll('.md-search-menu button')]
      .find((b) => b.textContent.includes('BRK-B'))
      .click(),
  );
  await wait(`document.querySelector('.md-research-name h2').textContent.startsWith('BRK-B')`);
  await click('Add to watchlist');
  await wait(`JSON.parse(localStorage.getItem('${key}')).some(i=>i.symbol==='BRK-B')`);
  await invoke(() => document.querySelector('.md-research .md-header-actions button').click());
  await wait(`!JSON.parse(localStorage.getItem('${key}')).some(i=>i.symbol==='BRK-B')`);
  await choose('BTC');
  assert(await evaluate(`document.querySelector('.tc-price-block strong').textContent!=='—'`));
  assert(await evaluate(`document.querySelector('.tc-footer').textContent.includes('UTC')`));
  await choose('SPY');
  for (const label of ['1D', '5D', '6M', '1Y', '5Y', '1M']) {
    await invoke(
      (label) =>
        [...document.querySelectorAll('.tc-periods button')]
          .find((b) => b.textContent === label)
          .click(),
      label,
    );
    await wait(
      `document.querySelector('.tc-periods button[aria-pressed="true"]').textContent==='${label}' && document.querySelector('.tc-price-line')`,
    );
  }
  const inspection = await evaluate(
    `(()=>{const e=document.querySelector('[aria-label="Inspect price observations"]');return e.getBoundingClientRect().toJSON()})()`,
  );
  await call('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: inspection.x + inspection.width * 0.5,
    y: inspection.y + inspection.height * 0.4,
  });
  await wait(`document.querySelector('.tc-crosshair')`);
  await invoke(() => document.querySelector('[aria-label="Inspect price observations"]').focus());
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft' });
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft' });
  await invoke(() => document.querySelector('[aria-label="Zoom price chart in"]').click());
  await wait(`document.querySelector('.tc-chart-meta').textContent.includes('1.5')`);
  await click('Reset view');
  await wait(`document.querySelector('.tc-chart-meta').textContent.includes('Full range')`);
  await click('Return %');
  await wait(`document.querySelector('.tc-y-axis').textContent.includes('%')`);
  await invoke(() =>
    [...document.querySelectorAll('.tc-tools label')]
      .find((l) => l.textContent.includes('20-point average'))
      .querySelector('input')
      .click(),
  );
  await wait(`document.querySelector('.tc-average')`);
  await click('Price · USD');
  await wait(`document.querySelector('.tc-y-axis').textContent.includes('$')`);
  await shot('investment-interactive-chart');
  await click('Export chart CSV');
  for (
    let i = 0;
    i < 50 && !fs.readdirSync(exportFolder).some((f) => f.includes('SPY') && f.endsWith('.csv'));
    i++
  )
    await new Promise((resolve) => setTimeout(resolve, 100));
  const files = fs.readdirSync(exportFolder).filter((f) => f.includes('SPY') && f.endsWith('.csv'));
  assert(files.length);
  const csv = fs.readFileSync(path.join(exportFolder, files[0]), 'utf8');
  assert(csv.includes('Close (USD)'));
  await invoke(() =>
    document.querySelector('[aria-label="Research watchlist"]').scrollIntoView({ block: 'center' }),
  );
  await shot('investment-watchlist-portfolio');
  assert(await evaluate(`document.querySelector('.md-comparison path.md-comparison-line')!==null`));
  await click('Add to holdings');
  assert.equal(
    await evaluate(`document.querySelector('[aria-label="Ticker symbol"]').value`),
    'SPY',
  );
  await call('Page.reload');
  await wait(`document.querySelector('.md-market-card')`);
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('${key}')).length`), 9);
  // Verified the new allocation panel with duplicate lots, currency settings, retries and empty holdings.
  await invoke(() => {
    localStorage.setItem(
      'finapp-holdings-v1:demo:2',
      JSON.stringify([
        { symbol: 'AAPL', shares: 2, lastPrice: 200 },
        { symbol: 'AAPL', shares: 1, lastPrice: 200 },
      ]),
    );
    localStorage.setItem('finapp-balance-display-v2:demo:2', JSON.stringify({ currency: 'EUR' }));
  });
  await call('Page.reload');
  await wait(
    `document.querySelector('[aria-label="Portfolio diversification"]')?.textContent.includes('74 / 100')`,
  );
  assert(
    await evaluate(
      `document.querySelector('[aria-label="Portfolio diversification"]')?.textContent.includes('540.00')`,
    ),
  );
  assert(await evaluate(`!document.querySelector('p [aria-label="Portfolio diversification"]')`));
  await invoke(() =>
    document
      .querySelector('[aria-label="Portfolio diversification"]')
      .scrollIntoView({ block: 'center' }),
  );
  await shot('investment-diversification');
  await invoke(() =>
    localStorage.setItem(
      'finapp-holdings-v1:demo:2',
      JSON.stringify([{ symbol: 'FAIL', shares: 1, lastPrice: 200 }]),
    ),
  );
  await call('Page.reload');
  await wait(
    `document.querySelector('[aria-label="Portfolio diversification"]')?.textContent.includes('Fixture classification unavailable')`,
  );
  await click('Retry check');
  await wait(
    `document.querySelector('[aria-label="Portfolio diversification"]')?.textContent.includes('Fixture classification unavailable')`,
  );
  await invoke(() => localStorage.setItem('finapp-holdings-v1:demo:2', '[]'));
  await call('Page.reload');
  await wait(
    `document.querySelector('[aria-label="Portfolio diversification"]')?.textContent.includes('Add a stock')`,
  );
  assert(
    !(await evaluate(
      `document.querySelector('[aria-label="Portfolio diversification"]')?.textContent.includes('74 / 100')`,
    )),
  );
  for (const width of [320, 390, 768, 1024]) {
    await call('Emulation.setDeviceMetricsOverride', {
      width,
      height: 950,
      deviceScaleFactor: 1,
      mobile: width < 500,
    });
    await invoke(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    assert(
      await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),
      'Investment overflow ' + width,
    );
    if (width === 390) {
      await invoke(() => document.querySelector('.market-desk').scrollIntoView({ block: 'start' }));
      await shot('investment-workspace-mobile');
    }
  }
  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  assert.equal(
    await evaluate(`getComputedStyle(document.querySelector('.md-ticker-track')).animationName`),
    'none',
  );
  await call('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1040,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await invoke(() => {
    document.documentElement.setAttribute('data-theme', 'light');
    document.querySelector('.market-desk').scrollIntoView({ block: 'start' });
  });
  await shot('investment-workspace-light');
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(
    'Passed Investments discovery, watchlist persistence/removal, carousel pause/navigation, stock/crypto ranges, chart inspection, CSV, comparison, holding-form bridge, reduced motion and responsive themes.',
  );
};
