const assert = require('node:assert/strict');

// Reproduced missing-key recovery and the merged strategy/layout regressions in an isolated browser.
module.exports = async ({ call, invoke, evaluate, wait, click, shot, base, errors }) => {
  const navigate = (view, demo = true) =>
    call('Page.navigate', {
      url: `${base}/dashboard/?${demo ? 'demo=true&profile=2&' : ''}view=${view}`,
    });
  const seed = await invoke(async () => {
    const key = 'finapp-budget-v1:demo:2';
    const secret = 'isolated-recovery-fixture';
    const base = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      'PBKDF2',
      false,
      ['deriveKey'],
    );
    const aes = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: new TextEncoder().encode(key), iterations: 100000, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      aes,
      new TextEncoder().encode(
        JSON.stringify({
          transactions: [
            {
              id: 1,
              kind: 'expense',
              description: 'Saved recovery groceries',
              amount: 25,
              transactionDate: '2026-12-08',
            },
          ],
          recurring: [],
        }),
      ),
    );
    const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
    const raw = `enc:v1:${b64(iv)}:${b64(new Uint8Array(cipher))}`;
    localStorage.setItem(key, raw);
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('finapp-demo-crypto-v1', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('keys');
      open.onerror = () => reject(open.error);
      open.onsuccess = async () => {
        const db = open.result;
        const wrong = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
          'encrypt',
          'decrypt',
        ]);
        const tx = db.transaction('keys', 'readwrite');
        tx.objectStore('keys').put(aes, 'fixture-original');
        tx.objectStore('keys').put(wrong, key);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
    sessionStorage.removeItem(key + ':k');
    return { raw, graph: localStorage.getItem('finapp-scenario-v2:demo:2') };
  });
  await navigate('budgeting');
  await wait(`document.querySelector('[aria-label="Demo budget recovery"]')`);
  assert.equal(await evaluate('localStorage.getItem("finapp-budget-v1:demo:2")'), seed.raw);
  await click('Start a new demo budget');
  await click('Cancel');
  assert.equal(await evaluate('localStorage.getItem("finapp-budget-v1:demo:2")'), seed.raw);
  await shot('demo-budget-recovery');
  await invoke(async () => {
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('finapp-demo-crypto-v1', 1);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('keys', 'readwrite');
        const store = tx.objectStore('keys');
        const original = store.get('fixture-original');
        original.onsuccess = () => {
          store.put(original.result, 'finapp-budget-v1:demo:2');
          store.delete('fixture-original');
        };
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  });
  await click('Retry saved budget');
  await wait(`!document.querySelector('[aria-label="Demo budget recovery"]')`);
  await wait('document.body.textContent.includes("Saved recovery groceries")');
  assert.equal(await evaluate('localStorage.getItem("finapp-budget-v1:demo:2:k")'), null);
  const raw = await evaluate('localStorage.getItem("finapp-budget-v1:demo:2")');
  await invoke(async () => {
    await new Promise((resolve) => {
      const open = indexedDB.open('finapp-demo-crypto-v1', 1);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('keys', 'readwrite');
        tx.objectStore('keys').delete('finapp-budget-v1:demo:2');
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
      };
    });
  });
  await call('Page.reload');
  await wait(
    'document.body.textContent.includes("This demo was reopened with sample budget records")',
  );
  await wait(`!document.querySelector('[aria-label="Demo budget recovery"]')`);
  await wait('document.body.textContent.includes("Grocery Trip")');
  assert(
    await invoke(
      (raw) =>
        Object.keys(localStorage).some(
          (key) =>
            key.startsWith('finapp-budget-v1:demo:2:recovery:') &&
            localStorage.getItem(key) === raw,
        ),
      raw,
    ),
  );
  assert.equal(await evaluate('localStorage.getItem("finapp-scenario-v2:demo:2")'), seed.graph);

  await invoke(() => {
    const node = (id, nodeType, amountOrBalance) => ({
      id,
      name: id,
      nodeType,
      amountOrBalance,
      interestRateApr: 0,
    });
    const graph = {
      nodes: [
        node('pay', 'INCOME', 10000),
        node('bills', 'EXPENSE', 600),
        node('invest', 'INVESTMENT', 100000),
        node('save', 'SAVINGS', 20000),
      ],
      edges: [
        {
          id: 'i',
          sourceNodeId: 'pay',
          targetNodeId: 'invest',
          monthlyFixedFlow: 300,
          percentageFlow: null,
        },
        {
          id: 's',
          sourceNodeId: 'pay',
          targetNodeId: 'save',
          monthlyFixedFlow: 100,
          percentageFlow: null,
        },
      ],
      assumptions: { incomeBasis: 'net', taxRate: 0 },
    };
    localStorage.setItem('finapp-scenario-v2:demo:2', JSON.stringify(graph));
  });
  await call('Page.reload');
  await wait('document.querySelector(".bd-strategy")');
  await click('Save strategy');
  await wait('document.querySelector(".bd-strategy-badge")?.textContent.includes("100.0% match")');
  const metric = await evaluate('document.querySelector(".bd-strategy-metrics").textContent');
  assert(metric.includes('$600.00') && metric.includes('$400.00'), metric);
  await invoke(() => {
    const key = 'finapp-scenario-v2:demo:2';
    const graph = JSON.parse(localStorage.getItem(key));
    graph.nodes.find((n) => n.id === 'invest').amountOrBalance *= 10;
    localStorage.setItem(key, JSON.stringify(graph));
  });
  await call('Page.reload');
  await wait('document.querySelector(".bd-strategy-badge")?.textContent.includes("100.0% match")');

  const selectLayout = (name) =>
    invoke((name) => {
      const button = [
        ...document.querySelectorAll('[aria-label="Overview display layout"] button'),
      ].find((b) => b.textContent.includes(name));
      if (!button) throw Error('Missing layout ' + name);
      button.click();
    }, name);
  await navigate('settings');
  await wait(`document.body.textContent.includes('Appearance')`);
  await click('Appearance');
  await wait(`document.querySelector('[aria-label="Overview display layout"]')`);
  await invoke(() => {
    const original = Storage.prototype.setItem;
    window.restoreStorage = () => {
      Storage.prototype.setItem = original;
    };
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('finapp-overview-layout-v1:')) throw Error('quota');
      return original.call(this, key, value);
    };
  });
  await selectLayout('Budgeting Focus');
  await wait('document.body.textContent.includes("Browser storage could not save")');
  assert(
    await evaluate(
      `document.querySelector('[aria-label="Overview display layout"] button[aria-pressed=true]').textContent.includes("Balanced Overview")`,
    ),
  );
  await invoke(() => window.restoreStorage());
  for (const [layout, heading] of [
    ['Budgeting Focus', 'Monthly budget overview'],
    ['Portfolio Focus', 'Investments & wealth overview'],
    ['Balanced Overview', 'Financial overview'],
  ]) {
    await selectLayout(layout);
    await wait('document.body.textContent.includes("Overview set to")');
    await navigate('overview');
    await wait('document.querySelector(".ov-hero h1")');
    assert.equal(await evaluate('document.querySelector(".ov-hero h1").textContent'), heading);
    await wait('document.querySelector(".composition-panel")');
    for (const width of [320, 390, 768, 1024]) {
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: width < 800,
      });
      assert(
        await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),
        `${layout} overflowed ${width}`,
      );
    }
    await shot('release-' + layout.split(' ')[0].toLowerCase());
    await call('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1040,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await navigate('settings');
    await wait(`document.body.textContent.includes('Appearance')`);
    await click('Appearance');
    await wait(`document.querySelector('[aria-label="Overview display layout"]')`);
  }

  await navigate('settings', false);
  await wait('document.querySelector("#user-display-name:not(:disabled)")');
  await invoke(() => {
    const input = document.querySelector('#user-display-name');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(
      input,
      'Unsaved profile name',
    );
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click('Appearance');
  await selectLayout('Portfolio Focus');
  await wait('document.body.textContent.includes("saved to your account")');
  await click('Profile');
  assert.equal(
    await evaluate('document.querySelector("#user-display-name").value'),
    'Unsaved profile name',
  );
  await click('Appearance');
  await invoke(() => {
    const original = window.fetch.bind(window);
    window.fetch = (url, options) =>
      String(url).includes('/users/me') && options?.method === 'PUT'
        ? Promise.reject(new TypeError('Audit network unavailable'))
        : original(url, options);
  });
  await selectLayout('Budgeting Focus');
  await wait('document.body.textContent.includes("Audit network unavailable")');
  assert(
    await evaluate(
      `document.querySelector('[aria-label="Overview display layout"] button[aria-pressed=true]').textContent.includes("Portfolio Focus")`,
    ),
  );
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(
    'Passed lost/stale key recovery, preserved records, confirmed reset/cancel, monthly strategy accounting, all three responsive layouts, storage/network save rollback and unsaved profile preservation.',
  );
};
