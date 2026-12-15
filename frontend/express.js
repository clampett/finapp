const express = require('express');
const path = require('path');
const fs = require('fs');
const rateLimit = require('express-rate-limit');
const { createApiProxy } = require('./server/proxy/api-proxy');
const { createCoachService } = require('./server/coach/coach-service');
const { createCoachMarket } = require('./server/coach/coach-market');
const { createAssetValuationService } = require('./server/coach/coach-asset-valuation');
const { createInferenceBudget } = require('./server/coach/coach-inference-budget');
const { createPulseService, validPulseContext } = require('./server/coach/pulse-service');
const {
  securityHeaders,
  trustedHost,
  sameOriginWrites,
} = require('./server/security/gateway-security');

const app = express();
const PORT = process.env.PORT || 8080;
const HOST = process.env.HOST || '127.0.0.1';
app.disable('x-powered-by');
// Render terminates TLS in front of this single public gateway.
if (process.env.RENDER === 'true') app.set('trust proxy', 1);
app.use(securityHeaders);
app.use(trustedHost);
app.use('/api', sameOriginWrites);

// Accepts only strict local paths for redirects:
// - must be a string starting with exactly one "/"
// - no protocol-relative "//" prefix
// - no "://" in the path portion (the query string may contain URLs)
// - no backslashes
// - no control characters (CR, LF, tab, etc.)
function isSafeLocalRedirectTarget(target) {
  if (typeof target !== 'string' || target.length === 0) return false;
  if (target[0] !== '/') return false;
  if (target.startsWith('//')) return false;
  if (target.includes('\\')) return false;
  if (/[\u0000-\u001F\u007F]/.test(target)) return false;

  // Only check the path portion (before any "?" or "#") for "://"
  const pathPortion = target.split(/[?#]/, 1)[0];
  if (pathPortion.includes('://')) return false;

  return true;
}

app.use(
  '/api',
  rateLimit({
    windowMs: 60 * 1000,
    limit: 600,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: 'Too many requests, please try again later.',
      message: 'Too many requests, please try again later.',
    },
  }),
);

// Grounded coach questions in reviewed topics and kept inference on the local runtime.
const publicMarket = createCoachMarket({
  upstream: process.env.FINAPP_API_UPSTREAM || 'http://127.0.0.1:8081',
});
const inferenceBudget = createInferenceBudget();
const coach = createCoachService({ market: publicMarket, inferenceBudget });
const assetValuer = createAssetValuationService({ inferenceBudget });
const pulse = createPulseService({
  inferenceBudget,
  ready: async () => (await coach.status()).state === 'ready',
});
// Limited optional sidebar suggestions separately so animation never became unbounded model polling.
const pulseLimit = rateLimit({
  windowMs: 300000,
  limit: 3,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    code: 'rate_limit',
    message: 'AI Pulse needs a moment. Please try again in a few minutes.',
  },
});
// Limited expensive model work per client without charging ordinary status checks against that budget.
const coachLimit = rateLimit({
  windowMs: 60000,
  limit: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    message: 'You’ve sent several questions quickly. Please wait a minute and try again.',
  },
});
// Reported gateway readiness independently of the proxied Spring Boot health endpoint.
app.get('/api/v1/gateway/health', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({
    success: true,
    data: { status: 'UP', service: 'frontend-gateway' },
  });
});
app.get('/api/v1/coach/status', async (_req, res) => {
  res.set('Cache-Control', 'no-store').json(await coach.status());
});
app.post('/api/v1/coach/explain', coachLimit, express.json({ limit: '16kb' }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (
    !req.is('application/json') ||
    !req.body ||
    !Object.hasOwn(req.body, 'topic') ||
    Object.keys(req.body).some((key) => !['topic', 'question', 'context', 'history'].includes(key))
  ) {
    return res.status(400).json({ message: 'Choose a help topic.' });
  }
  const result = await coach.explain(
    req.body.topic,
    req.body.question,
    req.body.context,
    req.body.history,
  );
  if (!result) return res.status(503).json({ message: 'Local AI explanations are unavailable.' });
  return res.json(result);
});
app.post(
  '/api/v1/coach/value-asset',
  coachLimit,
  express.json({ limit: '16kb' }),
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (
      !req.is('application/json') ||
      !req.body ||
      typeof req.body.description !== 'string' ||
      !req.body.description.trim() ||
      req.body.description.length > 500 ||
      (req.body.referenceValue !== undefined &&
        (typeof req.body.referenceValue !== 'number' ||
          !Number.isFinite(req.body.referenceValue) ||
          req.body.referenceValue < 0.01 ||
          req.body.referenceValue > 1e9))
    ) {
      return res
        .status(400)
        .json({ message: 'Provide an asset description up to 500 characters.' });
    }
    const controller = new AbortController();
    const disconnected = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on('close', disconnected);
    try {
      // Cancelled local inference when the browser abandoned the estimate request.
      const result = await assetValuer.valueAsset(req.body.description, {
        signal: controller.signal,
        referenceValue: req.body.referenceValue,
      });
      if (controller.signal.aborted) return;
      if (!result) return res.status(503).json({ message: 'Asset estimation is unavailable.' });
      return res.json({ success: true, data: result });
    } finally {
      res.off('close', disconnected);
    }
  },
);
app.post(
  '/api/v1/coach/pulse',
  pulseLimit,
  coachLimit,
  express.json({ limit: '2kb' }),
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.is('application/json') || !validPulseContext(req.body))
      return res.status(400).json({ message: 'Choose valid Pulse signals.' });
    const controller = new AbortController();
    const disconnected = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on('close', disconnected);
    try {
      // Cancelled inference on disconnect and accepted qualitative flags only, never raw account data.
      let failure = 'unavailable';
      const result = await pulse.suggest(req.body, {
        signal: controller.signal,
        onFailure: (code) => {
          failure = code;
        },
      });
      if (controller.signal.aborted) return;
      if (!result)
        return res.status(503).json({
          code: failure,
          message: 'The AI suggestion could not be completed. Please try again.',
        });
      return res.json(result);
    } finally {
      res.off('close', disconnected);
    }
  },
);
// Returned bounded parser errors without exposing a development stack trace.
app.use('/api/v1/coach', (error, _req, res, next) => {
  if (error?.type === 'entity.too.large')
    return res
      .status(413)
      .json({ message: 'This conversation is too long. Please shorten the message.' });
  if (error?.type === 'entity.parse.failed')
    return res.status(400).json({ message: 'Send a valid coach request.' });
  return next(error);
});

