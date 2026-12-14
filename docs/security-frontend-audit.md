# Frontend and public gateway security audit

Review date: December 13, 2026. Branch: `security_audit`. Scope: Express public gateway, React dashboard, landing/authentication pages, browser storage and CSV import/export boundaries. Backend authorization, database queries and service-to-service controls are covered separately. No live user records or production services were attacked.

## Final validation addendum — December 14, 2026

The final source passed **516 frontend tests in a clean Linux Node 24 container**, with zero failures or skips, including production builds. Lint exited successfully with 28 existing warnings; no warnings were suppressed. All six npm advisory scans were repeated on December 14 with zero known advisories. The dated December 13 execution table below is historical, not the final aggregate.

The real Express → Java → FastAPI → PostgreSQL run passed **15 full-stack checks** in a disposable environment and Brave browser profile. It verified stored hostile text, ownership, CSRF, logout replay, migration preservation and all three demo income flows. See `docs/security-full-stack-results.json`, `docs/security-audit-final-results.json` and the final Word report for current scope and release limitations.

Additional corrections preserved bounded profile uploads (6 MB only for profile PUT), request-local CSRF token rotation, HTTP/1.1 Java/Python interoperability and clean-checkout redirect fixtures. Gateway HTTP tests now bind port 0 atomically, preventing races between concurrent test processes, and retain bounded startup diagnostics. Demo sample income is labeled, profile-specific, encrypted and editable without reversing opening balances; deliberately empty/edited ledgers are retained.

## Findings corrected

| Finding | Applied control | Verified evidence |
| --- | --- | --- |
| Gateway lacked an executable-content policy and framing restrictions | Added CSP without inline/eval script permission, `frame-ancestors 'none'`, X-Frame-Options DENY, nosniff, no-referrer, scoped permissions policy and same-origin resource policy. Moved dashboard theme initialization to a bundled same-origin script. Preserved Google's documented identity SDK/frame/connect/style paths and popup compatibility. | HTTP header assertions; Brave execution proved an injected inline script was blocked; public layouts retained theme and motion behavior. |
| Proxy removed Origin without first verifying browser writes | Added Origin comparison and Fetch Metadata cross-site rejection before local coach/proxy handlers. Kept the existing session cookie plus tab-session header pairing. Added Spring CSRF cookie-to-header support for private writes. | Foreign, opaque/null, malformed and cross-site origins returned 403 before reaching a disposable upstream. CSRF header unit checks cover current and malformed cookies. Backend tests verify actual Spring rejection. |
| Local gateway accepted arbitrary Host values and listened on every interface | Defaulted HOST to loopback. Rejected unconfigured hosts, including DNS-rebinding hostnames. Production startup requires explicit canonical HTTPS origins and rejects missing or noncanonical configuration. | Host attack returned 403; startup regressions failed closed for absent, HTTP, credential-bearing and path-bearing origins. |
| Proxy forwarded untrusted network identity and hop headers, with no general body cap | Removed hop-by-hop headers and caller-provided Forwarded/X-Forwarded/X-Original-URL routing metadata. Added a 2 MB declared/chunked body cap, closed oversized connections, rejected unsupported compression and tunneling methods, and bounded header/request lifetimes. | Local HTTP attacks verified sanitized upstream headers; declared and chunked oversized requests returned 413, gzip 415, TRACE 405, ambiguous encoded paths 400. |
| Private API responses could inherit cacheable upstream policy | Applied `Cache-Control: no-store` at the public API boundary and prevented upstream responses from replacing it or the CSP policy. Disabled X-Powered-By. | A fixture upstream deliberately returned a public caching policy; the client still received no-store and no framework fingerprint header. |
| Password recovery had no usable browser completion flow | Added a login-page recovery section that requests a generic email code, validates/compares a new password and completes the reset. Codes/passwords are never placed in browser storage or URLs and are cleared after success/history restoration. No automatic login follows reset. | Frontend flow tests verify generic messaging, endpoint bodies, confirmation failures, Unicode character/byte limits and cleared secrets. Backend tests cover expiry, single use and session revocation. |
| New-account passwords needed a stronger minimum | Added a 12 Unicode-code-point minimum for registration and reset, with a 72 UTF-8 byte maximum compatible with BCrypt. Existing sign-ins remain compatible. | Client validation and landing typecheck passed; backend policy is independently enforced. |
| Unexpected gateway errors could expose development details | Added a bounded final error handler, while preserving detailed information only through reproducible test evidence. | Malformed coach JSON returned 400 without a stack, parser name or node_modules path. |

## Existing controls reviewed

