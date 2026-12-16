// Exercised an isolated browser and the actual simulation engine; replaced live history with explicitly synthetic observations.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const { securityHeaders } = require('../../server/security/gateway-security');
const { browserRuntime } = require('./browser-runtime.cjs');
const frontend = path.resolve(__dirname, '../..');
const root = path.join(frontend, 'build/dashboard');
const out = path.join(frontend, 'build/qa');
fs.mkdirSync(out, { recursive: true });
const articles = [
  [
    'a',
    'Markets steady as investors assess the week ahead',
    'yahoo',
    'Yahoo Finance',
    'markets',
    'finance.yahoo.com',
  ],
  [
    'b',
    'Federal Reserve publishes its latest policy update',
    'fed',
    'Federal Reserve',
    'economy',
    'www.federalreserve.gov',
  ],
  [
    'c',
    'Technology companies report quarterly earnings',
    'cnbc',
    'CNBC',
    'technology',
    'www.cnbc.com',
  ],
  [
    'd',
    'How households are thinking about retirement saving',
    'bbc',
    'BBC Business',
    'personal-finance',
    'www.bbc.com',
  ],
].map(([id, title, source_id, source, topic, host], i) => ({
  id: id.repeat(24),
  title,
  source_id,
  source,
  topic,
  url: `https://${host}/news/fixture-${id}`,
  published_at: new Date(Date.now() - i * 3600000).toISOString(),
}));
const feed = {
  status: 'ready',
  pending: false,
  fetched_at: new Date().toISOString(),
  articles,
  sources: articles.map((a) => ({
    id: a.source_id,
    name: a.source,
    status: 'ready',
    updated_at: new Date().toISOString(),
  })),
};
if (process.argv.includes('--news-history-design')) {
  const catalog = require('../../server/coach/data/news-sources.json');
  feed.sources = catalog.map((s) => ({
    id: s.id,
    name: s.name,
    status: 'ready',
    updated_at: feed.fetched_at,
  }));
  feed.articles = catalog.map((s, i) => ({
    id: i.toString(16).padStart(24, '0'),
    title: `${s.name} economic briefing ${i + 1}`,
    source_id: s.id,
    source: s.name,
    topic: s.topic,
    url: `https://${s.hosts[0]}/news/fixture-${i}`,
    published_at: new Date(Date.now() - i * 3600000).toISOString(),
  }));
}
const graph = {
  nodes: [
    {
      id: 'income',
      name: 'Household salary',
      nodeType: 'INCOME',
      amountOrBalance: 7000,
      interestRateApr: 0,
    },
    {
      id: 'cash',
      name: 'Checking',
      nodeType: 'CHECKING',
      amountOrBalance: 10000,
      interestRateApr: 0,
    },
    {
      id: 'invest',
      name: 'Retirement',
      nodeType: 'INVESTMENT',
      amountOrBalance: 20000,
      interestRateApr: 7,
    },
    {
      id: 'expense',
      name: 'Living expenses',
      nodeType: 'EXPENSE',
      amountOrBalance: 2500,
      interestRateApr: 0,
    },
  ],
  edges: [],
};
const userProfile = { id: 7, username: 'testuser', displayName: 'Test User', profilePicture: null };
const simulationInputs = [],
  simulationResults = [];
let python,
  pythonBase,
  simulationResponseDelay = 0;
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  // Applied the same CSP and browser headers as the production gateway to fixture-based UI audits.
  res.set = (name, value) => {
    if (typeof name === 'object') Object.entries(name).forEach(([key, val]) => res.setHeader(key, val));
    else res.setHeader(name, value);
    return res;
  };
  securityHeaders({path:url.pathname,secure:false},res,() => {});
  if (url.pathname === '/static/finapp-cash-flow-groups-sample.csv') {
    res.setHeader('Content-Type', 'text/csv');
    res.end(fs.readFileSync(path.join(frontend, 'static/finapp-cash-flow-groups-sample.csv')));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (process.argv.includes('--investment-workspace') && url.pathname === '/api/v1/market/diversification') {
      // Returned explicitly synthetic classifications without contacting a market provider.
      const holdings = (url.searchParams.get('holdings') ?? '').split(',').map((p) => p.split(':'));
      const total = holdings.reduce((sum, [, value]) => sum + Number(value), 0);
      const failed = holdings.some(([symbol]) => symbol === 'FAIL');
      res.writeHead(failed ? 503 : 200, {'Content-Type':'application/json'});
      res.end(JSON.stringify(failed ? {detail:'Fixture classification unavailable'} : {
        score:74, rating:'Moderately diversified', total_value:total,
        by_type:[{name:'Stocks',percent:100}], by_sector:[{name:'Technology',percent:100}],
        warnings:[{level:'medium',code:'sector',message:'Fixture sector concentration'}], unclassified:[],
      }));
      return;
    }
    if (process.argv.includes('--investment-workspace') && url.pathname === '/api/v1/market/stocks/search') {
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      res.setHeader('Content-Type','application/json');
      res.end(JSON.stringify(q.includes('bitcoin') ? [{symbol:'BTC',name:'Bitcoin',kind:'crypto',exchange:'CCC',currency:'USD'}] : q.includes('berk') ? [{symbol:'BRK-B',name:'Berkshire Hathaway',kind:'stock',exchange:'NYQ',currency:'USD'}] : q.includes('micro') ? [{symbol:'MSFT',name:'Microsoft',kind:'stock',exchange:'NMS',currency:'USD'}] : []));
      return;
    }
    const marketChart = url.pathname.match(/^\/api\/v1\/market\/(stocks|crypto)\/([A-Z0-9.-]+)\/chart$/);
    if (process.argv.includes('--investment-workspace') && marketChart) {
      const symbol=marketChart[2], period=url.searchParams.get('period') ?? '1mo';
      const days={ '1d':1,'5d':5,'1mo':32,'6mo':180,'1y':365,'5y':1500 }[period];
      const count=period==='1d'?78:Math.min(days,1500), step=period==='1d'?300000:86400000;
      const hash=[...symbol].reduce((a,c)=>a+c.charCodeAt(0),0);
      const basePrice=marketChart[1]==='crypto'?(symbol==='BTC'?60000:symbol==='ETH'?3000:120):80+hash%200;
      const end=Date.UTC(2026,11,8,20), points=Array.from({length:count},(_,i)=>({date:period==='1d'?new Date(end-(count-1-i)*step).toISOString():new Date(end-(count-1-i)*step).toISOString().slice(0,10),close:basePrice*(1+Math.sin(i*.35+hash)*.015+(hash%2?1:-1)*i/count*.08)}));
      res.setHeader('Content-Type','application/json'); res.end(JSON.stringify({symbol,period,currency:'USD',interval:period==='1d'?'5m':'1d',timezone:'America/New_York',adjusted:period!=='1d',stale:false,fetched_at:new Date().toISOString(),points})); return;
    }
    if (process.argv.includes('--investment-workspace') && /^\/api\/v1\/market\/stocks\/[A-Z0-9.-]+$/.test(url.pathname)) {
      const symbol=url.pathname.split('/').at(-1); res.setHeader('Content-Type','application/json'); res.end(JSON.stringify({symbol,name:symbol,currency:'USD',latest_price:200,latest_date:'2026-12-08',history:[{date:'2026-12-07',close:190},{date:'2026-12-08',close:200}],cagr:.05,expected_annual_return:.05,annual_volatility:.15,stats_start_date:'2025-12-08',stats_end_date:'2026-12-08'})); return;
    }
    if (url.pathname === '/api/v1/market/currencies') {
      const rates = { EUR: .9, GBP: .8, JPY: 150, CAD: 1.3, AUD: 1.5, CHF: .85, MXN: 20, INR: 90, CNY: 7.2 };
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(Object.entries(rates).map(([code, rate]) => ({ code, name: code, per_usd: rate, usd_per_unit: 1 / rate, change_percent: 0, as_of: new Date().toISOString() }))));
      return;
    }
    if (url.pathname === '/api/v1/coach/value-asset') {
      const value = JSON.parse(body);
      if (value.description.includes('slow')) await sleep(1500);
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          success: true,
          data: {
            description: '2019 Toyota RAV4',
            amount: value.referenceValue ?? 15000,
            estimatorVersion: 2,
            aiReviewed: true,
            model: 'qwen2.5:1.5b',
            categoryName: 'Vehicles',
            source: 'provided',
            verified: false,
            currency: 'USD',
            notes: 'This is your reference amount, not a verified current resale value.',
          },
        }),
      );
      return;
    }
    if (url.pathname === '/api/v1/auth/session') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ userId: 7 }));
      return;
    }
    if (url.pathname === '/api/v1/users/me') {
      if (req.method === 'PUT') Object.assign(userProfile, JSON.parse(body));
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: true, data: userProfile }));
      return;
    }
    if (url.pathname === '/api/v1/simulate') {
      const input = JSON.parse(body);
      const delay = simulationResponseDelay;
      simulationInputs.push(input);
      const response = await fetch(pythonBase + '/api/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      const result = await response.json();
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      simulationResults.push({ input, result });
      res.writeHead(response.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
      return;
    }
    if (process.argv.includes('--workspace-search') && url.pathname.includes('/market/stocks/')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          symbol: url.pathname.split('/').at(-1),
          name: 'Test holding',
          currency: 'USD',
          latest_price: 200,
          latest_date: '2026-12-07',
          history: [
            { date: '2026-11-01', close: 190 },
            { date: '2026-12-01', close: 200 },
          ],
          cagr: 0.07,
          annual_volatility: 0.15,
        }),
      );
      return;
    }
    if (
      process.argv.includes('--workspace-search') &&
      ['/api/v1/transactions', '/api/v1/recurring-transactions'].includes(url.pathname)
    ) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ data: [] }));
      return;
    }
    let data =
      url.pathname === '/api/v1/market/news'
        ? feed
        : url.pathname.startsWith('/api/v1/graph/')
          ? { success: true, data: graph }
          : url.pathname.includes('/market/stocks/')
            ? { latest_price: 200 }
            : url.pathname.includes('recurring') ||
                url.pathname === '/api/v1/stocks' ||
                url.pathname.includes('positions')
              ? { data: [] }
              : url.pathname.includes('simulation-runs')
                ? { items: [], total: 0, page: 0, size: 12 }
                : {};
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(data));
    return;
  }

  const isDashboard = url.pathname.startsWith('/dashboard');
  const relative = isDashboard
    ? url.pathname.startsWith('/dashboard/assets/')
      ? url.pathname.slice('/dashboard/'.length)
      : 'index.html'
    : url.pathname.startsWith('/assets/')
      ? url.pathname.slice(1)
      : url.pathname === '/'
        ? 'index.html'
        : url.pathname.slice(1).replace(/\/$/, '') + '.html';
  const file = path.join(isDashboard ? root : path.join(frontend, 'build/landing'), relative);
  if (!fs.existsSync(file)) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.setHeader(
    'Content-Type',
    file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html',
  );
  res.end(fs.readFileSync(file));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let edge, ws;