app.use('/api', createApiProxy(process.env.FINAPP_API_UPSTREAM || 'http://127.0.0.1:8081'));

// Rate limiting for file access routes
const fileAccessLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  message: 'Too many file access attempts, please try again later.',
});

const landingDir = path.join(__dirname, 'build', 'landing');
const dashboardDir = path.join(__dirname, 'build', 'dashboard');

// Build an allowlist of redirect targets from the landing files that actually exist.
//   "/about"  -> "/about"
//   "/"       -> "/"       (from index.html)
//   "/blog/"  -> "/blog/"  (from blog/index.html)
function collectLandingRoutes(dir, prefix = '', routes = new Map()) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return routes; // landing dir missing (e.g. build not run yet)
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      collectLandingRoutes(path.join(dir, entry.name), `${prefix}/${entry.name}`, routes);
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      const base = entry.name.slice(0, -'.html'.length);
      const route = base === 'index' ? `${prefix}/` : `${prefix}/${base}`;
      routes.set(route, route);
    }
  }
  return routes;
}
const landingRoutes = collectLandingRoutes(landingDir);

// Rate limiter for the .html -> clean URL redirect route
const htmlRedirectLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 100,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: 'Too many requests, please try again later.',
});

// Redirect /something.html -> /something (and /index.html -> /)
// Skips /dashboard so the React app's own files are untouched
app.get(/\.html$/, htmlRedirectLimiter, (req, res, next) => {
  if (req.path.startsWith('/dashboard')) return next();

  let clean = req.path.replace(/\.html$/, '');
  if (clean.endsWith('/index')) clean = clean.slice(0, -'index'.length);
  if (clean === '') clean = '/';

  // The redirect path comes from our own allowlist, never from the request itself.
  const safePath = landingRoutes.get(clean);
  if (!safePath) {
    return res.status(400).send('Invalid redirect path');
  }

  // Rebuild query string from parsed query parameters instead of slicing raw URL
  const queryParams = new URLSearchParams();
  for (const [key, value] of Object.entries(req.query || {})) {
    if (Array.isArray(value)) {
      for (const v of value) {
        if (typeof v === 'string') queryParams.append(key, v);
      }
    } else if (typeof value === 'string') {
      queryParams.append(key, value);
    }
  }
  const query = queryParams.toString();

  // Defense in depth: validate the final target too
  const redirectTarget = query ? `${safePath}?${query}` : safePath;
  if (!isSafeLocalRedirectTarget(redirectTarget)) {
    return res.status(400).send('Invalid redirect path');
  }

  res.redirect(301, redirectTarget);
});

// Static landing page at /
// `extensions` lets /about serve about.html without the suffix
app.use(express.static(landingDir, { extensions: ['html'] }));

// React dashboard at /dashboard
app.use('/dashboard', express.static(dashboardDir));

// SPA fallback: any /dashboard/* route returns the React app's index.html
// so client-side routing (React Router) works on refresh/deep links
app.get('/dashboard/*splat', fileAccessLimiter, (req, res) => {
  res.sendFile(path.join(dashboardDir, 'index.html'));
});

// Landing page index (explicit, in case static middleware is bypassed)
app.get('/', fileAccessLimiter, (req, res) => {
  res.sendFile(path.join(landingDir, 'index.html'));
});

// Custom 404 handler
app.use(fileAccessLimiter, (req, res) => {
  res.status(404).sendFile(path.join(landingDir, '404.html'));
});

// Returned a bounded error response instead of Express development stack traces.
app.use((error, _req, res, _next) => {
  if (res.headersSent) return res.destroy();
  if (error?.status === 400 || error instanceof URIError)
    return res.status(400).json({ message: 'The request could not be read.' });
  return res.status(500).json({ message: 'The request could not be completed. Please try again.' });
});

const server = app.listen(PORT, HOST, (error) => {
  // Handled Express 5 listen failures before announcing a usable frontend.
  if (error) {
    console.error(
      error.code === 'EADDRINUSE'
        ? `Cannot start FinApp: port ${PORT} is already in use. Stop the previous frontend and retry.`
        : `Cannot start FinApp on port ${PORT}: ${error.message}`,
    );
    process.exitCode = 1;
    return;
  }
  // Reported the bound port so ephemeral test listeners never required a reservation race.
  console.log(`Server running at http://localhost:${server.address().port}`);
});
// Bounded idle headers and request lifetimes independently of application-level rate limits.
server.headersTimeout = 15000;
server.requestTimeout = 30000;
server.keepAliveTimeout = 5000;
server.maxHeadersCount = 100;