- React renders imported user labels as text. No `dangerouslySetInnerHTML`, `innerHTML`, eval, Function-constructor or document.write sink was found in the scanned application source. A browser test stored `<img src="/security-probe" onerror="globalThis.__securityXss=1">` as a graph label, verified the literal text and absence of an image, and observed no probe request or executed handler.
- CSV import remains local, bounded to 1 MB, 5,000 data rows, 40 columns and 512 characters per cell. Binary controls, malformed quotes, inconsistent columns and nonnumeric/formula amounts are rejected. Spreadsheet formulas are not evaluated.
- CSV export quotes cells and prefixes dangerous string formulas while preserving numeric negatives. Existing regression tests exercise Unicode, quotes, newlines and formula payloads. Scenario import rejects prototype-related setting names.
- Demo budgets use AES-GCM with nonextractable CryptoKey handles persisted in IndexedDB. This does not protect data from arbitrary same-origin JavaScript; CSP and safe rendering are complementary controls.
- Sessions are tab-scoped and paired with a server cookie; restored private browser-history snapshots revalidate the server session before showing data. Browser storage must not be treated as an authorization decision.
- Redirect targets are generated from the actual landing-page allowlist. The hostile encoded-backslash URL returned 400 without Location; `/features.html?from=qa` returned the expected local 301 preserving its query.

## Executed validation

| Command / check | Result | Evidence |
| --- | --- | --- |
| `npm test --prefix frontend` | 508 passed, zero failed | `frontend/build/qa/security-frontend-tests.log` |
| `npm run build --prefix frontend` | Passed landing typecheck/CSS/TS/HTML and dashboard TypeScript/Vite production build | `frontend/build/qa/security-frontend-build.log`; full test suite also rebuilds both applications |
| `npm run lint --prefix frontend/dashboard` | Exit 0; existing React lint warnings remain | `frontend/build/qa/security-frontend-lint.log` |
| Focused security/session/recovery/Google regression tests | 17 passed, zero failed | `frontend/build/qa/security-focused-tests.log` |
| Brave `node frontend/scripts/qa/node-graph-browser-audit.cjs --security` | Passed stored hostile-text rendering, absent image/network/handler execution, enforced inline-script CSP and recovery-form availability | `frontend/build/qa/security-browser.log`; screenshots `security-stored-xss.png`, `security-password-recovery.png` |
| Brave `node frontend/scripts/qa/node-graph-browser-audit.cjs --public-layout` | Passed eight public/auth pages at four widths, heading hierarchy, existing animations, reduced motion and light theme | `frontend/build/qa/security-public-layout.log` |
| `npm audit --omit=dev --json` and `npm audit --json`, gateway/dashboard/landing | Zero known advisories in all six runs | `docs/security-dependency-audit.json` records advisory counts and lockfile hashes; raw reports under `frontend/build/qa/security-npm-*.json` |

The browser harness now applies the real gateway security-header function to its isolated fixture server. It uses synthetic data and disposable profiles; it does not prove live SMTP delivery, OAuth provider configuration or production infrastructure behavior. The 508 count includes functional/build tests, not 508 separate penetration attacks. Broader manual test-script cases remain partial/not run where their full required sequence was not executed.

## Deployment conditions and residual risk

1. Production requires HTTPS termination and canonical `FINAPP_ALLOWED_ORIGINS`. `HOST=0.0.0.0` is an explicit container setting; local startup remains loopback. Render's known single TLS proxy is trusted only when `RENDER=true`. Another hosting proxy requires a deliberate trust configuration before launch. HSTS is applied only to requests Express verifies as secure.
2. Spring/Python services must not be publicly exposed. The public gateway must be the only browser entry point; its Origin checks do not substitute for backend authentication, CSRF or ownership enforcement.
3. Email recovery needs working SMTP credentials and delivery monitoring. Google sign-in needs registered production origins/client configuration. Neither provider's live operation was claimed as tested.
4. Browser plan/holding/history caches and exports may contain financial data readable by the origin or downloaded by the user. Nonextractable demo encryption keys are not an XSS sandbox. Shared-device retention, backups, data deletion and operator access need product policy before general public release.
5. CSP allows inline styles for React/D3 animation attributes, and HTTPS images for current profile-image support. Executable inline scripts and eval remain blocked. A future untrusted stylesheet/image feature should be reviewed before broadening these sources.
6. Rate limits and inference budgets are process-local. Multi-instance deployment needs a shared limiter and monitoring. Internet-scale load, distributed denial of service, a third-party penetration assessment and a hosted staging rehearsal remain release gates.
7. Advisory scans report known issues at scan time. A zero-advisory result and successful hostile-input tests are not a security certification or proof of complete immunity.

## Reference guidance checked

- [OWASP CSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html), Origin/Fetch Metadata/custom-header guidance, accessed December 13, 2026.
- [OWASP HTTP Headers Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html), browser header guidance, accessed December 13, 2026.
- [Google Identity Services setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid#content_security_policy), required CSP sources and popup-compatible COOP guidance, accessed December 13, 2026.
