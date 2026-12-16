const assert = require('node:assert/strict');

// Verified stored hostile labels and enforced CSP in an isolated browser without contacting external hosts.
module.exports = async ({ call, invoke, evaluate, wait, shot, base, errors }) => {
  const payload = '<img src="/security-probe" onerror="globalThis.__securityXss=1">';
  await invoke((payload) => {
    localStorage.setItem(
      'finapp-scenario-v2:demo:2',
      JSON.stringify({
        nodes: [
          {
            id: 'security-income',
            name: payload,
            nodeType: 'INCOME',
            amountOrBalance: 1000,
            interestRateApr: 0,
            position: { x: 80, y: 100 },
          },
        ],
        edges: [],
      }),
    );
  }, payload);
  await call('Page.navigate', { url: `${base}/dashboard/?demo=true&profile=2&view=graph` });
  await wait(`document.querySelector('.financial-canvas .canvas-node')`);
  const stored = await invoke(
    (payload) => ({
      text: [...document.querySelectorAll('.canvas-node')].some((node) =>
        node.textContent.includes(payload),
      ),
      image: !!document.querySelector('.canvas-node img'),
      executed: !!globalThis.__securityXss,
    }),
    payload,
  );
  assert.equal(stored.text, true);
  assert.equal(stored.image, false);
  assert.equal(stored.executed, false);
  await invoke(() => {
    globalThis.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (event) =>
      globalThis.__cspViolations.push(event.effectiveDirective),
    );
    const script = document.createElement('script');
    script.textContent = 'globalThis.__inlineCspExecuted = true';
    document.head.append(script);
  });
  await wait(`globalThis.__cspViolations.length>0`);
  assert.equal(await evaluate(`Boolean(globalThis.__inlineCspExecuted)`), false);
  assert(await evaluate(`globalThis.__cspViolations.includes('script-src-elem')`));
  assert.equal(
    await evaluate(
      `performance.getEntriesByType('resource').filter((r) => r.name.includes('/security-probe')).length`,
    ),
    0,
  );
  await shot('security-stored-xss');
  await call('Page.navigate', { url: `${base}/login` });
  await wait(`document.querySelector('#reset-request-form')`);
  await invoke(() => (document.querySelector('details').open = true));
  await shot('security-password-recovery');
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(
    'Passed real-CSP browser checks: stored graph HTML rendered as text; no injected image/request/script executed; inline scripts blocked; password-recovery form available.',
  );
};