(async () => {
  const repo = path.resolve(__dirname, '../../..');
  const venvPython = path.join(
    repo,
    process.platform === 'win32'
      ? 'python-backend/.venv/Scripts/python.exe'
      : 'python-backend/.venv/bin/python',
  );
  const pythonBin =
    process.env.AUDIT_PYTHON ||
    (fs.existsSync(venvPython) ? venvPython : process.platform === 'win32' ? 'python' : 'python3');
  python = spawn(pythonBin, [path.join(__dirname, 'simulation-server.py')], {
    cwd: path.join(repo, 'python-backend'),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let boot = '',
    diagnostic = '';
  python.stdout.on('data', (data) => {
    boot += data;
  });
  python.stderr.on('data', (data) => {
    diagnostic += data;
  });
  for (let i = 0; i < 200 && !boot.includes('AUDIT_PORT='); i++) await sleep(50);
  const match = boot.match(/AUDIT_PORT=(\d+)/);
  if (!match) throw Error('Calculation service failed: ' + diagnostic);
  pythonBase = 'http://127.0.0.1:' + match[1];
  for (let i = 0; i < 200; i++) {
    try {
      if ((await fetch(pythonBase + '/health')).ok) break;
    } catch {}
    await sleep(50);
  }
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const profile = fs.mkdtempSync(path.join(out, 'browser-profile-'));
  const defaultBrowser = () => {
    const candidates =
      process.platform === 'win32'
        ? [
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
            'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
          ]
        : process.platform === 'darwin'
          ? [
              '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
              '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
              '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
            ]
          : ['microsoft-edge', 'brave-browser', 'google-chrome', 'chromium', 'chromium-browser'];
    if (process.platform === 'linux') {
      const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
      for (const name of candidates) {
        const hit = dirs.map((dir) => path.join(dir, name)).find((file) => fs.existsSync(file));
        if (hit) return hit;
      }
      return candidates[0];
    }
    return candidates.find((file) => fs.existsSync(file)) || candidates[0];
  };
  edge = spawn(
    process.env.AUDIT_BROWSER || defaultBrowser(),
    [
      '--headless=new',
      '--disable-gpu',
      '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { windowsHide: true, stdio: 'ignore' },
  );
  let port;
  for (let i = 0; i < 100; i++) {
    try {
      port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
      break;
    } catch {}
    await sleep(100);
  }
  if (!port) throw Error('Headless browser did not start');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let acceptDialog = false;
  let chooserOpened = false;
  let id = 0;
  const pending = new Map(),
    errors = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result);
    } else if (m.method === 'Page.javascriptDialogOpening')
      call('Page.handleJavaScriptDialog', { accept: acceptDialog });
    else if (m.method === 'Page.fileChooserOpened') chooserOpened = true;
    else if (m.method === 'Runtime.exceptionThrown')
      errors.push(
        m.params.exceptionDetails.text +
          ':' +
          (m.params.exceptionDetails.exception?.description ?? ''),
      );
  });
  const call = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      pending.set(n, { resolve, reject });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const { evaluate, invoke, test } = browserRuntime(call);
  const aria = async (label) =>
    invoke((label) => {
      const button = [...document.querySelectorAll('[aria-label]')].find(
        (el) => el.getAttribute('aria-label') === label,
      );
      if (!button) throw Error('Control not found: ' + label);
      button.click();
    }, label);
  const wait = async (expression) => {
    for (let i = 0; i < 120; i++) {
      if (await test(expression)) return;
      await sleep(100);
    }
    throw Error(
      'Timed out: ' +
        expression +
        ' errors=' +
        JSON.stringify(errors) +
        ' body=' +
        (await evaluate('document.body.innerText.slice(-2000)')),
    );
  };
  const click = async (text) => {
    const clicked = await invoke((text) => {
      const b = [...document.querySelectorAll('button')].find((b) =>
        b.textContent.trim().includes(text),
      );
      if (!b) throw Error('Button not found: ' + text);
      b.click();
      return true;
    }, text);
    assert(clicked);
  };
  const shot = async (name) => {
    await sleep(250);
    const r = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(r.data, 'base64'));
  };
  const argumentProbe = '\";globalThis.__qaInjected=true;//\n` ${neverExecute} \u2028 \u2029';
  assert.deepEqual(
    await invoke((value) => ({ value, injected: Boolean(globalThis.__qaInjected) }), argumentProbe),
    { value: argumentProbe, injected: false },
  );
  const exportFolder = fs.mkdtempSync(path.join(out, 'csv-exports-'));
  const checkedCsvModels = new Set();
  await call('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: exportFolder });
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Emulation.setFocusEmulationEnabled', { enabled: true });
  await call('Page.setWebLifecycleState', { state: 'active' });
  await call('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "sessionStorage.setItem('finapp_user_id','7');sessionStorage.setItem('finapp_session_token','fixture-tab-key');if(!localStorage.getItem('user-theme'))localStorage.setItem('user-theme','dark');",
  });

  await call('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  });
  await call('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1040,
    deviceScaleFactor: 1,
    mobile: false,
  });
  if (process.argv.includes('--mac'))
    await call('Page.addScriptToEvaluateOnNewDocument', {
      source: "Object.defineProperty(navigator,'platform',{get:()=> 'MacIntel'});",
    });
  await call('Page.addScriptToEvaluateOnNewDocument', {
    source: `{const original=Element.prototype.requestFullscreen;if(original)Element.prototype.requestFullscreen=function(...args){return original.apply(this,args).catch(error=>{window.auditFullscreenError=error.name+': '+error.message;throw error;});};}`,
  });
  if (process.argv.includes('--fullscreen-fallback'))
    await call('Page.addScriptToEvaluateOnNewDocument', {
      source: 'Element.prototype.requestFullscreen=undefined;',
    });
  // Granted fullscreen only to this disposable audit origin so headless browser policy could not mask native top-layer tests.
  await call('Browser.grantPermissions', { permissions: ['automaticFullscreen'], origin: base });
  await call('Page.navigate', { url: base + '/dashboard/?demo=true&profile=2&view=graph' });
  await wait('document.querySelector(".financial-canvas .canvas-node")');
  if (process.argv.includes('--investment-workspace')) {
    await require('./investment-workspace-audit.cjs')({ call, invoke, evaluate, wait, click, shot, base, errors, exportFolder });
    await call('Browser.close').catch(() => {}); return;
  }
  if (process.argv.includes('--security')) {
    await require('./security-browser-audit.cjs')({call,invoke,evaluate,wait,shot,base,errors});
    await call('Browser.close').catch(() => {}); return;
  }
  if (process.argv.includes('--currency-exchange')) {
    await require('./currency-exchange-audit.cjs')({ call, invoke, evaluate, wait, click, shot, base, errors });
    await call('Browser.close').catch(() => {});
    return;
  }
  if (process.argv.includes('--settings-application')) {
    await require('./settings-application-audit.cjs')({ call, invoke, evaluate, wait, click, shot, base, errors, simulationInputs, simulationResults });
    await call('Browser.close').catch(() => {});
    return;
  }
  if (process.argv.includes('--investments-release')) {
    await require('./investments-release-audit.cjs')({
      call,
      invoke,
      evaluate,
      wait,
      click,
      shot,
      base,
      errors,
    });
    await call('Browser.close').catch(() => {});
    return;
  }
  if (process.argv.includes('--public-layout')) {
    await require('./public-layout-audit.cjs')({ call, invoke, wait, shot, base, errors });
    await call('Browser.close').catch(() => {});
    return;
  }
  if (process.argv.includes('--workspace-search')) {
    await require('./workspace-search-audit.cjs')({
      call,
      evaluate,
      invoke,
      wait,
      click,
      aria,
      shot,
      base,
      errors,
    });
    await call('Browser.close').catch(() => {});
    return;
  }
  if (process.argv.includes('--live-news')) {
    await call('Page.navigate', {
      url: 'http://localhost:8080/dashboard/?demo=true&profile=2&view=news',
    });
    await wait(`document.querySelectorAll('#news-publisher option').length===25`);
    await wait(`document.querySelector('.news-card')`);
    await invoke(() => document.querySelector('.news-card').scrollIntoView({ block: 'center' }));
    assert.equal(
      await evaluate(`document.querySelectorAll('.news-card img, .news-image').length`),
      0,
    );
    await shot('news-design-live-headlines');
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log('Verified live localhost headlines, 24-source catalog, and text-only news cards.');
    await call('Browser.close').catch(() => {});
    return;
  }
  if (process.argv.includes('--news-history-design')) {
    await require('./news-history-design-audit.cjs')({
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
    });
    await call('Browser.close').catch(() => {});
    return;
  }
  if (process.argv.includes('--overview-design')) {
    await invoke(() => {
      localStorage.setItem('finapp-holdings-v1:demo:2', '[]');
      localStorage.setItem(
        'finapp-scenario-v2:demo:2',
        JSON.stringify({
          nodes: [
            {
              id: 'cash',
              name: 'Checking',
              nodeType: 'CHECKING',
              amountOrBalance: 1500,
              interestRateApr: 0,
            },
            {
              id: 'save',
              name: 'Savings',
              nodeType: 'SAVINGS',
              amountOrBalance: 2500,
              interestRateApr: 0,
            },
            {
              id: 'invest',
              name: 'Investments',
              nodeType: 'INVESTMENT',
              amountOrBalance: 6000,
              interestRateApr: 0,
            },
            {
              id: 'asset',
              name: 'Property',
              nodeType: 'ASSET',
              amountOrBalance: 10000,
              interestRateApr: 0,
            },
            {
              id: 'debt',
              name: 'Loan',
              nodeType: 'DEBT',
              amountOrBalance: 4000,
              minPayment: 100,
              interestRateApr: 5,
            },
            {
              id: 'pay',
              name: 'Pay',
              nodeType: 'INCOME',
              amountOrBalance: 3000,
              interestRateApr: 0,
            },
            {
              id: 'cost',
              name: 'Rent',
              nodeType: 'EXPENSE',
              amountOrBalance: 1200,
              interestRateApr: 0,
            },
            {
              id: 'whatif',
              name: 'Alternative pay',
              nodeType: 'INCOME',
              amountOrBalance: 99999,
              interestRateApr: 0,
              scenarioKind: 'what-if',
            },
          ],
          edges: [],
          assumptions: { incomeBasis: 'net', taxRate: 0, incomeGrowth: 0, expenseGrowth: 0 },
        }),
      );
    });
    await call('Page.navigate', { url: base + '/dashboard/?demo=true&profile=2&view=overview' });
    await wait(`document.querySelector('.ov-kpi strong')?.textContent==='$20,000.00'`);
    const kpi = (label) =>
      invoke(
        (label) =>
          [...document.querySelectorAll('.ov-kpi')]
            .find((c) => c.textContent.includes(label))
            .querySelector('strong').textContent,
        label,
      );
    assert.equal(await kpi('Loans & overdrafts'), '$4,000.00');
    assert.equal(await kpi('Monthly take-home'), '$3,000.00');
    assert.equal(await kpi('Available after bills'), '$1,700.00');
    assert(await evaluate(`document.querySelector('.ov-compass').textContent.includes('43.3%')`));
    const angle = () => evaluate(`document.querySelector('.equation-value').getAnimations()[0].currentTime`);
    const first = await angle();
    await sleep(160);
    assert.notEqual(await angle(), first);
    await click('Pause motion');
    await wait(
      `getComputedStyle(document.querySelector('.equation-value')).animationPlayState==='paused'`,
    );
    await sleep(50);
    const frozen = await angle();
    await sleep(160);
    assert.equal(await angle(), frozen);
    await click('Resume motion');
    await shot('overview-design-desktop');
    await invoke(() => document.querySelector('.ov-chart-grid').scrollIntoView({ block: 'start' }));
    await shot('overview-design-charts');
    await wait(`document.querySelector('[aria-label="Financial breakdown"]')`);
    await invoke(() =>
      [...document.querySelectorAll('[aria-label="Financial breakdown"] button')]
        .find((b) => b.textContent === 'Assets')
        .click(),
    );
    await wait(`document.querySelector('[aria-label="Asset breakdown view"]')`);
    await click('By account & holding');
    assert(
      await evaluate(
        `document.querySelector('.composition-panel').textContent.includes('Property')`,
      ),
    );
    await invoke(() =>
      [...document.querySelectorAll('[aria-label="Financial breakdown"] button')]
        .find((b) => b.textContent === 'Debts')
        .click(),
    );
    assert(
      await evaluate(
        `document.querySelector('.composition-panel').textContent.includes('$4,000.00')`,
      ),
    );
    await click('Export snapshot CSV');
    for (
      let i = 0;
      i < 100 && !fs.existsSync(path.join(exportFolder, 'finapp-overview-snapshot.csv'));
      i++
    )
      await sleep(50);
    const csv = fs.readFileSync(path.join(exportFolder, 'finapp-overview-snapshot.csv'), 'utf8');
    assert(csv.includes('"Net worth","16000"'));
    assert(csv.includes('"After bills","1700"'));
    assert(csv.includes('"Balance sheet","USD"'));
    await invoke(() => {
      const form = document.querySelector('.ov-goals form');
      for (const [type, value] of [
        ['number', '20000'],
        ['date', '2030-01-01'],
      ]) {
        const input = form.querySelector(`input[type="${type}"]`);
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await invoke(() => document.querySelector('.ov-goals form').requestSubmit());
    assert.equal(
      await evaluate(
        `JSON.parse(localStorage.getItem('finapp-scenario-v2:demo:2:goals')).netWorth.target`,
      ),
      20000,
    );
    await call('Page.reload');
    await wait(`document.querySelector('.ov-goals')?.textContent.includes('Target: $20,000')`);
    for (const width of [320, 390, 768, 1024]) {
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      assert(
        await evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'),
        `Overview overflowed ${width}px`,
      );
      if (width === 390) {
        await invoke(() => window.scrollTo(0, 0));
        await shot('overview-design-mobile');
      }
    }
    await call('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    assert.equal(
      await evaluate(`getComputedStyle(document.querySelector('.equation-value')).animationName`),
      'none',
    );
    await invoke(() => localStorage.setItem('user-theme', 'light'));
    await call('Page.reload');
    await wait(`document.querySelector('.ov-kpi strong')?.textContent==='$20,000.00'`);
    await shot('overview-design-light');
    await invoke(() => {
      const g = JSON.parse(localStorage.getItem('finapp-scenario-v2:demo:2'));
      g.nodes.find((n) => n.id === 'debt').amountOrBalance = 30000;
      g.nodes.find((n) => n.id === 'cash').amountOrBalance = -500;
      g.nodes.find((n) => n.id === 'pay').disabled = true;
      localStorage.setItem('finapp-scenario-v2:demo:2', JSON.stringify(g));
    });
    await call('Page.reload');
    await wait(`document.querySelector('.ov-status-warning')`);
    assert.equal(await kpi('Monthly funding gap'), '$1,300.00');
    assert.equal(await kpi('Loans & overdrafts'), '$30,500.00');
    assert.equal(await evaluate(`document.querySelectorAll('[role="dialog"]').length`), 0);
    assert(
      await evaluate(
        `document.querySelector('.ov-compass').textContent.includes('No take-home income')`,
      ),
    );
    await invoke(() =>
      localStorage.setItem('finapp-scenario-v2:demo:2', JSON.stringify({ nodes: [], edges: [] })),
    );
    await call('Page.reload');
    await wait(`document.querySelector('.ov-status')?.textContent.includes('Build your scenario')`);
    assert.equal(await kpi('Total assets'), '$0.00');
    await click('Edit scenario');
    await wait(`document.querySelector('.financial-canvas')`);
    assert.equal(errors.length, 0, errors.join('\n'));
    await call('Browser.close').catch(() => {});
    console.log(
      'Passed overview balance reconciliation, motion/pause, composition modes, CSV export, goal persistence, empty/negative plans, navigation and responsive themes.',
    );
    return;
  }
  if (process.argv.includes('--coach-design')) {
    await call('Page.navigate', { url: base + '/dashboard/?demo=true&profile=2&view=ai' });
    await wait(`document.querySelector('.ac-blueprint-current')`);
    const snapshot = await evaluate(`localStorage.getItem('finapp-scenario-v2:demo:2')`);
    const offset = () =>
      evaluate(
        `getComputedStyle(document.querySelector('.ac-blueprint-current')).strokeDashoffset`,
      );
    const first = await offset();
    await sleep(160);
    assert.notEqual(await offset(), first);
    await click('Pause motion');
    await wait(
      `getComputedStyle(document.querySelector('.ac-blueprint-current')).animationPlayState==='paused'`,
    );
    await sleep(50);
    const frozen = await offset();
    await sleep(160);
    assert.equal(await offset(), frozen);
    await click('Resume motion');
    await shot('coach-design-desktop');
    await invoke(() => {
      const l = [...document.querySelectorAll('.ac-lab label')].find((l) =>
        l.textContent.includes('Time horizon'),
      );
      const select = l.querySelector('select');
      select.value = '5';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await click('Run this comparison');
    await wait(`document.querySelector('.ac-comparison')`);
    assert.equal(simulationResults.length, 2);
    const result = simulationResults[0].result;
    const p50 = result.monte_carlo.at(-1).p50;
    assert(
      await invoke(
        (value) =>
          document.querySelector('.ac-outcome-cards').textContent.includes(
            new Intl.NumberFormat('en-US', {
              style: 'currency',
              currency: 'USD',
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            }).format(value),
          ),
        p50,
      ),
      'Rendered coach outcome did not match Python',
    );
    assert.equal(
      await evaluate(`document.querySelectorAll('.ac-forecast path[opacity=".13"]').length`),
      2,
    );
    await invoke(() => document.querySelector('.ac-comparison').scrollIntoView({ block: 'start' }));
    await shot('coach-design-results');
    await click('Downside · P10');
    assert.equal(
      await evaluate(`document.querySelectorAll('.ac-forecast path[opacity=".13"]').length`),
      0,
    );
    await click('Range · P10–P90');
    await invoke(() => {
      const e = document.querySelector('[aria-label="Explore forecast years"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '0');
      e.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert(
      await evaluate(`document.querySelector('.ac-year-readout').textContent.includes('Year 0')`),
    );
    await click('Export comparison CSV');
    for (
      let i = 0;
      i < 100 && !fs.existsSync(path.join(exportFolder, 'finapp-coach-comparison.csv'));
      i++
    )
      await sleep(50);
    const csv = fs.readFileSync(path.join(exportFolder, 'finapp-coach-comparison.csv'), 'utf8');
    assert(csv.includes('Baseline P90 (USD)'));
    assert(csv.includes('Monte Carlo'));
    assert(csv.includes(String(p50)));
    await click('Save comparison');
    await click('Saved comparisons (1)');
    await wait(`document.querySelector('.ac-notebook .ac-comparison')`);
    assert.equal(
      await evaluate(`localStorage.getItem('finapp-scenario-v2:demo:2')`),
      snapshot,
      'Coach changed the main graph',
    );
    await click('Scenario comparison');
    await invoke(() => {
      const l = [...document.querySelectorAll('.ac-lab label')].find((l) =>
        l.textContent.includes('Forecast model'),
      );
      const select = l.querySelector('select');
      select.value = 'markov';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await wait(`!document.querySelector('.ac-comparison')`);
    await click('Use a copy of my scenario');
    assert(
      await evaluate(
        `document.querySelector('.ac-context-strip').textContent.includes('SCENARIO COPY')`,
      ),
    );
    simulationResponseDelay = 1000;
    await click('Run this comparison');
    await wait(`document.querySelector('.ac-running')`);
    await click('Cancel comparison');
    await wait(`document.querySelector('.ac-lab').textContent.includes('Comparison stopped')`);
    await sleep(1200);
    assert.equal(
      await evaluate(`document.querySelectorAll('.ac-comparison').length`),
      0,
      'Cancelled results reappeared',
    );
    simulationResponseDelay = 0;
    await click('Run this comparison');
    await wait(`document.querySelector('.ac-comparison')`);
    assert(simulationResults.some((r) => r.input.sim_type === 'markov'));
    await click('Talk through my results');
    await wait(
      `document.querySelector('[aria-label="Conversation"]').textContent.includes('FinApp guide')`,
    );
    assert(
      await evaluate(
        `document.querySelector('[aria-label="Conversation"]').textContent.includes('P10')`,
      ),
    );
    await click('Markets & news');
    await wait(`document.body.textContent.includes('briefing could not be read')`);
    await click('Saved comparisons (1)');
    await wait(`document.querySelector('.ac-notebook .ac-comparison')`);
    await aria('Remove Higher expense growth comparison');
    await wait(
      `document.querySelector('.ac-notebook').textContent.includes('Run a scenario comparison')`,
    );
    await click('Scenario comparison');
    for (const width of [320, 390, 768, 1024]) {
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      assert(
        await evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'),
        `Coach overflowed ${width}px`,
      );
      if (width === 390) {
        await invoke(() => window.scrollTo(0, 0));
        await shot('coach-design-mobile');
      }
    }
    await call('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    assert.equal(
      await evaluate(
        `getComputedStyle(document.querySelector('.ac-blueprint-current')).animationName`,
      ),
      'none',
    );
    await invoke(() => localStorage.setItem('user-theme', 'light'));
    await call('Page.reload');
    await wait(`document.querySelector('.ac-blueprint')`);
    await shot('coach-design-light');
    await click('Open Node Graph');
    await wait(`document.querySelector('.financial-canvas')`);
    assert.equal(errors.length, 0, errors.join('\n'));
    await call('Browser.close').catch(() => {});
    console.log(
      'Passed coach real Python comparison graphics, percentile/year controls, export, saved snapshots, source isolation, cancellation, Markov reruns, guide fallback, responsive themes and navigation.',
    );
    return;
  }
  if (process.argv.includes('--cashflow')) {
    const fixture = {
      nodes: [
        {
          id: 'cf-pay',
          name: 'Pay',
          nodeType: 'INCOME',
          amountOrBalance: 1000,
          interestRateApr: 0,
        },
        {
          id: 'cf-cash',
          name: 'Cash',
          nodeType: 'CHECKING',
          amountOrBalance: 1500,
          interestRateApr: 0,
        },
        {
          id: 'cf-rent',
          name: 'Rent',
          nodeType: 'EXPENSE',
          amountOrBalance: 200,
          interestRateApr: 0,
        },
        {
          id: 'cf-loan',
          name: 'Loan',
          nodeType: 'DEBT',
          amountOrBalance: 5000,
          minPayment: 100,
          interestRateApr: 0,
        },
        {
          id: 'cf-save',
          name: 'Reserve',
          nodeType: 'SAVINGS',
          amountOrBalance: 2000,
          interestRateApr: 0,
        },
        {
          id: 'cf-fund',
          name: 'Fund',
          nodeType: 'INVESTMENT',
          amountOrBalance: 800,
          interestRateApr: 0,
        },
      ],
      edges: [
        {
          id: 's',
          sourceNodeId: 'cf-cash',
          targetNodeId: 'cf-save',
          monthlyFixedFlow: 100,
          percentageFlow: null,
        },
        {
          id: 'i',
          sourceNodeId: 'cf-cash',
          targetNodeId: 'cf-fund',
          monthlyFixedFlow: 50,
          percentageFlow: null,
        },
      ],
      assumptions: { incomeBasis: 'gross', taxRate: 20, incomeGrowth: 0, expenseGrowth: 0 },
    };
    await invoke(
      (fixture) => localStorage.setItem('finapp-scenario-v2:demo:2', JSON.stringify(fixture)),
      fixture,
    );
    const readGraph = () =>
      evaluate(`JSON.parse(localStorage.getItem('finapp-scenario-v2:demo:2'))`);
    await call('Page.navigate', { url: base + '/dashboard/?demo=true&profile=2&view=cashflow' });
    await wait(`document.querySelector('.cf-river')`);
    const kpi = (label) =>
      invoke(
        (label) =>
          [...document.querySelectorAll('.cf-kpi')]
            .find((c) => c.textContent.includes(label))
            ?.querySelector('strong').textContent,
        label,
      );
    assert.equal(await kpi('Take-home pay'), '$800.00');
    assert.equal(await kpi('Still unassigned'), '$350.00');
    assert.equal(await evaluate(`document.querySelectorAll('.cf-river-current').length`), 7);
    const offset = () =>
      evaluate(`getComputedStyle(document.querySelector('.cf-river-current')).strokeDashoffset`);
    const before = await offset();
    await sleep(200);
    assert.notEqual(await offset(), before, 'Money routes did not animate on load');
    await click('Pause motion');
    await wait(
      `getComputedStyle(document.querySelector('.cf-river-current')).animationPlayState==='paused'`,
    );
    // Allowed the compositor to commit the paused frame before comparing its frozen offset.
    await sleep(50);
    const paused = await offset();
    await sleep(160);
    assert.equal(await offset(), paused, 'Motion did not pause');
    await click('Resume motion');
    await wait(
      `getComputedStyle(document.querySelector('.cf-river-current')).animationPlayState==='running'`,
    );
    const resumed = await offset();
    await sleep(160);
    assert.notEqual(await offset(), resumed, 'Motion did not resume');
    await click('Annualized');
    assert.equal(await kpi('Take-home pay'), '$9,600.00');
    assert.equal(await kpi('Still unassigned'), '$4,200.00');
    await invoke(() =>
      document.querySelector('[aria-label="Cash flow display period"] button').click(),
    );
    await invoke(() =>
      [...document.querySelectorAll('.cf-flow-legend button')]
        .find((b) => b.textContent.includes('Cash savings'))
        .click(),
    );
    assert(
      await evaluate(`document.querySelector('.cf-explainer').textContent.includes('transfers')`),
    );
    await click('Show all routes');
    await shot('cashflow-desktop');
    await invoke(() =>
      document.querySelector('.cf-chart-grid-layout').scrollIntoView({ block: 'start' }),
    );
    await shot('cashflow-charts');
    await aria('Include Pay');
    assert.equal(await kpi('Funding gap'), '$300.00');
    assert.equal((await readGraph()).nodes.find((n) => n.id === 'cf-pay').disabled, true);
    assert.equal(
      await evaluate(`document.querySelectorAll('[role="dialog"]').length`),
      0,
      'Deficit interrupted the graphics with a modal',
    );
    await aria('Include Pay');
    assert.equal(await kpi('Still unassigned'), '$350.00');
    // Verified assumption edits against the same persisted graph rather than a chart-only copy.
    await invoke(() => {
      const details = document.querySelector('.cf-detail-grid details');
      details.open = true;
      const select = details.querySelector('select');
      select.value = 'net';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(await kpi('Take-home pay'), '$1,000.00');
    assert.equal(await kpi('Still unassigned'), '$550.00');
    assert.equal((await readGraph()).assumptions.incomeBasis, 'net');
    await invoke(() => {
      const select = document.querySelector('.cf-detail-grid details select');
      select.value = 'gross';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(await kpi('Take-home pay'), '$800.00');
    await invoke(() => {
      const s = document.querySelector('[aria-label="Filter cash flows"]');
      s.value = 'transfers';
      s.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(await evaluate(`document.querySelectorAll('.cf-table tbody tr').length`), 2);
    await click('Export plan CSV');
    for (let i = 0; i < 100 && !fs.readdirSync(exportFolder).some((f) => f.endsWith('.csv')); i++)
      await sleep(50);
    const exported = fs.readdirSync(exportFolder).find((f) => f.endsWith('.csv'));
    assert(exported);
    const csv = fs.readFileSync(path.join(exportFolder, exported), 'utf8');
    assert(csv.includes('not a forecast'));
    assert(csv.includes('"Take-home pay","800","9600"'));
    await invoke(() => document.querySelector('.cf-river').scrollIntoView({ block: 'center' }));
    await shot('cashflow-money-map');
    await call('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    assert.equal(
      await evaluate(`getComputedStyle(document.querySelector('.cf-river-current')).animationName`),
      'none',
    );
    await call('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    assert(
      await evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'),
      'Cash flow overflowed on mobile',
    );
    await invoke(() => window.scrollTo(0, 0));
    await shot('cashflow-mobile');
    await invoke(() =>
      document.querySelector('.cf-chart-grid-layout').scrollIntoView({ block: 'start' }),
    );
    await shot('cashflow-mobile-charts');
    await invoke(() => localStorage.setItem('user-theme', 'light'));
    await call('Page.reload');
    await wait(`document.querySelector('.cf-river')`);
    await shot('cashflow-light-mobile');
    assert.equal(await kpi('Take-home pay'), '$800.00');
    await call('Page.navigate', { url: base + '/dashboard/?demo=true&profile=2&view=graph' });
    await wait(`document.querySelectorAll('.canvas-node').length===6`);
    assert(!(await readGraph()).nodes.find((n) => n.id === 'cf-pay').disabled);
    assert.equal(errors.length, 0, errors.join('\n'));
    await call('Browser.close').catch(() => {});
    console.log(
      'Passed cash-flow chart reconciliation, immediate motion/pause, annualization, deficit toggles, transfer filters, CSV export, reduced motion, responsive themes and graph integration.',
    );
    return;
  }
  if (process.argv.includes('--budgeting-design')) {
    // Seeded only a disposable demo ledger, with dates derived from the browser's local calendar.
    await invoke(() => {
      const date = new Date(),
        year = date.getFullYear(),
        month = date.getMonth();
      const day = (m, d) => {
        const t = new Date(year, m, d);
        return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      };
      const record = (id, kind, amount, date, categoryName) => ({
        id,
        kind,
        amount,
        transactionDate: date,
        categoryName,
        description: `Design entry ${id}`,
        accountName: 'Checking',
      });
      localStorage.setItem(
        'finapp-budget-v1:demo:2',
        JSON.stringify({
          transactions: [
            record(1, 'income', 3200, day(month, 1), 'Pay'),
            record(2, 'expense', 1200, day(month, 2), 'Rent'),
            record(3, 'expense', 150.25, day(month, 3), 'Food'),
            record(4, 'expense', 49.75, day(month, 5), 'Transport'),
            record(5, 'income', 2000, day(month - 1, 15), 'Pay'),
            record(6, 'expense', 500, day(month - 1, 16), 'Rent'),
          ],
          recurring: [],
        }),
      );
      localStorage.setItem(
        'finapp-scenario-v2:demo:2',
        JSON.stringify({
          nodes: [
            {
              id: 'cash',
              name: 'Checking',
              nodeType: 'CHECKING',
              amountOrBalance: 5000,
              interestRateApr: 0,
            },
            {
              id: 'pay',
              name: 'Salary',
              nodeType: 'INCOME',
              amountOrBalance: 3200,
              interestRateApr: 0,
            },
            {
              id: 'rent',
              name: 'Rent',
              nodeType: 'EXPENSE',
              amountOrBalance: 1200,
              interestRateApr: 0,
            },
          ],
          edges: [],
          assumptions: { incomeBasis: 'net', taxRate: 0, incomeGrowth: 0, expenseGrowth: 0 },
        }),
      );
    });
    await call('Page.navigate', { url: base + '/dashboard/?demo=true&profile=2&view=budgeting' });
    await wait(`document.querySelector('.bd-kpi strong')?.textContent==='$5,200.00'`);
    const kpi = (label) =>
      invoke(
        (label) =>
          [...document.querySelectorAll('.bd-kpi')]
            .find((c) => c.textContent.includes(label))
            .querySelector('strong').textContent,
        label,
      );
    assert.equal(await kpi('Recorded expenses'), '$1,900.00');
    assert.equal(await kpi('Net recorded movement'), '$3,300.00');
    const worth = await kpi('Overall net worth');
    const movement = () =>
      evaluate(`getComputedStyle(document.querySelector('.bd-chart-current')).strokeDashoffset`);
    const before = await movement();
    await sleep(160);
    assert.notEqual(await movement(), before);
    await click('Pause motion');
    await wait(
      `getComputedStyle(document.querySelector('.bd-chart-current')).animationPlayState==='paused'`,
    );
    await sleep(50);
    const frozen = await movement();
    await sleep(160);
    assert.equal(await movement(), frozen);
    await click('Resume motion');
    await wait(
      `getComputedStyle(document.querySelector('.bd-chart-current')).animationPlayState==='running'`,
    );
    await shot('budgeting-design-desktop');
    await invoke(() => document.querySelector('.bd-chart-grid').scrollIntoView({ block: 'start' }));
    await shot('budgeting-design-charts');
    const period = (label) =>
      invoke(
        (label) =>
          [...document.querySelectorAll('[aria-label="Budget reporting period"] button')]
            .find((b) => b.textContent === label)
            .click(),
        label,
      );
    await period('This month');
    assert.equal(await kpi('Recorded income'), '$3,200.00');
    assert.equal(await kpi('Recorded expenses'), '$1,400.00');
    assert.equal(
      await evaluate(
        `document.querySelectorAll('[aria-labelledby="transactions-section-heading"] tbody tr').length`,
      ),
      4,
    );
    assert.equal(
      await kpi('Overall net worth'),
      worth,
      'Activity filters changed point-in-time wealth',
    );
    assert(
      await evaluate(
        `document.querySelector('.bd-plan').textContent.includes('Recorded activity versus')`,
      ),
    );
    await period('Last month');
    assert.equal(await kpi('Net recorded movement'), '$1,500.00');
    await period('All dates');
    const setValue = async (selector, value) =>
      invoke(
        (selector, value) => {
          const e = document.querySelector(selector);
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, value);
          e.dispatchEvent(new Event('input', { bubbles: true }));
        },
        selector,
        value,
      );
    await setValue('[role="search"] input[type="search"]', 'Food');
    assert.equal(await kpi('Recorded expenses'), '$150.25');
    assert.equal(await kpi('Recorded income'), '$0.00');
    assert.equal(
      await evaluate(
        `document.querySelectorAll('[aria-labelledby="transactions-section-heading"] tbody tr').length`,
      ),
      1,
    );
    await click('Clear filters');
    await setValue('[aria-label="Explore recorded dates"]', '0');
    assert(
      await evaluate(
        `document.querySelector('.bd-chart-detail').textContent.includes('$2,000.00')`,
      ),
    );
    await click('Export activity CSV');
    for (
      let i = 0;
      i < 100 && !fs.readdirSync(exportFolder).some((f) => f === 'finapp-budget-activity.csv');
      i++
    )
      await sleep(50);
    const csv = fs.readFileSync(path.join(exportFolder, 'finapp-budget-activity.csv'), 'utf8');
    assert(csv.includes('"Recorded income (USD)","5200"'));
    assert(csv.includes('"Recorded expenses (USD)","1900"'));
    assert(csv.includes('not an account balance'));
    assert(csv.includes('Design entry 6'));
    await click('Record a transaction');
    await wait(
      `document.querySelector('.bd-ledger form') && document.activeElement===document.querySelector('.bd-ledger')`,
    );
    assert(
      await evaluate(
        `document.querySelector('.bd-ledger').getBoundingClientRect().top<window.innerHeight`,
      ),
      'Hero shortcut did not reveal the entry form',
    );
    await shot('budgeting-design-records');
    await click('Cancel');
    await click('Manage recurring transactions →');
    await wait(`document.querySelector('#recurring-section-heading')`);
    assert(
      await evaluate(
        `document.querySelector('.bd-ledger').getBoundingClientRect().top<window.innerHeight`,
      ),
    );
    await invoke(() =>
      [...document.querySelectorAll('.bd-wealth-strip button')]
        .find((b) => b.textContent.includes('Manage assets'))
        .click(),
    );
    await wait(`document.querySelector('#personal-assets-heading')`);
    await call('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    assert.equal(
      await evaluate(`getComputedStyle(document.querySelector('.bd-chart-current')).animationName`),
      'none',
    );
    for (const width of [320, 390, 768, 1024]) {
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      assert(
        await evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'),
        `Budgeting overflowed ${width}px`,
      );
      if (width === 390) {
        await invoke(() => window.scrollTo(0, 0));
        await shot('budgeting-design-mobile');
        await invoke(() =>
          document.querySelector('.bd-chart-grid').scrollIntoView({ block: 'start' }),
        );
        await shot('budgeting-design-mobile-charts');
      }
    }
    await invoke(() => localStorage.setItem('user-theme', 'light'));
    await call('Page.reload');
    await wait(`document.querySelector('.bd-kpi strong')?.textContent==='$5,200.00'`);
    await shot('budgeting-design-light');
    await invoke(() =>
      localStorage.setItem(
        'finapp-budget-v1:demo:2',
        JSON.stringify({ transactions: [], recurring: [] }),
      ),
    );
    await call('Page.reload');
    await wait(`document.querySelector('.bd-chart-empty')`);
    assert.equal(await kpi('Recorded income'), '$0.00');
    assert.equal(await kpi('Recorded expenses'), '$0.00');
    assert.equal(errors.length, 0, errors.join('\n'));
    await call('Browser.close').catch(() => {});
    console.log(
      'Passed budgeting visual charts, exact filtered totals, month presets, date exploration, immediate motion/pause, CSV export, shortcut destinations, empty states, reduced motion and responsive themes.',
    );
    return;
  }
  if (process.argv.includes('--budgeting')) {
    await invoke(() =>
      localStorage.setItem(
        'finapp-scenario-v2:demo:2',
        JSON.stringify({
          nodes: [
            {
              id: 'budget-cash',
              name: 'Checking',
              nodeType: 'CHECKING',
              amountOrBalance: 1000,
              interestRateApr: 0,
            },
            {
              id: 'budget-pay',
              name: 'Weekly pay',
              nodeType: 'INCOME',
              amountOrBalance: 1000,
              frequency: 'weekly',
              interestRateApr: 0,
            },
            {
              id: 'budget-rent',
              name: 'Rent',
              nodeType: 'EXPENSE',
              amountOrBalance: 100,
              interestRateApr: 0,
            },
          ],
          edges: [],
          assumptions: { incomeBasis: 'net', taxRate: 0, incomeGrowth: 0, expenseGrowth: 0 },
        }),
      ),
    );
    await call('Page.navigate', { url: base + '/dashboard/?demo=true&profile=2&view=budgeting' });
    await wait(
      `document.querySelector('.budget-workspace') && !document.body.textContent.includes('Refreshing in the background')`,
    );
    const field = async (label, value) =>
      invoke(
        (label, value) => {
          const scope = document.querySelector('.budget-workspace');
          const l = [...scope.querySelectorAll('label')].find((l) =>
            l.textContent.trim().startsWith(label),
          );
          if (!l) throw Error('Budget field missing: ' + label);
          const e = l.querySelector('input,select,textarea') || document.getElementById(l.htmlFor);
          const proto =
            e.tagName === 'SELECT'
              ? HTMLSelectElement.prototype
              : e.tagName === 'TEXTAREA'
                ? HTMLTextAreaElement.prototype
                : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, String(value));
          e.dispatchEvent(
            new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
          );
        },
        label,
        value,
      );
    const snapshot = () => evaluate("localStorage.getItem('finapp-scenario-v2:demo:2')");
    const graph = async () => JSON.parse(await snapshot());
    await click('Add Transaction');
    await field('Description', 'Budget QA groceries');
    await field('Amount', 25);
    await invoke(() => {
      const f = [...document.querySelectorAll('.budget-workspace form')].find((f) =>
        f.textContent.includes('Record Transaction'),
      );
      f.requestSubmit();
      f.requestSubmit();
    });
    await wait(
      `!document.body.textContent.includes('Saving your changes') && ![...document.querySelectorAll('button')].some(b=>b.textContent==='Record Transaction')`,
    );
    assert.equal(
      (await graph()).nodes.find((n) => n.id === 'budget-cash').amountOrBalance,
      975,
      'Double submit changed cash twice',
    );
    assert.equal(
      await evaluate(
        `[...document.querySelectorAll('tbody tr')].filter(r=>r.textContent.includes('Budget QA groceries')).length`,
      ),
      1,
    );
    await invoke(() => {
      const row = [...document.querySelectorAll('tbody tr')].find((r) =>
        r.textContent.includes('Budget QA groceries'),
      );
      [...row.querySelectorAll('button')].find((b) => b.textContent.includes('Edit')).click();
    });
    await field('Amount', 40);
    await click('Save Changes');
    await wait(
      `!document.body.textContent.includes('Saving your changes') && ![...document.querySelectorAll('button')].some(b=>b.textContent==='Save Changes')`,
    );
    assert.equal(
      (await graph()).nodes.find((n) => n.id === 'budget-cash').amountOrBalance,
      960,
      'Edit did not reverse the original transaction',
    );
    await shot('budgeting-ledger');
    await click('Recurring Transactions (');
    await wait(`document.body.textContent.includes('Generate Due')`);
    await click('Generate Due');
    await wait(
      `document.body.textContent.includes('due occurrence(s)') && !document.body.textContent.includes('Saving your changes')`,
    );
    const generated = await snapshot();
    await click('Generate Due');
    await wait(
      `document.body.textContent.includes('Generated 0 due occurrence(s)') && !document.body.textContent.includes('Saving your changes')`,
    );
    assert.equal(await snapshot(), generated, 'Demo generation repeated balance changes');
    await click('Assets (');
    const fontStyles = await invoke(() =>
      ['Transactions (', 'Recurring Transactions (', 'Trade ledger (', 'Assets ('].map((label) => {
        const b = [...document.querySelectorAll('.budget-workspace button')].find((b) =>
          b.textContent.trim().startsWith(label),
        );
        const style = getComputedStyle(b);
        return [
          style.fontFamily,
          style.fontSize,
          style.fontWeight,
          style.lineHeight,
          style.paddingTop,
          style.paddingBottom,
        ];
      }),
    );
    for (const style of fontStyles)
      assert.deepEqual(style, fontStyles[0], 'Budget tabs used different typography');

    await click('AI asset review');
    assert(await evaluate(`document.body.textContent.includes('AI PLANNING TOOLS')`));
    await field('Describe your asset', 'Toyota Corolla 2020 LE');
    await field('Condition and identifying details', 'good condition, 65000 miles, New Jersey');
    await field('Your reviewed reference value', 15000);
    await click('Review asset with AI');
    await wait(`document.querySelector('#reviewed-asset-value')`);
    await click('Add asset balance');
    await wait(`!document.querySelector('#reviewed-asset-value')`);
    assert.equal((await graph()).nodes.filter((n) => n.nodeType === 'ASSET').length, 1);
    const ownedAsset = (await graph()).nodes.find((n) => n.nodeType === 'ASSET');
    const beforeRemoval = await snapshot();
    acceptDialog = false;
    await aria('Remove ' + ownedAsset.name);
    assert.equal(await snapshot(), beforeRemoval, 'Cancelled removal changed the asset');
    acceptDialog = true;
    await aria('Remove ' + ownedAsset.name);
    assert.equal((await graph()).nodes.find((n) => n.id === ownedAsset.id).archived, true);
    assert(
      await evaluate(
        `document.querySelector('.budget-workspace').textContent.includes('Assets (0)')`,
      ),
      'Removed assets stayed in the active count',
    );
    await call('Page.reload');
    await wait(
      `document.querySelector('.budget-workspace') && !document.body.textContent.includes('Refreshing in the background')`,
    );
    await click('Assets (');
    assert.equal(
      (await graph()).nodes.find((n) => n.id === ownedAsset.id).archived,
      true,
      'Removed asset did not persist across reload',
    );
    await invoke(() => document.querySelector('[aria-label="Removed assets"] summary').click());
    await aria('Restore ' + ownedAsset.name);
    assert(!(await graph()).nodes.find((n) => n.id === ownedAsset.id).archived);
    assert(
      await evaluate(
        `document.querySelector('.budget-workspace').textContent.includes('Assets (1)')`,
      ),
      'Restored asset missing from the active count',
    );
    // Reopened and cancelled the estimate without leaving a stuck loading state.
    await click('AI asset review');
    await field('Describe your asset', 'slow test car');
    await field('Your reviewed reference value', 9000);
    await click('Review asset with AI');
    await aria('Close asset estimator');
    await click('AI asset review');
    assert.equal(
      await evaluate(`document.querySelector('#ai-asset-description-prompt').disabled`),
      false,
    );
    await aria('Close asset estimator');
    await click('Trade ledger (');
    await click('Add Stock Ticker');
    await field('Ticker Symbol', 'TST');
    await field('Price at Purchase', 100);
    await field('Shares Owned', 0);
    await invoke(() =>
      [...document.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Add Stock')
        .click(),
    );
    await wait(
      `!document.body.textContent.includes('Saving your changes') && !document.body.textContent.includes('Add Stock To Portfolio')`,
    );
    const cashBeforeTrade = (await graph()).nodes.find(
      (n) => n.id === 'budget-cash',
    ).amountOrBalance;
    const trade = async (action) =>
      invoke((action) => {
        const row = [...document.querySelectorAll('tbody tr')].find((r) =>
          r.textContent.includes('TST'),
        );
        [...row.querySelectorAll('button')].find((b) => b.textContent.includes(action)).click();
      }, action);
    await trade('Buy');
    await field('Quantity of Shares', 2);
    await field('Price per Share', 100);
    await click('Execute BUY');
    await wait(
      `!document.body.textContent.includes('Saving your changes') && !document.body.textContent.includes('Buy Shares')`,
    );
    assert.equal(
      (await graph()).nodes.find((n) => n.id === 'budget-cash').amountOrBalance,
      cashBeforeTrade - 200,
      'Buy created holdings without funding them',
    );
    await trade('Sell');
    await field('Quantity of Shares', 3);
    await field('Price per Share', 110);
    await click('Execute SELL');
    await wait(`document.body.textContent.includes('cannot sell more shares')`);
    assert.equal(
      (await graph()).nodes.find((n) => n.id === 'budget-cash').amountOrBalance,
      cashBeforeTrade - 200,
    );
    await field('Quantity of Shares', 2);
    await click('Execute SELL');
    await wait(
      `!document.body.textContent.includes('Saving your changes') && !document.body.textContent.includes('Sell Shares')`,
    );
    assert.equal(
      (await graph()).nodes.find((n) => n.id === 'budget-cash').amountOrBalance,
      cashBeforeTrade + 20,
      'Sell proceeds did not return to cash',
    );
    await call('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    assert(
      await evaluate('document.documentElement.scrollWidth<=window.innerWidth+1'),
      'Budgeting overflowed the narrow viewport',
    );
    await shot('budgeting-assets');
    assert.equal(errors.length, 0, errors.join('\n'));
    await call('Browser.close').catch(() => {});
    console.log(
      'Passed budgeting double-submit protection, transaction edit reconciliation, idempotent demo generation, reviewed AI assets, cancellation and reopen.',
    );
    return;
  }
  if (process.argv.includes('--simulation-races')) {
    await click('Select plan groups');
    await click('Simulate selection');
    const exportReady = `(()=>{const b=[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent.includes('Export results CSV'));return b && !b.disabled;})()`;
    await wait(exportReady);
    const changeTarget = async (value) =>
      invoke((value) => {
        const l = [...document.querySelectorAll('[role=dialog] label')].find((l) =>
          l.textContent.includes('Net-worth target'),
        );
        const e = l.querySelector('input');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, value);
        e.dispatchEvent(new Event('input', { bubbles: true }));
      }, value);
    simulationResponseDelay = 1200;
    await changeTarget(123456);
    assert(!(await evaluate(exportReady)), 'Old result remained exportable during debounce');
    assert(
      await evaluate(
        `document.querySelector('[aria-label="Save simulation run"] button').disabled`,
      ),
      'Old result remained saveable',
    );
    for (let i = 0; i < 80 && simulationInputs.at(-1).target !== 123456; i++) await sleep(50);
    assert.equal(simulationInputs.at(-1).target, 123456);
    simulationResponseDelay = 0;
    await changeTarget(654321);
    await wait(exportReady);
    await sleep(1400);
    await click('Save simulation');
    await wait(
      `document.querySelector('[aria-label="Save simulation run"]').textContent.includes('Saved. Find')`,
    );
    const saved = await evaluate(
      `JSON.parse(localStorage.getItem('finapp-simulation-history-v1:demo:2'))[0]`,
    );
    assert.equal(saved.inputs.target, 654321, 'An older response overwrote the current result');
    await evaluate(`document.querySelector('[aria-label="Close simulation"]').click()`);
    assert.equal(errors.length, 0, errors.join('\n'));
    await call('Browser.close').catch(() => {});
    console.log(
      'Passed debounced save/export blocking and out-of-order response cancellation with the actual model.',
    );
    return;
  }
  if (process.argv.includes('--debt-strategies')) {
    const nodes = [
      { id: 'pay', name: 'Income', nodeType: 'INCOME', amountOrBalance: 800, interestRateApr: 0 },
      {
        id: 'small',
        name: 'Small loan',
        nodeType: 'DEBT',
        amountOrBalance: 500,
        interestRateApr: 6,
        minPayment: 20,
      },
      {
        id: 'costly',
        name: 'High interest loan',
        nodeType: 'DEBT',
        amountOrBalance: 5000,
        interestRateApr: 30,
        minPayment: 100,
      },
    ];
    const fixture = {
      nodes,
      edges: [],
      assumptions: { incomeBasis: 'net', taxRate: 0, incomeGrowth: 0, expenseGrowth: 0 },
    };
    await invoke(
      (fixture) => localStorage.setItem('finapp-scenario-v2:demo:2', JSON.stringify(fixture)),
      fixture,
    );
    await call('Page.reload');
    await wait('document.querySelectorAll(".canvas-node").length===3');
    await click('Select plan groups');
    await evaluate(
      `(()=>{const s=document.querySelector('[aria-label="Simulation model"]');s.value='debt';s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await click('Simulate selection');
    await wait(`document.querySelector('[aria-label="Compare debt strategies"]')`);
    await evaluate(
      `(()=>{const e=document.querySelector('#allocation');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'50');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await sleep(800);
    for (let i = 0; i < 100 && simulationResults.length < simulationInputs.length; i++)
      await sleep(100);
    const result = simulationResults.at(-1).result;
    assert.equal(simulationInputs.at(-1).investment_rate, 50);
    assert.notEqual(
      result.debt_summary.avalanche.total_interest,
      result.debt_summary.snowball.total_interest,
    );
    const paths = () =>
      evaluate(
        `[...document.querySelectorAll('.recharts-area-curve')].map(p=>p.getAttribute('d'))`,
      );
    const axis = () =>
      evaluate(
        `[...document.querySelectorAll('.recharts-xAxis .recharts-cartesian-axis-tick-value')].map(n=>n.textContent)`,
      );
    const before = await paths(),
      ticks = await axis(),
      calls = simulationInputs.length;
    await evaluate(
      `[...document.querySelectorAll('[role="dialog"] aside button')].find(b=>b.textContent.includes('Snowball')).click()`,
    );
    await wait(
      `document.querySelector('[aria-label="View Snowball repayment"]').getAttribute('aria-pressed')==='true'`,
    );
    await sleep(150);
    assert.notDeepEqual(await paths(), before, 'Strategy did not update chart');
    assert.deepEqual(await axis(), ticks, 'Switching strategies changed the month scale');
    assert.equal(
      simulationInputs.length,
      calls,
      'Strategy switch needlessly recalculated both server schedules',
    );
    assert(
      await evaluate(
        `document.querySelector('[aria-label="Compare debt strategies"]').textContent.includes('Showing Snowball balances')`,
      ),
    );
    await evaluate(`document.querySelector('[aria-label="View Avalanche repayment"]').click()`);
    await sleep(150);
    assert.deepEqual(await paths(), before);
    assert(
      await evaluate(
        `[...document.querySelectorAll('[role="dialog"] aside button')].find(b=>b.textContent.includes('Avalanche')).getAttribute('aria-pressed')==='true'`,
      ),
    );
    await shot('debt-strategy-comparison');
    // Checked that wrapped budget labels shared a control baseline in the narrow assumptions panel.
    await evaluate(
      `[...document.querySelectorAll('[role="dialog"] aside summary')].find(e=>e.textContent.includes('Income & monthly budget')).click()`,
    );
    const aligned = () =>
      evaluate(
        `(()=>{const root=document.querySelector('[role="dialog"] aside');const controls=['Income entered as','Estimated effective tax'].map(t=>[...root.querySelectorAll('label')].find(l=>l.textContent.trim().startsWith(t)).querySelector('input,select').getBoundingClientRect());return Math.abs(controls[0].top-controls[1].top)<1&&Math.abs(controls[0].height-controls[1].height)<1;})()`,
      );
    assert(await aligned(), 'Budget controls did not align when labels wrapped');
    await shot('budget-controls-aligned');

    // Exercised editable minimums, live allocation totals and the original saved-result history flow.
    const setRange = async (value) =>
      invoke((value) => {
        const e = document.querySelector('#allocation');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(
          e,
          String(value),
        );
        e.dispatchEvent(new Event('input', { bubbles: true }));
      }, value);
    const payment = () =>
      evaluate(
        `(()=>{const label=[...document.querySelectorAll('[role="dialog"] small')].find(e=>e.textContent==='Total loan payment /mo');return label?.parentElement.querySelector('b').textContent;})()`,
      );
    await setRange(0);
    await sleep(600);
    assert.equal(await payment(), '$120.00');
    await setRange(50);
    await sleep(600);
    assert.equal(await payment(), '$460.00');
    await evaluate(
      `[...document.querySelectorAll('[role="dialog"] aside summary')].find(e=>e.textContent==='Edit minimum payments').click()`,
    );
    await evaluate(
      `(()=>{const e=[...document.querySelectorAll('[role="dialog"] aside label')].find(l=>l.textContent.startsWith('Small loan —')).querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'40');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await sleep(800);
    assert.equal(await payment(), '$470.00');
    assert.equal(
      await evaluate(
        `JSON.parse(localStorage.getItem('finapp-scenario-v2:demo:2')).nodes.find(n=>n.id==='small').minPayment`,
      ),
      40,
    );
    await evaluate(`document.querySelector('[aria-label="View Snowball repayment"]').click()`);
    await evaluate(
      `(()=>{const e=document.querySelector('[aria-label="Run name"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Debt history check');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await click('Save simulation');
    await wait(
      `document.querySelector('[aria-label="Save simulation run"]').textContent.includes('Saved. Find')`,
    );
    const saved = await evaluate(
      `JSON.parse(localStorage.getItem('finapp-simulation-history-v1:demo:2'))[0]`,
    );
    assert.equal(saved.inputs.debt_strategy, 'snowball');
    assert.equal(saved.inputs.investment_rate, 50);
    assert.equal(saved.inputs.nodes.find((n) => n.id === 'small').min_payment, 40);
    await shot('debt-minimum-editor-and-save');
    await click('View history');
    await wait(`document.body.textContent.includes('Debt history check')`);
    await click('Debt history check');
    await wait(`document.querySelector('[aria-label="Saved remaining debt by month"]')`);
    assert(
      await evaluate(
        `document.querySelector('[aria-label="View Snowball repayment"]').getAttribute('aria-pressed')==='true'`,
      ),
    );
    await shot('saved-debt-history');
    await call('Browser.close').catch(() => {});
    console.log(
      'Passed minimum editing, live slider payment totals, saved strategy and inputs, and reopening debt history.',
    );
    return;
    // Exercised another payment allocation without changing the selected model.
    await evaluate(
      `(()=>{const e=document.querySelector('#allocation');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'100');e.dispatchEvent(new Event('input',{bubbles:true}));})()`,
    );
    await sleep(800);
    await evaluate(`document.querySelector('[aria-label="Close simulation"]').click()`);
    fixture.nodes = nodes.map((n) =>
      n.id === 'small'
        ? { ...n, amountOrBalance: 100 }
        : n.id === 'costly'
          ? { ...n, amountOrBalance: 200 }
          : n,
    );
    await invoke(
      (fixture) => localStorage.setItem('finapp-scenario-v2:demo:2', JSON.stringify(fixture)),
      fixture,
    );
    await call('Page.reload');
    await wait('document.querySelectorAll(".canvas-node").length===3');
    await click('Select plan groups');
    await evaluate(
      `(()=>{const e=document.querySelector('[aria-label="Simulation model"]');e.value='debt';e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await click('Simulate selection');
    await wait(
      `document.querySelector('[aria-label="Compare debt strategies"]')?.textContent.includes('first month')`,
    );
    await evaluate(`document.querySelector('[aria-label="View Snowball repayment"]').click()`);
    assert(
      await evaluate(
        `document.querySelector('[aria-label="View Snowball repayment"]').getAttribute('aria-pressed')==='true'`,
      ),
    );
    await call('Browser.close').catch(() => {});
    console.log(
      'Passed distinct strategy chart updates, stable axes, synchronized selectors, no redundant requests and explained ties.',
    );

    return;
  }
  const drag = async (from, to) => {
    await call('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      button: 'left',
      buttons: 1,
      clickCount: 1,
      ...from,
    });
    await call('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      button: 'left',
      buttons: 1,
      ...to,
    });
    await call('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      button: 'left',
      buttons: 0,
      clickCount: 1,
      ...to,
    });
    await sleep(120);
  };
  const draft = () => evaluate('localStorage.getItem("finapp-scenario-v2:demo:2")');
  const beforeName = await draft();
  await click('New cash-flow group');
  await wait('document.activeElement?.getAttribute("aria-label")==="New cash-flow group name"');
  await call('Input.insertText', { text: 'Cancelled idea' });
  await click('Cancel');
  assert.equal(await draft(), beforeName);
  assert(!(await evaluate(`document.querySelector('[aria-label="New cash-flow group name"]')`)));
  await click('Duplicate group');
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  assert.equal(await draft(), beforeName);
  for (const tool of ['Select and move nodes', 'Pan canvas', 'Box select nodes', 'Connect nodes']) {
    await aria(tool);
    await evaluate('document.querySelector(".financial-canvas").scrollIntoView({block:"center"})');
    await sleep(80);
    const zoomBefore = await evaluate('document.querySelector(".financial-canvas").__zoom.k');
    const wheelAt = await evaluate(
      '(()=>{const b=document.querySelector(".financial-canvas").getBoundingClientRect();return {x:b.x+b.width*.65,y:b.y+b.height*.5};})()',
    );
    const savedWheel = await draft();
    await call('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      deltaX: 0,
      deltaY: -100,
      ...wheelAt,
    });
    await sleep(220);
    assert(
      (await evaluate('document.querySelector(".financial-canvas").__zoom.k')) > zoomBefore,
      'Wheel zoom failed in ' + tool,
    );
    assert.equal(await draft(), savedWheel);
    const before = await evaluate(
      'document.querySelector(".financial-canvas > g").getAttribute("transform")',
    );
    const saved = await draft();
    const box = await evaluate(
      '(()=>{const b=document.querySelector(".financial-canvas").getBoundingClientRect();return {x:b.x+b.width*.82,y:b.y+b.height*.35};})()',
    );
    await call('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      button: 'middle',
      buttons: 4,
      clickCount: 1,
      x: box.x,
      y: box.y,
    });
    await call('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      button: 'middle',
      buttons: 4,
      x: box.x + 60,
      y: box.y + 25,
    });
    await call('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      button: 'middle',
      buttons: 0,
      clickCount: 1,
      x: box.x + 60,
      y: box.y + 25,
    });
    await sleep(80);
    const after = await evaluate(
      'document.querySelector(".financial-canvas > g").getAttribute("transform")',
    );
    assert.notEqual(after, before, 'Middle pan failed in ' + tool);
    assert.equal(await draft(), saved, 'Panning modified nodes');
  }
  await click('Import spreadsheet CSV');
  await wait('document.querySelector("dialog[open]")');
  await call('Page.setInterceptFileChooserDialog', { enabled: true });
  await click('Choose CSV file');
  for (let i = 0; i < 30 && !chooserOpened; i++) await sleep(50);
  assert(chooserOpened, 'The visible CSV button did not open a file chooser');
  await call('Page.setInterceptFileChooserDialog', { enabled: false });
  await call('DOM.enable');
  const doc = await call('DOM.getDocument');
  const input = await call('DOM.querySelector', {
    nodeId: doc.root.nodeId,
    selector: 'input[aria-label="Choose CSV spreadsheet"]',
  });
  await call('DOM.setFileInputFiles', {
    nodeId: input.nodeId,
    files: [path.join(frontend, 'static/finapp-cash-flow-groups-sample.csv')],
  });
  await wait(`document.querySelector('[aria-label="Map name column"]')`);
  await click('Review interpretation');
  await wait('document.body.textContent.includes("Review 108 included accounts")');
  assert.equal(await evaluate('document.querySelectorAll("dialog table tbody tr").length'), 10);
  assert(await evaluate('document.querySelector("dialog").textContent.includes("Next rows")'));
  await evaluate(
    '(()=>{const el=[...document.querySelectorAll("dialog input[type=checkbox]")].at(-1);el.click();})()',
  );
  const csvCentersAudit = process.argv.includes('--csv-centers');
  if (csvCentersAudit) {
    assert.equal(
      await evaluate(`document.querySelector('[aria-label="Apply center choice to"]').value`),
      'all',
    );
    await evaluate(
      `(()=>{const s=document.querySelector('[aria-label="Preview cash-flow group"]');s.value='Debt strategy showdown';s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    await evaluate(
      `(()=>{const s=document.querySelector('[aria-label="Center node for Debt strategy showdown"]');s.value=[...s.options].find(o=>o.text.startsWith('Small low-rate loan')).value;s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
    );
    const review = await evaluate(
      `(()=>{const s=[...document.querySelectorAll('dialog summary')].find(s=>s.textContent.includes('Review centers for all'));s.click();return s.parentElement.textContent;})()`,
    );
    assert(review.includes('Review centers for all 12 groups'));
    assert(review.includes('Small low-rate loan · DEBT · Chosen'));
    assert(review.includes('Automatic fallback'));
  }
  // Kept a per-group override separate from the shared preference.
  await evaluate(
    `(()=>{const s=document.querySelector('[aria-label="Apply center choice to"]');s.value='group';s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await evaluate(
    `(()=>{const s=document.querySelector('[aria-label="Preview cash-flow group"]');s.value='Higher income';s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await evaluate(
    `(()=>{const s=document.querySelector('[aria-label="Center node for Higher income"]');s.value=[...s.options].find(o=>o.text.startsWith('Salary')).value;s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await evaluate('[...document.querySelectorAll("dialog input[type=checkbox]")].at(-1).click()');
  await click('Add reviewed groups');
  await wait('!document.querySelector("dialog[open]")');
  await wait('document.querySelectorAll(".canvas-node").length===112');
  const count = JSON.parse(await draft()).nodes.length;
  assert.equal(count, 112);
  assert.equal(
    await evaluate('document.querySelectorAll(".canvas-node.is-selected").length'),
    108,
    'Imported nodes not selected',
  );
  assert(
    await evaluate(
      'document.body.textContent.includes("Imported 108 nodes in 12 cash-flow groups")',
    ),
  );
  if (csvCentersAudit) {
    const verifyCenters = async () => {
      const graph = JSON.parse(await draft());
      const labels = [...new Set(graph.nodes.map((n) => n.groupLabel).filter(Boolean))];
      assert.equal(labels.length, 12);
      for (const label of labels) {
        const members = graph.nodes.filter((n) => n.groupLabel === label);
        // Only the center carried the group label, so recovered other members through connections.
        const ids = new Set(members.map((n) => n.id));
        let previous;
        do {
          previous = ids.size;
          for (const e of graph.edges)
            if (ids.has(e.sourceNodeId) || ids.has(e.targetNodeId)) {
              ids.add(e.sourceNodeId);
              ids.add(e.targetNodeId);
            }
        } while (ids.size !== previous);
        const family = graph.nodes.filter((n) => ids.has(n.id));
        const centers = family.filter((n) => n.layoutCenter);
        assert.equal(centers.length, 1, label);
        const expected =
          label === 'Higher income'
            ? 'INCOME'
            : family.some((n) => n.nodeType === 'DEBT')
              ? 'DEBT'
              : family.some((n) => n.nodeType === 'CHECKING')
                ? 'CHECKING'
                : 'INCOME';
        assert.equal(centers[0].nodeType, expected, label);
        if (label === 'Debt strategy showdown')
          assert.equal(centers[0].name, 'Small low-rate loan');
      }
      return graph.nodes
        .filter((n) => n.layoutCenter && n.groupLabel)
        .map((n) => [n.groupLabel, n.id, n.nodeType])
        .sort();
    };
    const imported = await verifyCenters();
    await evaluate(`document.querySelector('[aria-label="Auto arrange nodes"]').click()`);
    assert.deepEqual(await verifyCenters(), imported);
    await call('Page.reload');
    await wait('document.querySelectorAll(".canvas-node").length===112');
    assert.deepEqual(await verifyCenters(), imported);
    assert.equal(errors.length, 0, errors.join('\n'));
    await shot('csv-shared-centers');
    console.log(
      'Passed real CSV upload, shared debt centers across 12 groups, explicit per-group income override, missing-type fallbacks, Auto arrange and reload.',
    );
    await call('Browser.close').catch(() => {});
    return;
  }
  await evaluate(`document.querySelector('[aria-label="Box select nodes"]').click()`);
  await evaluate('document.querySelector(".financial-canvas").scrollIntoView({block:"center"})');
  await sleep(100);
  const viewport = await evaluate(
    '(()=>{const b=document.querySelector(".financial-canvas").getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};})()',
  );
  const autoStart = await evaluate(
      `(()=>{const svg=document.querySelector('.financial-canvas'),b=svg.getBoundingClientRect();for(let y=110;y<b.height/2;y+=24)for(let x=65;x<b.width/3;x+=24)if(document.elementFromPoint(b.x+x,b.y+y)===svg)return {x:b.x+x,y:b.y+y};throw Error('No empty lasso start point');})()`,
    ),
    autoEnd = { x: viewport.x + viewport.width - 100, y: viewport.y + viewport.height - 4 };
  const beforeAuto = await draft();
  await call('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    button: 'left',
    buttons: 1,
    clickCount: 1,
    ...autoStart,
  });
  await call('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    button: 'left',
    buttons: 1,
    ...autoEnd,
  });
  await sleep(100);
  const yBefore = await evaluate('document.querySelector(".financial-canvas").__zoom.y');
  const countBefore = await evaluate(
    'document.querySelectorAll(".canvas-node.is-selected").length',
  );
  await sleep(1200);
  const yAfter = await evaluate('document.querySelector(".financial-canvas").__zoom.y');
  const countAfter = await evaluate('document.querySelectorAll(".canvas-node.is-selected").length');
  assert(yAfter < yBefore - 100, 'Box selection did not keep panning at bottom edge');
  assert(countAfter > countBefore, 'Stationary edge panning did not extend selection to new nodes');
  await call('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    button: 'left',
    buttons: 0,
    clickCount: 1,
    ...autoEnd,
  });
  await sleep(100);
  const stopped = await evaluate(
    'document.querySelector(".financial-canvas > g").getAttribute("transform")',
  );
  await sleep(250);
  assert.equal(
    await evaluate('document.querySelector(".financial-canvas > g").getAttribute("transform")'),
    stopped,
    'Auto-pan continued after release',
  );
  assert.equal(await draft(), beforeAuto, 'Lasso panning changed saved positions');
  const committedIds = await evaluate(
    '[...document.querySelectorAll(".canvas-node.is-selected")].map(n=>n.__data__.id).sort()',
  );
  const cancelStart = await evaluate(
    `(()=>{const svg=document.querySelector('.financial-canvas'),b=svg.getBoundingClientRect();for(let y=110;y<b.height/2;y+=24)for(let x=65;x<b.width/3;x+=24)if(document.elementFromPoint(b.x+x,b.y+y)===svg)return {x:b.x+x,y:b.y+y};throw Error('No cancel start point');})()`,
  );
  await call('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    button: 'left',
    buttons: 1,
    clickCount: 1,
    ...cancelStart,
  });
  await call('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    button: 'left',
    buttons: 1,
    ...autoEnd,
  });
  await sleep(100);
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await call('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    button: 'left',
    buttons: 0,
    clickCount: 1,
    ...autoEnd,
  });
  await sleep(120);
  assert.deepEqual(
    await evaluate(
      '[...document.querySelectorAll(".canvas-node.is-selected")].map(n=>n.__data__.id).sort()',
    ),
    committedIds,
    'Escape changed the committed selection',
  );
  await evaluate(
    `document.querySelector('[aria-label="More canvas actions"]').click();document.querySelector('[aria-label="Select all nodes"]').click()`,
  );
  assert(
    await evaluate('document.querySelector(".financial-canvas").__zoom.k>=.6'),
    'Import automatically zoomed too far out',
  );
  await evaluate(`document.querySelector('[aria-label="Fit canvas to nodes"]').click()`);
  const bounds = await evaluate(
    `(()=>{const svg=document.querySelector('.financial-canvas').getBoundingClientRect();const nodes=[...document.querySelectorAll('.canvas-node.is-selected')].map(n=>n.getBoundingClientRect());return nodes.every(b=>b.left>=svg.left-1&&b.right<=svg.right+1&&b.top>=svg.top-1&&b.bottom<=svg.bottom+1);})()`,
  );
  assert(bounds, 'Imported nodes were not all framed on canvas');
  await evaluate(
    `(()=>{const s=document.querySelector('[aria-label="Choose cash-flow group"]');s.value=[...s.options].find(o=>o.text.includes('Baseline scenario')).value;s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  assert.equal(await evaluate('document.querySelectorAll(".canvas-node.is-selected").length'), 9);
  await evaluate(`document.querySelector('[aria-label="Fit canvas to nodes"]').click()`);
  await evaluate(`document.querySelector('[aria-label="Auto arrange nodes"]').click()`);
  await sleep(120);
  await evaluate('document.querySelector(".financial-canvas").scrollIntoView({block:"center"})');
  await sleep(80);
  await evaluate(`document.querySelector('[aria-label="Select and move nodes"]').click()`);
  const incomeIds = await evaluate(
    `[...document.querySelectorAll('.canvas-node.is-selected')].filter(n=>n.__data__.nodeType==='INCOME').map(n=>n.__data__.id)`,
  );
  const clickNode = async (id, modifiers = 0, count = 1) => {
    const pt = await invoke((id) => {
      const n = [...document.querySelectorAll('.canvas-node')].find((n) => n.__data__.id === id);
      const b = n.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }, id);
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...pt });
    await call('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      button: 'left',
      buttons: 1,
      clickCount: count,
      modifiers,
      ...pt,
    });
    await call('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      button: 'left',
      buttons: 0,
      clickCount: count,
      modifiers,
      ...pt,
    });
    await sleep(100);
  };
  const selectedCount = () =>
    evaluate('document.querySelectorAll(".canvas-node.is-selected").length');
  const beforeSelection = await draft();
  if (process.argv.includes('--mac'))
    assert(
      await evaluate(
        `document.querySelector('[aria-label="Select and move nodes"]').title.includes('⌘')`,
      ),
      'Mac modifier hint missing',
    );
  await clickNode(incomeIds[0]);
  assert.equal(await selectedCount(), 1, 'Arrow click did not select one node');
  assert(
    !(await evaluate('document.querySelector("[data-editor-panel]")')),
    'Arrow click opened an inspector',
  );
  await clickNode(incomeIds[1], 8);
  assert.equal(await selectedCount(), 2, 'Shift did not add a node');
  await clickNode(incomeIds[0], 8);
  assert.equal(await selectedCount(), 1, 'Shift did not remove a node');
  await clickNode(incomeIds[0], 2);
  assert.equal(await selectedCount(), 2, 'Control did not add a node');
  await clickNode(incomeIds[0], 4);
  assert.equal(await selectedCount(), 1, 'Command did not remove a node');
  await clickNode(incomeIds[0], 4);
  assert.equal(await selectedCount(), 2, 'Command did not add a node');
  assert.equal(await draft(), beforeSelection, 'Selection changed persisted node data');
  await clickNode(incomeIds[0]);
  await clickNode(incomeIds[0], 0, 2);
  await wait(`document.querySelector('[aria-label="Close node editor"]')`);
  await evaluate(`document.querySelector('[aria-label="Close node editor"]').click()`);
  await evaluate(
    `(()=>{const s=document.querySelector('[aria-label="Choose cash-flow group"]');s.value=[...s.options].find(o=>o.text.includes('Higher income')).value;s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await evaluate(
    `(()=>{const s=document.querySelector('[aria-label="Choose cash-flow group"]');s.value=[...s.options].find(o=>o.text.includes('Baseline scenario')).value;s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await evaluate(`document.querySelector('[aria-label="Box select nodes"]').click()`);
  const incomeBox = await evaluate(
    `(()=>{const nodes=[...document.querySelectorAll('.canvas-node.is-selected')].filter(n=>n.__data__.nodeType==='INCOME');const boxes=nodes.map(n=>n.getBoundingClientRect());return {left:Math.min(...boxes.map(b=>b.left)),top:Math.min(...boxes.map(b=>b.top)),right:Math.max(...boxes.map(b=>b.right)),bottom:Math.max(...boxes.map(b=>b.bottom))};})()`,
  );
  await drag(
    { x: incomeBox.left - 8, y: incomeBox.top - 8 },
    { x: incomeBox.right + 8, y: incomeBox.bottom + 8 },
  );
  assert.equal(
    await evaluate('document.querySelectorAll(".canvas-node.is-selected").length'),
    2,
    'Lasso did not select income cards',
  );
  await evaluate(`document.querySelector('[aria-label="Pan canvas"]').click()`);
  const moveBefore = JSON.parse(await draft());
  const selectedIds = await evaluate(
    '[...document.querySelectorAll(".canvas-node.is-selected")].map(n=>n.__data__.id)',
  );
  const grab = await evaluate(
    '(()=>{const b=document.querySelector(".canvas-node.is-selected").getBoundingClientRect();return {x:b.x+b.width*.5,y:b.y+b.height*.5};})()',
  );
  await drag(grab, { x: grab.x + 24, y: grab.y + 14 });
  const moveAfter = JSON.parse(await draft());
  const deltas = selectedIds.map((id) => {
    const a = moveBefore.nodes.find((n) => n.id === id).position,
      b = moveAfter.nodes.find((n) => n.id === id).position;
    return [b.x - a.x, b.y - a.y];
  });
  assert(
    deltas.every((d) => d[0] > 0 && d[1] > 0),
    'Hand did not move selected nodes',
  );
  assert(
    Math.abs(deltas[0][0] - deltas[1][0]) < 0.01 && Math.abs(deltas[0][1] - deltas[1][1]) < 0.01,
    'Hand changed selection geometry',
  );
  await evaluate(`document.querySelector('[aria-label="Undo last graph edit"]').click()`);
  assert.equal(await draft(), JSON.stringify(moveBefore));
  await evaluate(
    `document.querySelector('[aria-label="More canvas actions"]').click();document.querySelector('[aria-label="Select all nodes"]').click()`,
  );
  assert.equal(await evaluate('document.querySelectorAll(".canvas-node.is-selected").length'), 112);
  await evaluate(
    `(()=>{const s=document.querySelector('[aria-label="Choose cash-flow group"]');s.value=[...s.options].find(o=>o.text.includes('Higher income')).value;s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  assert.equal(
    await evaluate(`document.querySelector('[aria-label="Group purpose"]').value`),
    'what-if',
  );
  await evaluate(
    `(()=>{const s=document.querySelector('[aria-label="Choose cash-flow group"]');s.value=[...s.options].find(o=>o.text.includes('Baseline scenario')).value;s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  const currentIds = () =>
    evaluate(
      '[...document.querySelectorAll(".canvas-node.is-selected")].filter(n=>!n.__data__.disabled).map(n=>n.__data__.id).sort()',
    );
  const run = async (type, where, expected) => {
    const requests = simulationInputs.length;
    if (where === 'top') {
      await invoke((type) => {
        const s = document.querySelector('[aria-label="Simulation model"]');
        s.value = type;
        s.dispatchEvent(new Event('change', { bubbles: true }));
      }, type);
      await click('Simulate selection');
    } else if (where === 'canvas-direct') {
      await evaluate(`document.querySelector('[aria-label="Run selected simulation"]').click()`);
    } else {
      const label = { monte_carlo: 'Monte Carlo', markov: 'Markov regimes', debt: 'Debt payoff' }[
        type
      ];
      await invoke(
        (where, label) => {
          if (where === 'canvas')
            document.querySelector('[aria-label="Choose canvas simulation model"]').click();
          const root = document.querySelector(
            where === 'canvas'
              ? '[aria-label="Canvas simulation models"]'
              : '[aria-label="Simulate canvas selection"]',
          );
          [...root.querySelectorAll('button')].find((b) => b.textContent.includes(label)).click();
        },
        where,
        label,
      );
    }
    await wait(`document.querySelector('[aria-label="Close simulation"]')`);
    if (where.startsWith('canvas'))
      assert(
        await evaluate(`Boolean(document.querySelector('.canvas-host [role="dialog"]'))`),
        'Simulation dialog was outside fullscreen',
      );
    for (let i = 0; i < 120 && simulationInputs.length === requests; i++) await sleep(100);
    assert(simulationInputs.length > requests, 'Missing ' + type + ' request from ' + where);
    const payload = simulationInputs.at(-1);
    assert.equal(payload.sim_type, type);
    assert.deepEqual(
      payload.nodes.map((n) => n.id).sort(),
      expected,
      'Wrong selected nodes in ' + where + ' ' + type,
    );
    const graph = JSON.parse(await draft());
    const edges = graph.edges.filter(
      (e) => expected.includes(e.sourceNodeId) && expected.includes(e.targetNodeId),
    );
    assert.equal(payload.edges.length, edges.length, 'Unselected route leaked');
    assert.equal(payload.recurring_transactions.length, 0);
    assert(!payload.nodes.some((n) => n.id === 'portfolio-holdings'));
    for (let i = 0; i < 200 && simulationResults.length < simulationInputs.length; i++)
      await sleep(50);
    assert.equal(simulationResults.at(-1).result.status, 'success');
    if (!checkedCsvModels.has(type)) {
      await click('Export results CSV');
      let file;
      for (let i = 0; i < 100; i++) {
        file = fs
          .readdirSync(exportFolder)
          .find((name) => name.startsWith('finapp-' + type + '-') && name.endsWith('.csv'));
        if (file) break;
        await sleep(50);
      }
      assert(file, 'Missing actual CSV download for ' + type);
      const content = fs.readFileSync(path.join(exportFolder, file), 'utf8');
      assert(content.startsWith('\uFEFF'));
      assert(content.includes('FinApp simulation results'));
      assert(content.includes('Simulation inputs'));
      assert(!content.includes('[object Object]'));
      checkedCsvModels.add(type);
    }

    await sleep(100);
    assert(
      !(await evaluate('document.body.textContent.includes("unexpected result")')),
      'Bad fixture/result shape',
    );
    if (where.startsWith('canvas')) {
      const closeAt = await evaluate(
        `(()=>{const el=document.querySelector('[aria-label="Close simulation"]'),b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;return {x,y,visible:document.elementFromPoint(x,y)?.closest('[aria-label="Close simulation"]')===el};})()`,
      );
      assert(closeAt.visible, 'Fullscreen results were not reachable above the graph');
      if (type === 'monte_carlo') await shot('canvas-simulation-fullscreen');
      if (where === 'canvas-direct' && process.argv.includes('--fullscreen-fallback')) {
        await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
      } else {
        await call('Input.dispatchMouseEvent', {
          type: 'mousePressed',
          button: 'left',
          buttons: 1,
          clickCount: 1,
          x: closeAt.x,
          y: closeAt.y,
        });
        await call('Input.dispatchMouseEvent', {
          type: 'mouseReleased',
          button: 'left',
          buttons: 0,
          clickCount: 1,
          x: closeAt.x,
          y: closeAt.y,
        });
      }
    } else await evaluate(`document.querySelector('[aria-label="Close simulation"]').click()`);
    await wait(`!document.querySelector('[aria-label="Close simulation"]')`);
  };
  // A partial family must remain partial; neither the old picker nor connections can add hidden nodes.
  await evaluate(`document.querySelector('[aria-label="Select and move nodes"]').click()`);
  const loan = await evaluate(
    `[...document.querySelectorAll('.canvas-node.is-selected')].find(n=>n.__data__.nodeType==='DEBT').__data__.id`,
  );
  await clickNode(loan);
  await clickNode(incomeIds[0], 8);
  const partial = await currentIds();
  assert.equal(partial.length, 2);
  assert.equal(
    await evaluate(`document.querySelector('[aria-label="Choose cash-flow group"]').value`),
    '',
  );
  for (const type of ['monte_carlo', 'markov', 'debt']) {
    await run(type, 'top', partial);
    await run(type, 'bottom', partial);
  }
  // Verified model menus and quick-run inside native and fallback fullscreen without expanding the selection.
  const fullscreenButton = await evaluate(
    `(()=>{const b=document.querySelector('[aria-label="Enter canvas fullscreen"]').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2};})()`,
  );
  await call('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    button: 'left',
    buttons: 1,
    clickCount: 1,
    ...fullscreenButton,
  });
  await call('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    button: 'left',
    buttons: 0,
    clickCount: 1,
    ...fullscreenButton,
  });
  await wait(`document.querySelector('[aria-label="Exit canvas fullscreen"]')`);
  const isFullscreen = () =>
    evaluate(
      `Boolean(document.fullscreenElement||document.querySelector('[data-canvas-expanded="true"]'))`,
    );
  assert(await isFullscreen());
  await call('Page.addScriptToEvaluateOnNewDocument', {
    source: `{const original=Element.prototype.requestFullscreen;if(original)Element.prototype.requestFullscreen=function(...args){return original.apply(this,args).catch(error=>{window.auditFullscreenError=error.name+': '+error.message;throw error;});};}`,
  });
  if (process.argv.includes('--fullscreen-fallback'))
    assert(await evaluate(`Boolean(document.querySelector('[data-canvas-expanded="true"]'))`));
  else
    assert(
      await evaluate(`Boolean(document.fullscreenElement)`),
      'Native fullscreen was not exercised: ' + (await evaluate('window.auditFullscreenError')),
    );
  // Waited for the fullscreen ResizeObserver before recording the viewport to preserve.
  await sleep(150);
  const fullscreenTransform = await evaluate(
    `document.querySelector('.financial-canvas > g').getAttribute('transform')`,
  );
  for (const type of ['monte_carlo', 'markov', 'debt']) {
    await run(type, 'canvas', partial);
    assert(await isFullscreen(), 'Simulation closed fullscreen');
    assert.deepEqual(await currentIds(), partial);
  }
  await run('debt', 'canvas-direct', partial);
  assert(await isFullscreen());
  assert.equal(
    await evaluate(`document.querySelector('.financial-canvas > g').getAttribute('transform')`),
    fullscreenTransform,
    'Simulation changed graph viewport',
  );
  await evaluate(`document.querySelector('[aria-label="Exit canvas fullscreen"]').click()`);
  await wait(`document.querySelector('[aria-label="Enter canvas fullscreen"]')`);

  await evaluate(
    `document.querySelector('[aria-label="More canvas actions"]').click();document.querySelector('[aria-label="Select all nodes"]').click()`,
  );
  const all = await currentIds();
  assert.equal(all.length, 112);
  for (const type of ['monte_carlo', 'markov', 'debt']) await run(type, 'bottom', all);
  await click('Select plan groups');
  const planIds = await currentIds();
  assert.equal(planIds.length, 13);
  await run('markov', 'top', planIds);
  await evaluate(`document.querySelector('.scenario-workspace input[type=checkbox]').click()`);
  await click('Select all groups');
  assert.equal((await currentIds()).length, 112);
  await run('debt', 'top', all);
  await click('Clear selection');
  assert.equal((await currentIds()).length, 0);
  assert(
    await evaluate(`document.querySelector('[aria-label="Run selected simulation"]').disabled`),
    'Canvas run allowed an empty selection',
  );
  assert(
    await evaluate(
      `[...document.querySelectorAll('[aria-label="Simulate canvas selection"] button')].filter(b=>/Monte Carlo|Markov regimes|Debt payoff/.test(b.textContent)).every(b=>b.disabled)`,
    ),
    'Empty selection still ran a model',
  );
  await evaluate(
    `(()=>{const s=document.querySelector('[aria-label="Choose cash-flow group"]');s.value=[...s.options].find(o=>o.text.includes('Baseline scenario')).value;s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await shot('node-graph-audit-dark');
  const beforeClear = await draft();
  await click('Clear workspace');
  assert.equal(await draft(), beforeClear);
  acceptDialog = true;
  await click('Clear workspace');
  await wait('document.querySelectorAll(".canvas-node").length===0');
  await evaluate(`document.querySelector('[aria-label="Undo last graph edit"]').click()`);
  await wait('document.querySelectorAll(".canvas-node").length===112');
  assert.equal(await draft(), beforeClear);
  // Checked repeated sample imports, capacity preflight, explicit replacement, and restoration.
  {
    const original = await draft();
    const openSample = async () => {
      await click('Import spreadsheet CSV');
      await wait('document.querySelector("dialog[open]")');
      await click('Preview sample scenarios');
      await wait(`document.querySelector('[aria-label="Map name column"]')`);
      await click('Review interpretation');
      await wait(`document.querySelector('[aria-label="CSV import plan"]')`);
    };
    const confirm = () =>
      evaluate('[...document.querySelectorAll("dialog input[type=checkbox]")].at(-1).click()');
    const replaceMode = () =>
      evaluate(
        `(()=>{const s=document.querySelector('[aria-label="Import destination"]');s.value='replace';s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
      );
    await openSample();
    assert(
      await evaluate(
        `document.querySelector('[aria-label="CSV import plan"]').textContent.includes("220/200")`,
      ),
      'Combined capacity not shown',
    );
    assert(
      await evaluate(
        `[...document.querySelectorAll('dialog button')].find(b=>b.textContent.trim()==='Add reviewed groups').disabled`,
      ),
    );
    assert(
      !(await evaluate(
        '[...document.querySelectorAll("dialog [role=alert]")].some(el=>el.textContent.includes("JSON"))',
      )),
      'CSV displayed misleading JSON error',
    );
    assert.equal(await draft(), original, 'Review changed existing graph');
    await shot('csv-capacity-dark');
    await evaluate(
      `[...document.querySelectorAll('dialog summary')].find(el=>el.textContent.includes('Choose groups to import')).click()`,
    );
    await click('Exclude all groups');
    await evaluate(
      `document.querySelector('[aria-label="Import group Baseline scenario"]').click()`,
    );
    assert(
      await evaluate(
        `document.querySelector('[aria-label="CSV import plan"]').textContent.includes("121/200")`,
      ),
    );
    await confirm();
    await click('Add reviewed groups');
    await wait('!document.querySelector("dialog[open]")');
    await wait('document.querySelectorAll(".canvas-node").length===121');
    await evaluate(`document.querySelector('[aria-label="Undo last graph edit"]').click()`);
    await wait('document.querySelectorAll(".canvas-node").length===112');
    assert.equal(await draft(), original);
    await openSample();
    await replaceMode();
    assert(
      await evaluate(
        `[...document.querySelectorAll('dialog button')].find(b=>b.textContent.trim()==='Replace workspace with reviewed groups').disabled`,
      ),
    );
    await evaluate(`document.querySelector('[aria-label="Close CSV import"]').click()`);
    assert.equal(await draft(), original, 'Cancelled replacement changed graph');
    await openSample();
    assert.equal(
      await evaluate(`document.querySelector('[aria-label="Import destination"]').value`),
      'append',
      'Replacement mode persisted after close',
    );
    await replaceMode();
    await confirm();
    await click('Replace workspace with reviewed groups');
    await wait('!document.querySelector("dialog[open]")');
    await wait('document.querySelectorAll(".canvas-node").length===108');
    assert.equal(JSON.parse(await draft()).edges.length, 96);
    await evaluate(`document.querySelector('[aria-label="Undo last graph edit"]').click()`);
    await wait('document.querySelectorAll(".canvas-node").length===112');
    assert.equal(await draft(), original, 'Undo replacement lost original data');
  }
  // Exercised saved edits through the real forms, with an empty isolated workspace.
  acceptDialog = true;
  await click('Clear workspace');
  await wait('document.querySelectorAll(".canvas-node").length===0');
  const field = async (label, value, root = '[data-editor-panel]') => {
    await invoke(
      (root, label, value) => {
        const scope = document.querySelector(root);
        const field = [...scope.querySelectorAll('label')].find((l) =>
          l.textContent.trim().startsWith(label),
        );
        if (!field) throw Error('No field ' + label);
        const el = field.querySelector('input,select');
        const proto =
          el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, String(value));
        el.dispatchEvent(
          new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
        );
      },
      root,
      label,
      value,
    );
    await sleep(60);
  };
  const readGraph = async () => JSON.parse(await draft());
  const addNode = async (name, type, amount, frequency) => {
    await aria('Add node');
    await field('Name', name);
    await field('Node type', type);
    if (frequency) await field('Frequency', frequency);
    await field(
      type === 'INCOME' || type === 'EXPENSE'
        ? frequency
          ? 'Weekly amount'
          : 'Monthly amount'
        : 'Current balance',
      amount,
    );
    await click('Apply to scenario');
    await wait(`!document.querySelector('[aria-label="Close node editor"]')`);
    return (await readGraph()).nodes.find((n) => n.name === name).id;
  };
  const cashId = await addNode('Audit cash', 'CHECKING', 1234.56);
  const weeklyId = await addNode('Audit weekly income', 'INCOME', 1000, 'weekly');
  const expenseId = await addNode('Audit costs', 'EXPENSE', 300);
  assert.equal((await readGraph()).nodes.length, 3);
  await aria('Auto arrange nodes');
  await aria('Fit canvas to nodes');
  await evaluate('document.querySelector(".financial-canvas").scrollIntoView({block:"center"})');
  await sleep(150);
  const cardText = async (id) =>
    invoke(
      (id) =>
        [...document.querySelectorAll('.canvas-node')].find((n) => n.__data__.id === id)
          .textContent,
      id,
    );
  assert((await cardText(weeklyId)).includes('$4,333'), 'Weekly amount was mislabeled as monthly');
  await aria('Select and move nodes');
  await clickNode(cashId);
  await click('Duplicate group');
  const beforeStaleDuplicate = await draft();
  await clickNode(weeklyId);
  await click('Create variation');
  assert(
    await evaluate(
      `document.querySelector('#group-name-error')?.textContent.includes('selected group changed')`,
    ),
  );
  assert.equal(await draft(), beforeStaleDuplicate, 'Changed selection duplicated the wrong group');
  await evaluate(
    `document.querySelector('[aria-label="New cash-flow group name"]').closest('form').querySelector('button[type="button"]').click()`,
  );

  const editNode = async (id) => {
    await aria('Select and move nodes');
    await clickNode(id);
    await clickNode(id, 0, 2);
    await wait(`document.querySelector('[aria-label="Close node editor"]')`);
  };
  await editNode(cashId);
  await field('Name', 'Discarded name');
  await aria('Close node editor');
  assert.equal((await readGraph()).nodes.find((n) => n.id === cashId).name, 'Audit cash');
  await editNode(cashId);
  await field('Current balance', 2345.67);
  await click('Apply to scenario');
  assert.equal((await readGraph()).nodes.find((n) => n.id === cashId).amountOrBalance, 2345.67);
  await aria('Undo last graph edit');
  assert.equal((await readGraph()).nodes.find((n) => n.id === cashId).amountOrBalance, 1234.56);
  await aria('Redo graph edit');
  assert.equal((await readGraph()).nodes.find((n) => n.id === cashId).amountOrBalance, 2345.67);
  // Rejected invalid numeric input before it reached saved state.
  await editNode(expenseId);
  await field('Monthly amount', -1);
  await click('Apply to scenario');
  assert(await evaluate(`Boolean(document.querySelector('[aria-label="Close node editor"]'))`));
  assert.equal((await readGraph()).nodes.find((n) => n.id === expenseId).amountOrBalance, 300);
  await aria('Close node editor');
  const connect = async (source, target, amount, commit = true) => {
    await aria('Connect nodes');
    await clickNode(source);
    await clickNode(target);
    await wait(`document.querySelector('[aria-label="Close connection editor"]')`);
    await field('Monthly amount', amount);
    if (commit) await click('Apply connection');
    else await aria('Close connection editor');
  };
  await connect(weeklyId, cashId, 4333.33, false);
  assert.equal((await readGraph()).edges.length, 0);
  await connect(weeklyId, cashId, 4333.33);
  await connect(cashId, expenseId, 450);
  assert.equal((await readGraph()).edges.length, 2);
  assert((await cardText(expenseId)).includes('$450'));
  // Disabled accounts remained visible and editable, but were excluded from forecast inputs.
  await editNode(expenseId);
  await evaluate(`document.querySelector('[data-editor-panel] input[type=checkbox]').click()`);
  await click('Apply to scenario');
  await aria('More canvas actions');
  await aria('Select all nodes');
  const activeIds = await currentIds();
  assert.deepEqual(activeIds, [cashId, weeklyId].sort());
  await run('monte_carlo', 'top', activeIds);
  await editNode(expenseId);
  await evaluate(`document.querySelector('[data-editor-panel] input[type=checkbox]').click()`);
  await click('Apply to scenario');
  // Removed/restored a hub without losing its original routes, then traveled history both ways.
  await editNode(cashId);
  await click('Remove node');
  assert.equal(await evaluate('document.querySelectorAll(".canvas-node").length'), 2);
  await aria('More canvas actions');
  await aria('Restore removed nodes');
  const removedContrast = await evaluate(`(()=>{
    const panel=document.querySelector('[aria-label="Recently removed nodes"]');
    const rgb=s=>s.match(/[\\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});
    const lum=s=>{const v=rgb(s);return .2126*v[0]+.7152*v[1]+.0722*v[2]};
    const bg=lum(getComputedStyle(panel.parentElement).backgroundColor);
    return [...panel.querySelectorAll('h3,p,button')].map(e=>{const fg=lum(getComputedStyle(e).color);return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)});
  })()`);
  assert(
    removedContrast.every((ratio) => ratio >= 4.5),
    'Restore panel text contrast fell below 4.5:1',
  );
  await shot('removed-nodes-populated');
  await aria('Restore Audit cash');
  assert(
    await evaluate(
      `document.querySelector('[aria-label="Recently removed nodes"]').textContent.includes('No removed nodes')`,
    ),
  );
  await shot('removed-nodes-empty');
  await aria('Close restore panel');
  assert.equal(await evaluate('document.querySelectorAll(".canvas-node").length'), 3);
  assert.equal((await readGraph()).edges.length, 2);
  await aria('Undo last graph edit');
  assert.equal(await evaluate('document.querySelectorAll(".canvas-node").length'), 2);
  await aria('Redo graph edit');
  assert.equal(await evaluate('document.querySelectorAll(".canvas-node").length'), 3);
  await aria('Select and move nodes');
  await clickNode(weeklyId);
  await clickNode(expenseId, 8);
  const expensePartial = await currentIds();
  assert.equal(expensePartial.length, 2);
  await run('monte_carlo', 'top', expensePartial);
  assert.equal(simulationInputs.at(-1).edges.length, 0);
  assert.equal(simulationResults.at(-1).result.metrics.monthly_expenses, 300);
  await aria('More canvas actions');
  await aria('Select all nodes');
  await run('markov', 'top', await currentIds());
  assert.equal(simulationResults.at(-1).result.metrics.monthly_expenses, 450);
  const beforeDelete = await draft();
  await evaluate(`document.querySelector('.financial-canvas').focus()`);
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Delete', code: 'Delete' });
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Delete', code: 'Delete' });
  assert.equal(await evaluate('document.querySelectorAll(".canvas-node").length'), 0);
  await aria('More canvas actions');
  await aria('Restore removed nodes');
  await click('Restore all 3 nodes');
  assert.equal(await evaluate('document.querySelectorAll(".canvas-node").length'), 3);
  assert.equal((await readGraph()).edges.length, 2);
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  assert(
    !(await evaluate(`Boolean(document.querySelector('[aria-label="Recently removed nodes"]'))`)),
  );
  await aria('Undo last graph edit');
  assert.equal(await evaluate('document.querySelectorAll(".canvas-node").length'), 0);
  await aria('Redo graph edit');
  assert.equal(await evaluate('document.querySelectorAll(".canvas-node").length'), 3);
  await aria('Undo last graph edit');
  await aria('Undo last graph edit');
  assert.equal(await draft(), beforeDelete);
  // Recalculated manual deterministic settings at five horizons through the live simulation form.
  await aria('More canvas actions');
  await aria('Select all nodes');
  await evaluate(
    `(()=>{const s=document.querySelector('[aria-label="Simulation model"]');s.value='monte_carlo';s.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await click('Simulate selection');
  await wait(`document.querySelector('[aria-label="Close simulation"]')`);
  await wait(`!document.body.textContent.includes('Running simulation')`);
  const modal = '[role=dialog]';
  await field('Market assumptions', 'manual', modal);
  await field('Annual price return', 0, modal);
  await field('Annual volatility', 0, modal);
  const settle = async () => {
    await sleep(700);
    let previous = -1;
    for (let i = 0; i < 200; i++) {
      await sleep(100);
      if (
        simulationInputs.length === simulationResults.length &&
        simulationInputs.length === previous
      )
        return;
      previous = simulationInputs.length;
    }
    throw Error('Forecast did not settle');
  };
  await settle();
  for (const years of [1, 5, 10, 30, 50]) {
    await field('Time horizon', years, modal);
    await settle();
    const input = simulationInputs.at(-1),
      result = simulationResults.at(-1).result;
    assert.equal(input.years, years);
    assert.equal(input.market_source, 'manual');
    assert.equal(input.annual_return, 0);
    assert.equal(input.annual_volatility, 0);
    assert.equal(result.status, 'success');
    assert.deepEqual(input.nodes.map((n) => n.id).sort(), [cashId, weeklyId, expenseId].sort());
    let expected = 2345.67;
    for (let month = 0; month < years * 12; month++) {
      const elapsed = Math.floor(month / 12);
      expected +=
        (Math.round(((1000 * 52) / 12) * 100) / 100) *
          (input.income_basis === 'gross' ? 1 - input.tax_rate : 1) *
          (1 + input.income_growth) ** elapsed -
        450 * (1 + input.expense_growth) ** elapsed;
    }
    expected /= (1 + input.inflation_rate) ** years;
    assert(
      Math.abs(result.monte_carlo.at(-1).p50 - expected) < 0.01,
      `Browser forecast differed: years=${years}, actual=${result.monte_carlo.at(-1).p50}, expected=${expected}, input=${JSON.stringify(input)}`,
    );
  }
  await aria('Close simulation');
  console.log(
    'Passed creation, edit cancellation/validation, frequency labels, connections/cancellation, disable/reactivate, archive/restore, undo/redo, selected internal routes, delete/undo, and five real model horizons.',
  );

  // Preserved unsaved input when a full workspace rejected an additional account.
  const smallWorkspace = await draft();
  await evaluate(
    `localStorage.setItem('finapp-scenario-v2:demo:2',JSON.stringify({nodes:Array.from({length:200},(_,i)=>({id:'limit-'+i,name:'Limit cash '+i,nodeType:'CHECKING',amountOrBalance:1,interestRateApr:0})),edges:[]}))`,
  );
  await call('Page.reload');
  await wait('document.querySelectorAll(".canvas-node").length===200');
  await aria('Add node');
  await field('Name', 'Keep my unsaved draft');
  await field('Current balance', 12);
  await click('Apply to scenario');
  assert.equal((await readGraph()).nodes.length, 200);
  assert(
    await evaluate(`Boolean(document.querySelector('[aria-label="Close node editor"]'))`),
    'Capacity failure discarded the unsaved node draft',
  );
  assert.equal(
    await evaluate(
      `[...document.querySelector('[data-editor-panel]').querySelectorAll('label')].find(l=>l.textContent.trim().startsWith('Name')).querySelector('input').value`,
    ),
    'Keep my unsaved draft',
  );
  await aria('Close node editor');
  await invoke(
    (workspace) => localStorage.setItem('finapp-scenario-v2:demo:2', workspace),
    smallWorkspace,
  );
  await call('Page.reload');
  await wait('document.querySelectorAll(".canvas-node").length===3');
  await evaluate('localStorage.setItem("user-theme","light")');
  await call('Page.reload');
  await wait('document.querySelectorAll(".canvas-node").length===3');
  await call('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  assert(
    await evaluate('document.documentElement.scrollWidth<=innerWidth'),
    'Selection controls overflowed on mobile',
  );
  await aria('Add node');
  assert(
    await evaluate('document.documentElement.scrollWidth<=innerWidth'),
    'Node inspector overflowed on mobile',
  );
  await evaluate(
    `document.querySelector('[aria-label="Close node editor"]').closest('aside').scrollIntoView({block:'start'})`,
  );
  await shot('node-graph-audit-light-mobile-editor');
  await aria('Close node editor');
  await aria('More canvas actions');
  await aria('Select all nodes');
  await evaluate(
    `document.querySelector('[aria-label="Node canvas tools"]').scrollIntoView({block:'center'})`,
  );
  await aria('Choose canvas simulation model');
  const menuBounds = await evaluate(
    `(()=>{const m=document.querySelector('[aria-label="Canvas simulation models"]').getBoundingClientRect(),c=document.querySelector('.financial-canvas').getBoundingClientRect();return {left:m.left,right:m.right,canvasLeft:c.left,canvasRight:c.right};})()`,
  );
  assert(
    menuBounds.left >= menuBounds.canvasLeft && menuBounds.right <= menuBounds.canvasRight,
    'Mobile simulation chooser was clipped',
  );
  assert(
    await evaluate(
      `document.querySelector('[aria-label="Canvas simulation models"] button:last-child').disabled`,
    ),
    'Debt model allowed a selection without debt',
  );
  await shot('canvas-simulation-mobile-menu');
  await evaluate(`document.querySelector('[aria-label="Choose canvas simulation model"]').focus()`);
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  assert(
    !(await evaluate(
      `document.querySelector('[aria-label="Choose canvas simulation model"]').closest('details').open`,
    )),
  );
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(
    'Passed continuous lasso edge-panning, stable graph anchor, release/Escape cancellation, common selected IDs and internal routes for all three models from both control areas, select-all and plan selection, empty-selection blocking, gestures, clear/undo and responsive checks.',
  );
  fs.writeFileSync(
    path.join(out, 'real-simulation-results.json'),
    JSON.stringify(simulationResults, null, 2),
  );
  console.log('Real Python forecasts verified:', simulationResults.length);
  await call('Browser.close').catch(() => {});
})()
  .catch((error) => {
    fs.writeFileSync(
      path.join(out, 'failed-simulation-results.json'),
      JSON.stringify(simulationResults, null, 2),
    );
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    ws?.close();
    edge?.kill();
    python?.kill();
    server.close();
  });
