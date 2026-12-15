const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const production = process.env.NODE_ENV === 'production';
const allowedOrigins = (process.env.FINAPP_ALLOWED_ORIGINS || '')
  .split(',')
  .filter(Boolean)
  .map((value) => {
    const parsed = new URL(value.trim());
    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.origin !== value.trim() ||
      (production && parsed.protocol !== 'https:')
    )
      throw Error('FINAPP_ALLOWED_ORIGINS must contain canonical HTTPS origins in production.');
    return parsed.origin;
  });
if (production && !allowedOrigins.length)
  throw Error('Set FINAPP_ALLOWED_ORIGINS before starting the production gateway.');

// Restricted executable content to bundled scripts and Google's optional identity SDK.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://accounts.google.com/gsi/client",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "connect-src 'self' https://accounts.google.com/gsi/",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  'frame-src https://accounts.google.com/gsi/',
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

function securityHeaders(req, res, next) {
  res.set({
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  // Applied transport pinning only after TLS termination had been verified by Express.
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
}

function trustedHost(req, res, next) {
  // Rejected DNS-rebinding hosts locally and required explicit public origins in production.
  const expected = `${req.protocol}://${req.get('host')}`;
  if (
    allowedOrigins.length
      ? !allowedOrigins.includes(expected)
      : !['localhost', '127.0.0.1', '[::1]'].includes(req.hostname)
  )
    return res.status(403).json({ message: 'This host is not configured for FinApp.' });
  return next();
}

function sameOriginWrites(req, res, next) {
  const origin = req.get('origin');
  if (SAFE_METHODS.has(req.method) && !(req.method === 'OPTIONS' && origin)) return next();
  // Rejected cross-site browser writes before the proxy removed its Origin header.
  if (req.get('sec-fetch-site') === 'cross-site')
    return res.status(403).json({ message: 'Cross-site requests are not allowed.' });
  if (origin) {
    try {
      const supplied = new URL(origin);
      const expected = new URL(`${req.protocol}://${req.get('host')}`);
      if (supplied.origin !== origin || supplied.origin !== expected.origin)
        return res.status(403).json({ message: 'Use this application origin for requests.' });
    } catch {
      return res.status(403).json({ message: 'Use a valid application origin.' });
    }
  }
  // Preserved authenticated non-browser clients, which may omit browser-only origin metadata.
  next();
}

module.exports = { securityHeaders, trustedHost, sameOriginWrites, CSP };
