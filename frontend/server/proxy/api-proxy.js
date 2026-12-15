const http = require('node:http');
const https = require('node:https');
const { Transform } = require('node:stream');

const MAX_REQUEST_BYTES = 2 * 1024 * 1024;
const MAX_PROFILE_REQUEST_BYTES = 6 * 1024 * 1024;
const HOP_HEADERS = [
  'connection',
  'proxy-connection',
  'keep-alive',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
  'proxy-authorization',
  'proxy-authenticate',
];
function endToEndHeaders(source) {
  const headers = { ...source };
  for (const name of String(source.connection || '').split(','))
    delete headers[name.trim().toLowerCase()];
  for (const name of HOP_HEADERS) delete headers[name];
  return headers;
}

function createApiProxy(upstream) {
  // Validated one configured upstream before requests were accepted, preventing
  // browser-controlled URLs or embedded credentials from choosing a proxy target.
  const origin = new URL(upstream);
  if (
    !['http:', 'https:'].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash
  ) {
    throw new Error(
      'FINAPP_API_UPSTREAM must be an HTTP(S) server origin without credentials or a path.',
    );
  }
  return (req, res) => {
    const pathname = req.originalUrl.split('?', 1)[0];
    // Rejected parser-ambiguous paths, tunneling methods and oversized bodies before forwarding.
    if (!pathname.startsWith('/api/') || /\\|%2f|%5c|%2e|\/\.?\.(?:\/|$)/i.test(pathname))
      return res.status(400).json({ message: 'Use a valid API path.' });
    if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(req.method))
      return res.status(405).json({ message: 'Unsupported API method.' });
    // Preserved the supported 3 MB photo upload after base64 expansion, with a separate bounded profile route.
    const requestLimit =
      req.method === 'PUT' && pathname === '/api/v1/users/me'
        ? MAX_PROFILE_REQUEST_BYTES
        : MAX_REQUEST_BYTES;
    const tooLarge = { message: `The API request exceeds ${requestLimit / (1024 * 1024)} MB.` };
    if (Number(req.headers['content-length']) > requestLimit)
      return res.set('Connection', 'close').status(413).json(tooLarge);
    if (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity')
      return res.status(415).json({ message: 'Compressed API request bodies are not supported.' });
    // The origin is fixed by server configuration, never by request parameters.
    const headers = { ...endToEndHeaders(req.headers), host: origin.host };
    // Removed caller-controlled network identity and routing metadata at the trust boundary.
    for (const name of Object.keys(headers))
      if (
        name === 'forwarded' ||
        name.startsWith('x-forwarded-') ||
        name === 'x-original-url' ||
        name === 'x-rewrite-url'
      )
        delete headers[name];
    // Browser CORS belongs to the public gateway; Java is a private upstream.
    delete headers.origin;
    const client = origin.protocol === 'https:' ? https : http;
    const request = client.request(
      {
        protocol: origin.protocol,
        hostname: origin.hostname,
        port: origin.port || undefined,
        method: req.method,
        path: req.originalUrl,
        headers,
      },
      (response) => {
        const forwarded = endToEndHeaders(response.headers);
        // Preserved the gateway's browser policy rather than replacing it with upstream defaults.
        for (const name of [
          'content-security-policy',
          'x-powered-by',
          'access-control-allow-origin',
          'access-control-allow-credentials',
          'cache-control',
        ])
          delete forwarded[name];
        // Cookies must belong to the local frontend when proxying a hosted API.
        if (forwarded['set-cookie'])
          forwarded['set-cookie'] = forwarded['set-cookie'].map((cookie) => {
            let value = cookie.replace(/;\s*Domain=[^;]+/gi, '');
            if (!req.secure && ['localhost', '127.0.0.1', '[::1]'].includes(req.hostname))
              value = value.replace(/;\s*Secure(?=;|$)/gi, '');
            return value;
          });
        res.writeHead(response.statusCode || 502, forwarded);
        response.pipe(res);
      },
    );
    request.setTimeout(15000, () => request.destroy(new Error('Backend timed out')));
    request.on('error', () => {
      // Returned a JSON error only before headers had been sent; an already
      // streaming response was closed instead of receiving a second HTTP response.
      if (!res.headersSent)
        res.status(502).json({
          message:
            'Cannot reach local Spring Boot. Check the terminal running start.ps1 for errors.',
        });
      else res.destroy();
    });
    req.on('aborted', () => request.destroy());
    res.on('close', () => {
      if (!res.writableEnded) request.destroy();
    });
    let bytes = 0;
    const bounded = new Transform({
      transform(chunk, _encoding, callback) {
        bytes += chunk.length;
        if (bytes > requestLimit) {
          if (!res.headersSent) res.set('Connection', 'close').status(413).json(tooLarge);
          request.destroy();
          callback(new Error('Request too large'));
        } else callback(null, chunk);
      },
    });
    bounded.on('error', () => request.destroy());
    req.pipe(bounded).pipe(request);
  };
}

module.exports = { createApiProxy, MAX_REQUEST_BYTES, MAX_PROFILE_REQUEST_BYTES };
