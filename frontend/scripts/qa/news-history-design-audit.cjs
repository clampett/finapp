// Exercised redesigned pages in a disposable browser with explicitly synthetic headlines and saved forecasts.
const assert = require('node:assert/strict');
module.exports = async ({
  call,
  evaluate,
  invoke,
  wait,
  click,
  aria,
  shot,
  base,
  exportFolder,
  errors,
  fs,
}) => {
  const navigate = async (view) => {
    await call('Page.navigate', { url: `${base}/dashboard/?demo=true&profile=2&view=${view}` });
  };
  const value = async (selector, text) =>
    invoke(
      (s, v) => {
        const e = document.querySelector(s);
        if (!e) throw Error('Missing field ' + s);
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
  await navigate('news');
  await wait(`document.querySelectorAll('.news-card').length===12`);
  assert.equal(await evaluate(`document.querySelector('#news-publisher').options.length`), 25);
  await shot('news-design-desktop');
  await invoke(() => document.querySelector('.news-card').scrollIntoView({ block: 'center' }));
  await shot('news-design-cards');
  await click('More headlines');
  await wait(`document.querySelectorAll('.news-card').length===24`);
  await value('#news-publisher', 'fed');
  await wait(`document.querySelectorAll('.news-card').length===1`);
  assert(
    await evaluate(`document.querySelector('.news-card').textContent.includes('Federal Reserve')`),
  );
  await invoke(() => document.querySelector('.news-icon-button').click());
  await wait(`document.querySelector('.news-icon-button').getAttribute('aria-pressed')==='true'`);
  await click('Reading list');
  await wait(`document.querySelectorAll('.news-card').length===1`);
  await call('Page.reload');
  await wait(`document.querySelectorAll('.news-card').length===12`);
  await click('Reading list');
  await wait(`document.querySelectorAll('.news-card').length===1`);
  assert.equal(
    await evaluate(`document.querySelectorAll('.news-card img, .news-image').length`),
    0,
  );
  await click('Pause motion');
  assert.equal(
    await evaluate(
      `getComputedStyle(document.querySelector('.news-art-orbit')).animationPlayState`,
    ),
    'paused',
  );
  await invoke(() => document.querySelector('.news-icon-button').click());
  await wait(`document.querySelector('.news-empty')`);
  await click('Headlines');
  await value('.news-search input', 'economic briefing');
  await wait(`document.querySelectorAll('.news-card').length===12`);
  await aria('list view');
  await wait(`document.querySelector('.news-list')`);
  for (const width of [320, 390, 768, 1024]) {
    await call('Emulation.setDeviceMetricsOverride', {
      width,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    assert(
      await evaluate(`document.documentElement.scrollWidth<=innerWidth+1`),
      `News overflowed ${width}`,
    );
    if (width === 390) {
      await invoke(() => window.scrollTo(0, 0));
      await shot('news-design-mobile');
    }
  }
  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  assert.equal(
    await evaluate(`getComputedStyle(document.querySelector('.news-art-orbit')).animationName`),
    'none',
  );
  await invoke(() => localStorage.setItem('user-theme', 'light'));
  await call('Page.reload');
  await wait(`document.querySelector('.news-card')`);
  await shot('news-design-light');
  // Seeded complete, versioned hypothetical snapshots; production saved-run readers performed normal validation.
  await invoke(() => {
    const rows = Array.from({ length: 14 }, (_, i) => {
      const kind = i % 2 ? 'markov' : 'monte_carlo',
        years = i === 13 ? 20 : 10;
      const inputs = {
        years,
        sim_type: kind,
        inflation_rate: 0,
        annual_return: 0.07,
        annual_volatility: 0.15,
        annual_fee: 0,
        target: 100000,
        nodes: [],
      };
      const points = Array.from({ length: years + 1 }, (_, year) => ({
        year,
        p10: -100 + year * 10,
        p50: 1000 + year * 100 + i * 20,
        p90: 2000 + year * 200,
        reference: 1000 + year * 100,
      }));
      const last = points.at(-1);
      return {
        summary: {
          id: 'fixture-' + i,
          title: `Presentation scenario ${i + 1}`,
          kind,
          years,
          createdAt: new Date(Date.now() - i * 3600000).toISOString(),
          p10: last.p10,
          p50: last.p50,
          p90: last.p90,
        },
        inputs,
        result: { model_version: 3, status: 'success', inputs, [kind]: points, warnings: [] },
      };
    });
    localStorage.setItem('finapp-simulation-history-v1:demo:2', JSON.stringify(rows));
  });
  await navigate('history');
  await wait(`document.querySelectorAll('.history-run').length===12`);
  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  });
  assert.equal(
    await evaluate(`document.querySelector('.history-hero-summary strong').textContent`),
    '14',
  );
  await call('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1040,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await invoke(() => localStorage.setItem('user-theme', 'dark'));
  await call('Page.reload');
  await wait(`document.querySelector('.history-run')`);
  await shot('history-design-desktop');
  await invoke(() => document.querySelector('.history-run').scrollIntoView({ block: 'start' }));
  await shot('history-design-cards');
  await value('.history-filter-bar input', 'scenario 12');
  await wait(`document.querySelectorAll('.history-run').length===1`);
  await click('Export page CSV');
  await wait(`document.querySelector('.history-run h3').textContent.includes('scenario 12')`);
  assert(
    await evaluate(`document.querySelector('.history-page-scope').textContent.includes('1 of 12')`),
  );
  await click('Clear filters');
  await wait(`document.querySelectorAll('.history-run').length===12`);
  await invoke(() => document.querySelectorAll('.history-pick input')[0].click());
  await invoke(() => document.querySelectorAll('.history-pick input')[1].click());
  await wait(`document.querySelector('.history-selection-tray')?.textContent.includes('2 of 2')`);
  assert.equal(
    await evaluate(`document.querySelectorAll('.history-pick input:disabled').length`),
    10,
  );
  await click('Compare selected');
  await wait(
    `document.querySelector('.history-detail')?.textContent.includes('Simulation comparison')`,
  );
  await shot('history-design-comparison');
  await click('Close results');
  await click('Clear selection');
  await invoke(() => document.querySelectorAll('.history-pick input')[0].click());
  await click('Next');
  await wait(`document.querySelectorAll('.history-run').length===2`);
  assert(
    await evaluate(
      `document.querySelector('.history-selection-tray').textContent.includes('scenario 1')`,
    ),
  );
  await invoke(() => document.querySelectorAll('.history-pick input')[1].click());
  await click('Compare selected');
  await wait(
    `document.querySelector('.history-detail')?.textContent.includes('different horizons')`,
  );
  await click('Close results');
  await click('Clear selection');
  await invoke(() => document.querySelector('.history-run-actions button').click());
  await wait(`document.querySelector('.history-rename input')`);
  await value('.history-rename input', 'Reviewed scenario');
  await click('Rename');
  await wait(`document.querySelector('#run-detail-title')?.textContent==='Reviewed scenario'`);
  await click('Close results');
  await invoke(() => document.querySelector('[aria-label="Delete Reviewed scenario"]').click());
  await click('Cancel');
  assert.equal(await evaluate(`document.querySelectorAll('.history-delete-confirm').length`), 0);
  await invoke(() => document.querySelector('[aria-label="Delete Reviewed scenario"]').click());
  await invoke(() => document.querySelector('.history-delete-confirm button').click());
  await wait(`document.querySelectorAll('.history-run').length===1`);
  await click('Pause motion');
  await wait(`document.querySelector('.history-motion-paused')`);
  assert.equal(
    await evaluate(
      `getComputedStyle(document.querySelector('.history-archive-orbit')).animationPlayState`,
    ),
    'paused',
  );
  for (const width of [320, 390, 768, 1024]) {
    await call('Emulation.setDeviceMetricsOverride', {
      width,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    assert(
      await evaluate(`document.documentElement.scrollWidth<=innerWidth+1`),
      `History overflowed ${width}`,
    );
    if (width === 390) {
      await invoke(() => window.scrollTo(0, 0));
      await shot('history-design-mobile');
    }
  }
  await invoke(() => localStorage.setItem('user-theme', 'light'));
  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await call('Page.reload');
  await wait(`document.querySelector('.history-run')`);
  await shot('history-design-light');
  assert.equal(
    await evaluate(
      `getComputedStyle(document.querySelector('.history-archive-orbit')).animationName`,
    ),
    'none',
  );
  const exports = fs.readdirSync(exportFolder);
  assert(exports.some((n) => n.endsWith('.csv')));
  await invoke(() => localStorage.setItem('finapp-simulation-history-v1:demo:2', '[]'));
  await call('Page.reload');
  await wait(`document.querySelector('.history-empty')`);
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(
    'Passed 24-source news, filters, bookmarks/reload, responsive themes, motion controls; history page scope, CSV, comparison limits/cross-page selection, compatible/incompatible snapshots, rename/delete/cancel and empty states.',
  );
};
