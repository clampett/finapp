// Exercised only a uniquely owned tmpfs PostgreSQL container and isolated loopback application processes.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { browserRuntime } = require('./browser-runtime.cjs');
const repo = path.resolve(__dirname, '../../..');
const out = path.join(repo, 'frontend/build/qa/full-stack-security');
fs.mkdirSync(out, { recursive: true });
const auditId = crypto.randomUUID();
const container = `finapp-security-audit-${auditId}`;
const dbUser = 'finapp_audit';
const dbPassword = crypto.randomUUID();
const internalToken = crypto.randomBytes(32).toString('hex');
const children = [];
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const docker = (args, input) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    input,
    windowsHide: true,
    env: { ...process.env, POSTGRES_PASSWORD: dbPassword },
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
const sql = (query, database = 'finapp_audit') =>
  docker(
    ['exec', '-i', container, 'psql', '-U', dbUser, '-d', database, '-At', '-v', 'ON_ERROR_STOP=1'],
    query,
  );
const port = () =>
  new Promise((resolve) => {
    const server = http.createServer();
    server.listen(0, '127.0.0.1', () => {
      const value = server.address().port;
      server.close(() => resolve(value));
    });
  });
function launch(name, command, args, env, cwd = repo) {
  const log = fs.createWriteStream(path.join(out, `${name}.private.log`));
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  children.push(child);
  child.once('error', (error) => {
    child.auditError = error;
  });
  return child;
}
async function stop(child) {
  if (!child || child.exitCode !== null) return;
  child.kill();
  await Promise.race([new Promise((r) => child.once('exit', r)), sleep(8000)]);
  if (child.exitCode === null) {
    child.kill('SIGKILL');
    await sleep(200);
  }
}
async function ready(url, child, headers = {}) {
  for (let i = 0; i < 300; i++) {
    if (child?.auditError) throw child.auditError;
    if (child && child.exitCode !== null)
      throw Error(
        `Audit child exited before readiness (${path.basename(url)}). Read private startup log locally.`,
      );
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch {}
    await sleep(200);
  }
  throw Error('Audit service readiness timed out: ' + url);
}
function record(id, detail) {
  results.push({ id, status: 'passed', detail });
  console.log('PASS ' + id + ' ' + detail);
}
let javaPort, pythonPort, gatewayPort, dbPort, jar;
function javaArgs(database, target) {
  return [
    '-jar',
    jar,
    `--server.address=127.0.0.1`,
    `--server.port=${javaPort}`,
    `--spring.datasource.url=jdbc:postgresql://127.0.0.1:${dbPort}/${database}`,
    `--spring.datasource.username=${dbUser}`,
    `--spring.datasource.password=${dbPassword}`,
    '--spring.datasource.driver-class-name=org.postgresql.Driver',
    '--spring.jpa.database-platform=org.hibernate.dialect.PostgreSQLDialect',
    `--spring.jpa.hibernate.ddl-auto=${target ? 'none' : 'validate'}`,
    `--spring.flyway.clean-disabled=true`,
    ...(target ? [`--spring.flyway.target=${target}`] : []),
    `--python.service.url=http://127.0.0.1:${pythonPort}`,
    '--finapp.mail.mode=console',
    '--google.client.id=',
    '--finapp.session.secure=false',
    ...(process.env.AUDIT_SECURITY_DEBUG === 'true'
      ? ['--logging.level.org.springframework.security=DEBUG']
      : []),
  ];
}
function javaEnv() {
  return {
    SPRING_PROFILES_ACTIVE: 'default',
    FINAPP_ENV: 'test',
    FINAPP_ALLOWED_ORIGINS: `http://127.0.0.1:${gatewayPort}`,
    FINAPP_INTERNAL_API_TOKEN: internalToken,
    SPRING_DATASOURCE_URL: `jdbc:postgresql://127.0.0.1:${dbPort}/finapp_audit`,
    SPRING_DATASOURCE_USERNAME: dbUser,
    SPRING_DATASOURCE_PASSWORD: dbPassword,
  };
}
class Client {
  constructor(base) {
    this.base = base;
    this.cookies = new Map();
    this.token = '';
  }
  async call(route, method = 'GET', body, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...options.headers };
    if (options.cookies !== false)
      headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (this.token && options.tab !== false) headers['X-FinApp-Session'] = this.token;
    if (this.cookies.has('XSRF-TOKEN') && options.csrf !== false)
      headers['X-XSRF-TOKEN'] = this.cookies.get('XSRF-TOKEN');
    if (method !== 'GET') headers.Origin = this.base;
    Object.assign(headers, options.headers || {});
    const response = await fetch(this.base + '/api/v1' + route, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
      redirect: 'manual',
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';', 1)[0];
      const equals = pair.indexOf('=');
      if (/max-age=0/i.test(cookie)) this.cookies.delete(pair.slice(0, equals));
      else this.cookies.set(pair.slice(0, equals), pair.slice(equals + 1));
    }
    const text = await response.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: response.status, body: json, text, headers: response.headers };
  }
}
async function expect(client, route, method, body, status = 200, options = {}) {
  const response = await client.call(route, method, body, options);
  assert.equal(
    response.status,
    status,
    `${method} ${route} expected${status}, received${response.status}: ${response.text.slice(0, 500)}`,
  );
  return response.body;
}
async function register(client, name, resend = false) {
  const username = `qa_${name}_${auditId.slice(0, 8)}`;
  const email = `${username}@example.invalid`;
  const password = 'Synthetic-audit-password-2026';
  const registration = await expect(client, '/auth/register', 'POST', {
    username,
    email,
    password,
  });
  const id = registration.userId;
  assert(id > 3);
  const old = sql(
    `SELECT token FROM auth_tokens WHERE user_id=${id} AND token_type='EMAIL_VERIFICATION' ORDER BY id DESC LIMIT 1;`,
  );
  if (resend) {
    await expect(client, '/auth/login', 'POST', { username, password }, 403);
    await expect(client, '/auth/resend-verification', 'POST', { userId: String(id) });
    const now = sql(
      `SELECT token FROM auth_tokens WHERE user_id=${id} AND token_type='EMAIL_VERIFICATION' ORDER BY id DESC LIMIT 1;`,
    );
    if (now !== old)
      await expect(client, '/auth/verify-email', 'POST', { userId: String(id), token: old }, 400);
    else throw Error('Rare duplicate verification-code collision; rerun isolated audit.');
  }
  const code = sql(
    `SELECT token FROM auth_tokens WHERE user_id=${id} AND token_type='EMAIL_VERIFICATION' ORDER BY id DESC LIMIT 1;`,
  );
  await expect(client, '/auth/verify-email', 'POST', { userId: String(id), token: code });
  await expect(client, '/auth/verify-email', 'POST', { userId: String(id), token: code }, 400);
  await expect(client, '/auth/login', 'POST', { username, password: 'deliberately-wrong' }, 401);
  const login = await expect(client, '/auth/login', 'POST', { username, password });
  client.token = login.sessionToken;
  assert(client.token && client.cookies.get('finapp_session'));
  client.id = id;
  assert.match(client.token, /^[a-fA-F0-9-]{36}$/);
  assert.equal(client.cookies.get('finapp_session'), client.token, 'Cookie and tab key must match');
  const direct = new Client(`http://127.0.0.1:${javaPort}`);
  direct.cookies = new Map(client.cookies);
  direct.token = client.token;
  const directState = await direct.call('/auth/session');
  const gatewayState = await client.call('/auth/session');
  assert.equal(
    directState.status,
    200,
    'A freshly issued session must authenticate directly with Java',
  );
  assert.equal(gatewayState.status, 200, 'The gateway must preserve the issued session pair');
  return { username, email, password, id };
}
async function browserLedger(base, client, payload) {
  const browserPath =
    process.env.AUDIT_BROWSER ||
    'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';
  if (!fs.existsSync(browserPath))
    throw Error('Set AUDIT_BROWSER to run the required real-browser ledger check.');
  const browserPort = await port();
  const profile = fs.mkdtempSync(path.join(out, 'owned-browser-'));
  const child = launch(
    'browser',
    browserPath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      `--user-data-dir=${profile}`,
      `--remote-debugging-port=${browserPort}`,
      'about:blank',
    ],
    {},
  );
  await ready(`http://127.0.0.1:${browserPort}/json/version`, child);
  const pages = await (await fetch(`http://127.0.0.1:${browserPort}/json/list`)).json();
  const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0;
  const pending = new Map();
  const errors = [];
  let dialogs = 0;
  let acceptAuditConfirmation = false;
  const call = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  ws.addEventListener('message', (event) => {
    const m = JSON.parse(event.data);
    if (m.id) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result);
    } else if (m.method === 'Fetch.requestPaused') {
      void call('Fetch.fulfillRequest', {
        requestId: m.params.requestId,
        responseCode: 503,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
        body: Buffer.from(
          JSON.stringify({
            message: 'External provider intentionally offline in isolated security audit.',
          }),
        ).toString('base64'),
      });
    } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
    else if (m.method === 'Page.javascriptDialogOpening') {
      dialogs++;
      void call('Page.handleJavaScriptDialog', { accept: acceptAuditConfirmation });
    }
  });
  const { evaluate, invoke, test } = browserRuntime(call);
  const wait = async (expression) => {
    for (let i = 0; i < 150; i++) {
      if (await test(expression)) return;
      await sleep(100);
    }
    throw Error(
      'Browser condition timed out: ' +
        expression +
        '; ' +
        (await evaluate('document.body.innerText.slice(-1200)')),
    );
  };
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Network.enable');
  await call('Fetch.enable', {
    patterns: [
      { urlPattern: base + '/api/v1/market/*', requestStage: 'Request' },
      { urlPattern: base + '/api/v1/coach/*', requestStage: 'Request' },
    ],
  });
  await call('Page.navigate', { url: base + '/login' });
  await wait(`document.querySelector('#login-form')`);
  await call('Network.setCookies', {
    cookies: [...client.cookies].map(([name, value]) => ({
      name,
      value,
      domain: '127.0.0.1',
      path: '/',
      httpOnly: name === 'finapp_session',
      secure: false,
      sameSite: 'Strict',
    })),
  });
  await invoke(
    (id, token) => {
      sessionStorage.setItem('finapp_user_id', String(id));
      sessionStorage.setItem('finapp_session_token', token);
    },
    client.id,
    client.token,
  );
  await call('Page.navigate', { url: base + '/dashboard/?view=budgeting' });
  await wait(
    `document.body?.innerText.includes('Budgeting') && document.body?.innerText.includes('QA income')`,
  );
  const state = await invoke(
    (payload) => ({
      literal: document.body.innerText.includes(payload),
      image: !!document.querySelector('img[src="/security-probe"]'),
      executed: Boolean(globalThis.__stackXss),
      requests: performance
        .getEntriesByType('resource')
        .filter((e) => e.name.endsWith('/security-probe')).length,
    }),
    payload,
  );
  assert(state.literal);
  assert.equal(state.image, false);
  assert.equal(state.executed, false);
  assert.equal(state.requests, 0);
  assert.equal(dialogs, 0);
  const shot = await call('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(out, 'ledger-stored-xss.png'), Buffer.from(shot.data, 'base64'));
  // Followed public-page logout and browser history in the same actual authenticated context.
  await call('Page.navigate', { url: base + '/' });
  await wait(`document.querySelector('h1')`);
  await sleep(400);
  await call('Page.navigate', { url: base + '/dashboard/' });
  await wait(`location.pathname==='/login'`);
  const history = await call('Page.getNavigationHistory');
  if (history.currentIndex > 0)
    await call('Page.navigateToHistoryEntry', {
      entryId: history.entries[history.currentIndex - 1].id,
    });
  await sleep(300);
  assert(!(await evaluate(`document.body.innerText.includes('QA income')`)));
  assert.equal(errors.length, 0, errors.join(';'));
  // Exercised every real seeded demo, its encrypted reload, and edits/deletions of illustrative history.
  for (const [profileId, expected] of [
    [1, '$3,666.66'],
    [2, '$9,000.00'],
    [3, '$6,533.34'],
  ]) {
    const demoUrl = `${base}/dashboard/?demo=true&profile=${profileId}&view=budgeting`;
    await call('Page.navigate', { url: demoUrl });
    await wait(`document.querySelector('.bd-kpi strong')?.textContent === '${expected}'`);
    await wait(`document.querySelector('tbody')?.textContent.includes('Sample income')`);
    const storageKey = `finapp-budget-v1:demo:${profileId}`;
    assert(await invoke((key) => localStorage.getItem(key)?.startsWith('enc:v1:'), storageKey));
    await call('Page.reload');
    await wait(`document.querySelector('.bd-kpi strong')?.textContent === '${expected}'`);
    const beforeGraph = await invoke(
      (id) => localStorage.getItem(`finapp-scenario-v2:demo:${id}`),
      profileId,
    );
    const screenshot = await call('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(
      path.join(out, `demo-${profileId}-income.png`),
      Buffer.from(screenshot.data, 'base64'),
    );
    await invoke(() => {
      const row = [...document.querySelectorAll('tbody tr')].find((r) =>
        r.textContent.includes('Sample income'),
      );
      [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Edit').click();
    });
    await wait(
      `document.querySelector('section[aria-labelledby="transactions-section-heading"] form')?.textContent.includes('Save Changes')`,
    );
    await invoke(() => {
      const input = [
        ...document.querySelectorAll(
          'section[aria-labelledby="transactions-section-heading"] form label',
        ),
      ]
        .find((label) => label.textContent.trim().startsWith('Amount'))
        .querySelector('input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '1234');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await invoke(() =>
      document
        .querySelector('section[aria-labelledby="transactions-section-heading"] form')
        .requestSubmit(),
    );
    await wait(`document.querySelector('.bd-kpi strong')?.textContent === '$1,234.00'`);
    assert.equal(
      await invoke((id) => localStorage.getItem(`finapp-scenario-v2:demo:${id}`), profileId),
      beforeGraph,
      'Editing illustrative income changed opening balances',
    );
    acceptAuditConfirmation = true;
    await invoke(() => {
      const row = [...document.querySelectorAll('tbody tr')].find((r) =>
        r.textContent.includes('Sample income'),
      );
      [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Delete').click();
    });
    await wait(`document.querySelector('.bd-kpi strong')?.textContent === '$0.00'`);
    acceptAuditConfirmation = false;
    await call('Page.reload');
    await wait(`document.querySelector('.bd-kpi strong')?.textContent === '$0.00'`);
    assert.equal(
      await invoke((id) => localStorage.getItem(`finapp-scenario-v2:demo:${id}`), profileId),
      beforeGraph,
      'Deleting illustrative income changed opening balances',
    );
  }
  assert.equal(errors.length, 0, errors.join(';'));
  record(
    'DEMO-ARCHETYPE-INCOME',
    'All three actual seeded demos showed their own sample take-home receipts, retained encrypted reloads, saved a $1234 edit and respected deletion after reload without changing opening graph balances.',
  );
  await call('Browser.close').catch(() => {});
  ws.close();
  await stop(child);
  record(
    'BROWSER-PRIVATE-XSS-LOGOUT',
    'Actual Express+Java+PostgreSQL ledger displayed stored HTML as literal text without execution/network; public logout prevented reopening private dashboard/history.',
  );
}
(async () => {
  let owned = false;
  try {
    if (process.env.AUDIT_JAVA_JAR) {
      jar = fs.realpathSync(process.env.AUDIT_JAVA_JAR);
      assert(
        jar.endsWith('.jar') && jar.startsWith(repo + path.sep),
        'Use an audit jar inside this checkout.',
      );
    } else {
      const jars = fs
        .readdirSync(path.join(repo, 'java-backend/target'))
        .filter((n) => n.endsWith('.jar') && !n.endsWith('.original'));
      assert.equal(
        jars.length,
        1,
        'Package one current Java application jar before running audit.',
      );
      jar = path.join(repo, 'java-backend/target', jars[0]);
    }
    [javaPort, pythonPort, gatewayPort] = await Promise.all([port(), port(), port()]);
    docker([
      'run',
      '--detach',
      '--rm',
      '--name',
      container,
      '--label',
      `finapp.audit=${auditId}`,
      '--tmpfs',
      '/var/lib/postgresql/data:rw,nosuid,noexec,size=256m',
      '-e',
      `POSTGRES_USER=${dbUser}`,
      '-e',
      'POSTGRES_DB=finapp_audit',
      '-e',
      'POSTGRES_PASSWORD',
      '-p',
      '127.0.0.1::5432',
      'postgres:15-alpine',
    ]);
    owned = true;
    const inspect = JSON.parse(docker(['inspect', container]))[0];
    assert.equal(inspect.Config.Labels['finapp.audit'], auditId);
    assert(inspect.Mounts.every((m) => m.Type === 'tmpfs'));
    assert.equal(inspect.HostConfig.PortBindings['5432/tcp'][0].HostIp, '127.0.0.1');
    dbPort = Number(docker(['port', container, '5432/tcp']).match(/127\.0\.0\.1:(\d+)/)[1]);
    for (let i = 0; i < 100; i++) {
      try {
        sql('SELECT 1;');
        break;
      } catch {
        await sleep(200);
      }
    }
    sql('SELECT 1;');
    const python = launch(
      'python',
      path.join(repo, 'python-backend/.venv/Scripts/python.exe'),
      [
        '-m',
        'uvicorn',
        'app.main:app',
        '--host',
        '127.0.0.1',
        '--port',
        String(pythonPort),
        '--lifespan',
        'off',
      ],
      { FINAPP_ENV: 'test', FINAPP_INTERNAL_API_TOKEN: internalToken },
      path.join(repo, 'python-backend'),
    );
    await ready(`http://127.0.0.1:${pythonPort}/openapi.json`, python, {
      'X-FinApp-Internal': internalToken,
    });
    assert.equal((await fetch(`http://127.0.0.1:${pythonPort}/openapi.json`)).status, 403);
    let java = launch('java-fresh', 'java', javaArgs('finapp_audit'), javaEnv());
    await ready(`http://127.0.0.1:${javaPort}/api/v1/health`, java);
    const migrationRows = sql(
      `SELECT version||':'||success FROM flyway_schema_history WHERE version IS NOT NULL ORDER BY installed_rank;`,
    ).split('\n');
    assert.equal(migrationRows.length, 14);
    assert(migrationRows.every((s) => s.endsWith(':true')));
    const countsBefore = sql(
      `SELECT (SELECT count(*) FROM users)||','||(SELECT count(*) FROM financial_nodes)||','||(SELECT count(*) FROM node_edges);`,
    );
    await stop(java);
    java = launch('java-repeat', 'java', javaArgs('finapp_audit'), javaEnv());
    await ready(`http://127.0.0.1:${javaPort}/api/v1/health`, java);
    assert.equal(
      sql(
        `SELECT (SELECT count(*) FROM users)||','||(SELECT count(*) FROM financial_nodes)||','||(SELECT count(*) FROM node_edges);`,
      ),
      countsBefore,
    );
    record(
      'MIGRATIONS-FRESH-REPEAT',
      `PostgreSQL15 applied V1–V14 and repeated startup without changing initial users,nodes,edges counts ${countsBefore}.`,
    );
    const gateway = launch('gateway', process.execPath, [path.join(repo, 'frontend/express.js')], {
      PORT: String(gatewayPort),
      HOST: '127.0.0.1',
      NODE_ENV: 'test',
      FINAPP_ALLOWED_ORIGINS: '',
      FINAPP_API_UPSTREAM: `http://127.0.0.1:${javaPort}`,
    });
    const base = `http://127.0.0.1:${gatewayPort}`;
    await ready(base + '/api/v1/gateway/health', gateway);
    const a = new Client(base),
      b = new Client(base);
    await expect(a, '/health', 'GET');
    record(
      'SYS-01',
      'Actual loopback Express gateway, Java health and token-protected FastAPI responded. No external provider warmup ran.',
    );
    const accountA = await register(a, 'a', true),
      accountB = await register(b, 'b');
    record(
      'SYS-04',
      'Actual registration, unverified login denial, resend invalidated earlier code, account-scoped verification and consumed-code replay denial succeeded. Codes omitted.',
    );
    for (const username of ["' OR '1'='1' --", "qa' UNION SELECT 1--", "'; DROP TABLE users;--"]) {
      const hostile = new Client(base);
      await expect(
        hostile,
        '/auth/login',
        'POST',
        { username, password: 'Synthetic-wrong-password' },
        401,
      );
      assert(!hostile.cookies.has('finapp_session'));
    }
    assert.equal(
      Number(sql('SELECT count(*) FROM users;')),
      Number(countsBefore.split(',')[0]) + 2,
    );
    record(
      'SEC-01',
      'Three hostile SQL username payloads created no session, and both synthetic accounts remained intact.',
    );
    assert.equal(
      sql(`SELECT count(*) FROM scenarios WHERE user_id IN (${accountA.id},${accountB.id});`),
      '2',
    );
    const today = new Date().toISOString().slice(0, 10);
    await expect(a, '/auth/session', 'GET');
    await expect(a, '/transactions', 'GET');
    const create = (description, kind, amount) => ({
      description,
      kind,
      amount,
      accountName: 'Audit cash',
      categoryName: kind === 'income' ? 'Salary' : 'Other',
      date: today,
    });
    const income = (
      await expect(a, '/transactions', 'POST', create('QA income', 'income', 200), 201)
    ).data;
    const expense = (
      await expect(a, '/transactions', 'POST', create('QA expense', 'expense', 75), 201)
    ).data;
    let ledger = (await expect(a, '/transactions', 'GET')).data;
    assert.equal(ledger.length, 2);
    assert.equal(
      ledger.reduce((s, t) => s + (t.kind === 'income' ? 1 : -1) * Number(t.amount), 0),
      125,
    );
    await expect(a, `/transactions/${expense.id}`, 'PUT', { amount: 100 });
    ledger = (await expect(a, '/transactions', 'GET')).data;
    assert.equal(ledger.length, 2);
    assert.equal(
      ledger.reduce((s, t) => s + (t.kind === 'income' ? 1 : -1) * Number(t.amount), 0),
      100,
    );
    record(
      'SYS-08',
      'Persisted +$200 and -$75 netted $125; edited expense to $100, reloaded exactly two rows and netted $100.',
    );
    const rule = (
      await expect(
        a,
        '/recurring-transactions',
        'POST',
        {
          description: 'QA monthly once',
          kind: 'expense',
          amount: 25,
          accountName: 'Audit cash',
          categoryName: 'Other',
          frequency: 'monthly',
          intervalCount: 1,
          startDate: today,
          nextDueDate: today,
          endDate: today,
          isActive: true,
        },
        201,
      )
    ).data;
    const generated = (
      await expect(a, `/recurring-transactions/${rule.id}/generate?throughDate=${today}`, 'POST')
    ).data;
    const repeated = (
      await expect(a, `/recurring-transactions/${rule.id}/generate?throughDate=${today}`, 'POST')
    ).data;
    assert.equal(generated.length, 1);
    assert.equal(repeated.length, 0);
    record(
      'SYS-09',
      'A $25 monthly occurrence due/ending today generated once, then zero on repeat; prior ledger rows remained.',
    );
    const label = "O'Brien'); DROP TABLE transactions; --";
    const literal = (await expect(a, '/transactions', 'POST', create(label, 'expense', 0.01), 201))
      .data;
    assert.equal((await expect(a, `/transactions/${literal.id}`, 'GET')).data.description, label);
    const payload = '<img src="/security-probe" onerror="globalThis.__stackXss=1">';
    const xss = (await expect(a, '/transactions', 'POST', create(payload, 'expense', 0.01), 201))
      .data;
    assert.equal((await expect(a, `/transactions/${xss.id}`, 'GET')).data.description, payload);
    record(
      'SEC-02',
      'PostgreSQL stored apostrophe/SQL-operator labels literally; transaction table and existing rows survived.',
    );
    const before = JSON.stringify((await expect(a, '/transactions', 'GET')).data);
    const deniedRead = await b.call(`/transactions/${income.id}`);
    assert([403, 404].includes(deniedRead.status));
    const deniedWrite = await b.call(`/transactions/${income.id}`, 'PUT', { amount: 9999 });
    assert([403, 404].includes(deniedWrite.status));
    assert.equal((await b.call(`/graph/${accountA.id}`)).status, 403);
    assert.equal(JSON.stringify((await expect(a, '/transactions', 'GET')).data), before);
    record(
      'SEC-03',
      'QA-B could not read or edit QA-A transaction or read QA-A graph; QA-A ledger remained byte-equivalent.',
    );
    assert.equal((await a.call('/transactions', 'GET', undefined, { tab: false })).status, 401);
    await expect(a, '/transactions', 'GET');
    assert.equal(
      (await a.call('/transactions', 'POST', create('No CSRF', 'expense', 1), { csrf: false }))
        .status,
      403,
    );
    assert.equal(
      (
        await a.call('/transactions', 'POST', create('Foreign Origin', 'expense', 1), {
          headers: { Origin: 'https://attacker.example' },
        })
      ).status,
      403,
    );
    assert.equal(
      (await a.call('/transactions', 'POST', create('No tab key', 'expense', 1), { tab: false }))
        .status,
      401,
    );
    assert.equal(JSON.stringify((await expect(a, '/transactions', 'GET')).data), before);
    record(
      'SEC-04-07',
      'Cookie-only reads and missing-tab writes were denied; valid cookie+tab+CSRF worked. Missing-CSRF and foreign-Origin writes were denied without changing the ledger.',
    );
    const lot1 = (
      await expect(
        a,
        '/stocks',
        'POST',
        {
          ticker: 'QA100',
          companyName: 'Synthetic fixed $100',
          lastPrice: 100,
          purchasePrice: 100,
          sharesOwned: 4,
          paysDividend: false,
        },
        201,
      )
    ).data;
    const lot2 = (
      await expect(
        a,
        '/stocks',
        'POST',
        {
          ticker: 'QA100',
          companyName: 'Synthetic fixed $100',
          lastPrice: 100,
          purchasePrice: 100,
          sharesOwned: 6,
          paysDividend: false,
        },
        201,
      )
    ).data;
    await expect(
      a,
      '/stock-transactions',
      'POST',
      { stockId: lot2.id, type: 'sell', quantity: 2, pricePerShare: 100, fees: 0, date: today },
      201,
    );
    const positions = (await expect(a, '/positions', 'GET')).data.filter(
      (p) => p.ticker === 'QA100',
    );
    assert.equal(positions.length, 2);
    assert.deepEqual(positions.map((p) => Number(p.sharesOwned)).sort(), [4, 4]);
    assert.equal(
      positions.reduce((s, p) => s + Number(p.marketValue), 0),
      800,
    );
    record(
      'SYS-10',
      'Two fixed-$100 lots (4 and6) remained distinct; selling2fromsecond produced4+4shares and$800 persisted valuation.',
    );
    const control = {
      sim_type: 'monte_carlo',
      years: 1,
      nodes: [{ id: 'invest', name: 'Synthetic investment', type: 'INVESTMENT', balance: 1000 }],
      market_source: 'manual',
      annual_return: 0,
      annual_volatility: 0,
      inflation_rate: 0,
      annual_fee: 0,
      investment_rate: 0,
      borrowing_apr: 0,
    };
    const directCalculation = await fetch(`http://127.0.0.1:${pythonPort}/api/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-FinApp-Internal': internalToken },
      body: JSON.stringify(control),
      signal: AbortSignal.timeout(15000),
    });
    assert.equal(directCalculation.status, 200, 'Python must receive a complete bounded JSON body');
    assert.equal((await directCalculation.json()).monte_carlo.at(-1).p50, 1000);
    for (const mode of ['monte_carlo', 'markov']) {
      const result = await expect(a, '/simulate', 'POST', { ...control, sim_type: mode });
      const point = result[mode].at(-1);
      assert.equal(point.p10, 1000);
      assert.equal(point.p50, 1000);
      assert.equal(point.p90, 1000);
    }
    const invalid = await a.call('/simulate', 'POST', { ...control, years: 0 });
    assert.equal(invalid.status, 422);
    assert(!/Traceback|node_modules/.test(invalid.text));
    await expect(a, '/simulate', 'POST', control);
    record(
      'SIMULATION-CONTROLS',
      'Actual gateway→Java→FastAPI deterministic Monte Carlo and Markov both returned P10/P50/P90=$1000; years0 rejected422, valid follow-up succeeded.',
    );
    await browserLedger(base, a, payload);
    // The actual browser logout revoked QA-A; the independently retained old pair must no longer authenticate.
    assert.equal((await a.call('/transactions', 'GET')).status, 401);
    record(
      'LOGOUT-REPLAY',
      'The old cookie+tab-token pair could not access transactions after browser logout.',
    );
    // Ran the historical upgrade path in a separate database, preserving the fresh test account database.
    await stop(java);
    sql('CREATE DATABASE finapp_upgrade;');
    java = launch('java-v6', 'java', javaArgs('finapp_upgrade', 6), javaEnv());
    await ready(`http://127.0.0.1:${javaPort}/api/v1/health`, java);
    const oldCounts = sql(
      "SELECT (SELECT count(*) FROM users)||','||(SELECT count(*) FROM financial_nodes)||','||(SELECT count(*) FROM node_edges);",
      'finapp_upgrade',
    );
    await stop(java);
    java = launch('java-upgrade', 'java', javaArgs('finapp_upgrade'), javaEnv());
    await ready(`http://127.0.0.1:${javaPort}/api/v1/health`, java);
    assert.equal(
      sql(
        "SELECT (SELECT count(*) FROM users)||','||(SELECT count(*) FROM financial_nodes)||','||(SELECT count(*) FROM node_edges);",
        'finapp_upgrade',
      ),
      oldCounts,
    );
    assert.equal(sql('SELECT count(*) FROM scenarios;', 'finapp_upgrade'), '3');
    record(
      'MIGRATIONS-V6-UPGRADE',
      `Actual V6 seeded database upgraded throughV14; users,nodes,edges counts${oldCounts} preserved and3 defaultscenarios created.`,
    );
    const summary = {
      audit_id: auditId,
      date: new Date().toISOString(),
      scope:
        'Disposable PostgreSQL15 tmpfs and real isolated Express/Java/FastAPI; synthetic fixed stock prices; no external mail/market providers',
      jar_sha256: crypto.createHash('sha256').update(fs.readFileSync(jar)).digest('hex'),
      results,
      limitations: [
        'Local HTTP used; production TLS/Secure cookie behavior requires hosted staging.',
        'SMTP delivery/OAuth providers not contacted; verification codes read only from disposable database and never included in evidence.',
        'Python startup lifespan warmup disabled; optional browser market/coach requests intercepted as offline to avoid external downloads.',
        'No claim of complete penetration coverage or injection immunity.',
      ],
    };
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(summary, null, 2) + '\n');
    console.log(
      `Completed${results.length}full-stack checks; audit-owned resources will be removed.`,
    );
  } finally {
    for (const child of children.reverse()) await stop(child);
    if (owned) {
      const labels = JSON.parse(docker(['inspect', container]))[0].Config.Labels;
      assert.equal(labels['finapp.audit'], auditId);
      docker(['rm', '--force', container]);
    }
  }
})().catch((error) => {
  fs.writeFileSync(
    path.join(out, 'failure.json'),
    JSON.stringify({ message: error.message, completed: results }, null, 2),
  );
  console.error(error.stack);
  process.exitCode = 1;
});
