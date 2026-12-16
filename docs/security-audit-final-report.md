# FinApp Security Audit

**Final report for the security_audit branch**

December 14, 2026

> Markdown edition of the final Word report, dated December 14, 2026. The original audit results below retain their recorded scope. Subsequent search/demo follow-ups brought the frontend suite to **518 passing tests**; later production builds and Brave search/refresh checks passed. The project owner subsequently committed and pushed the audit changes. GitHub status on that pushed revision was not independently verified here.

[Original Word report](security-audit-final-report.docx) and [final audit evidence](security-audit-final-results.json).

## Audit conclusion

The security_audit branch has been hardened and its observed test failures corrected. The final local checks passed across the frontend, Java backend, Python backend and deployment configuration. A real service integration run also verified authentication, ownership restrictions, hostile input handling, browser rendering and the three demo budgets.

This is a completed local engineering audit, not approval for an immediate public launch. FinApp still runs locally. Hosted TLS, external authentication and email delivery, operational recovery and distributed abuse controls require deployment-specific verification.

## Verified results

| Validation | Final result |
| --- | --- |
| Frontend in clean Linux, Node 24 | 516 passed; zero failures or skips |
| Java, including PostgreSQL migration tests | 159 passed; zero failures, errors or skips |
| Python application suite | 360 passed; one dependency deprecation warning |
| Deployment environment policy | 17 passed |
| Real service and Brave browser checks | 15 passed |
| Frontend dependency audits | Zero known advisories in six npm audit runs |
| Resolved Java and installed Python inventory | 188 entries checked; zero OSV advisory matches |
| Frontend lint and production builds | Lint exit 0; existing warnings retained; builds passed |

Test totals include functional and build regressions. They are not counts of independent penetration attacks. Dependency results cover known advisories at scan time and exclude unknown flaws, operating-system images and Maven build/test tooling.

Repository: clampett/finapp. The original report covered audit work and working-tree corrections after commit `299930f`. The project owner subsequently committed and pushed the completed changes as `cc0dccf` (Hardened app security, fixed demo budgets, and improved workspace search). This Markdown edition preserves the original test snapshot and records the later frontend follow-ups above.

## 1. Scope and test boundaries

The audit covered the public Express gateway, React dashboard and landing pages, Spring authentication and financial APIs, PostgreSQL persistence and migrations, FastAPI simulation boundaries, browser storage, dependency versions, containers and deployment startup checks. The review included the application features affected by the security changes, rather than changing their financial behavior to make tests pass.

### Method

Source review was combined with unit tests, HTTP boundary tests, dependency advisory queries and a full-stack run. Java used H2 for ordinary tests and a separate disposable PostgreSQL 15 database for the six migration checks. The full-stack harness used a uniquely owned PostgreSQL tmpfs container, actual gateway and backend processes, synthetic accounts and a disposable Brave profile.

The integration run used fixed synthetic stock prices, disabled external provider warm-up and intercepted optional browser market/coach calls as unavailable. No real customer records, public sites or production services were attacked. Disposable resources were removed after testing; existing application containers were left in place.

### Trust boundaries

- Browser to gateway. Untrusted input passes host, origin, content, size and method checks. Private responses are not cacheable.

- Gateway to Java. Proxy targets come from server configuration. Browser-supplied forwarding metadata is removed. Java independently verifies authentication, ownership, CSRF and request limits.

- Java to Python. A configured internal token is sent only to the expected Python authority. Python checks it before processing and bounds request size and concurrent simulation work.

- Application to database. User values are passed through repository methods or bound query parameters. Record ownership is enforced separately from query safety.

- Browser to local storage. Demo, user and profile scopes are separated. Demo budget encryption protects stored bytes but does not make same-origin JavaScript trustworthy.

### What the result does not establish

The work is not an independent third-party penetration test, a compliance certification, an exhaustive proof of SQL injection immunity, or a claim that every feature and infrastructure condition has been tested. The release conditions in section 7 remain applicable.

## 2. Public gateway and browser controls

- Executable content policy added. The gateway now supplies a Content Security Policy that blocks executable inline scripts and eval. Dashboard theme initialization was moved to a same-origin script. Required Google Identity Services endpoints remain explicitly allowed.

- Browser isolation headers added. Responses include framing restrictions, nosniff, no-referrer, a restricted permissions policy and same-origin resource policy. API responses use no-store, and an upstream cannot replace that private cache policy. The framework fingerprint header is disabled.

- Host and origin validation added. Local startup binds to loopback by default. Unconfigured hosts are rejected to reduce DNS-rebinding exposure. Browser writes with a foreign, opaque or malformed Origin, or cross-site Fetch Metadata, are rejected before proxy forwarding. Production requires canonical HTTPS origins.

- Proxy forwarding restricted. The upstream origin is validated at startup. Hop-by-hop headers and caller-controlled Forwarded, X-Forwarded and routing metadata are removed. Ambiguous encoded paths, tunneling methods and unsupported compressed request bodies are rejected.

- Request budgets added. The general API proxy limit is 2 MB, counting both declared and streamed bytes. Only PUT /api/v1/users/me permits 6 MB so the existing 3 MB binary photo can fit after base64 expansion. Other routes and methods retain the smaller bound. Header, request and idle lifetimes are bounded.

- Error and transport behavior hardened. Unexpected public errors return bounded messages rather than development stacks. HSTS is emitted only when Express verifies secure transport. The configured Render proxy is treated deliberately rather than trusting arbitrary forwarding headers.

### Evidence

Gateway tests exercised hostile origins, Host rebinding, oversized declared and chunked bodies, compressed bodies, proxy-header spoofing and unsafe redirects. A legitimate allowlisted redirect still returned 301 with its query preserved. The real browser displayed a stored HTML payload literally, with no injected image, event handler, network request or dialog.

Earlier browser checks also confirmed that an injected inline script was blocked by the real CSP and that public layouts, themes, animations and reduced-motion behavior remained available. Inline styles remain allowed for existing React/D3 rendering; this is a documented compatibility trade-off, not permission for executable inline scripts.

Primary implementation: frontend/server/security/gateway-security.js; frontend/server/proxy/api-proxy.js; frontend/express.js. Tests: frontend/test/server and frontend/scripts/qa/security-full-stack-audit.cjs.

## 3. Authentication, sessions and CSRF

Framework CSRF protection, previously disabled for development, is now enabled for authenticated state-changing private API requests. Public JSON authentication routes and stateless simulation computation remain explicit exceptions; origin, content, validation and rate protections still apply to those routes.

- Cookie-to-header validation integrated. The browser reads the current XSRF-TOKEN cookie for private writes. Spring issues an explicit SameSite=Strict token cookie, with Secure enabled in production. The CSRF cookie is intentionally readable by JavaScript; the authentication cookie remains separate.

- Token rotation corrected. A real integration test exposed a request-local rotation problem that rejected legitimate updates after sign-in. The repository now remembers the current or removed token within that request. Regression tests cover clearing, loading and replacing tokens.

- Denial responses corrected. Internal error dispatches preserve the original failure rather than masking a CSRF denial as a new 401 sign-in failure. A direct request to an otherwise private error route is not made public. Missing-CSRF and foreign-origin writes were rejected without changing saved records.

- Session boundaries retained. Private requests require the validated server session cookie and tab-session header pair. Cookie-only reads, missing-tab writes and another account’s record identifiers were rejected. Logout revoked the old pair; reopening a private dashboard or browser history did not restore private ledger data.

- Password and recovery behavior hardened. New registrations and password resets require at least 12 Unicode code points and no more than 72 UTF-8 bytes, compatible with BCrypt. Existing sign-ins remain compatible. Recovery uses generic request messaging; reset codes expire, are single-use and invalidate sessions on successful reset.

- Verification and abuse limits checked. Verification is account-scoped; resending invalidates earlier codes and consumed-code replay is rejected. Java applies bounded per-identity and socket-peer authentication limits without trusting forged client IP headers. The public gateway separately limits requests and expensive AI work.

### Evidence and limitations

The full-stack run registered two synthetic accounts, denied an unverified login, replaced and consumed verification codes, signed in and performed permitted mutations. Negative tests rejected three SQL-style username payloads and cross-account access. Password-reset expiration, reuse and session revocation are covered by application tests. Live SMTP delivery and Google OAuth provider setup were not exercised.

Primary implementation: SecurityConfig, StrictCookieCsrfTokenRepository, ApiRequestSecurityFilter and AuthController in java-backend; frontend/dashboard/src/common/session.ts and landing password-reset.ts.

## 4. Database, imports and stored data

### SQL injection and ownership

The database review retained parameterized repository and JDBC access rather than constructing SQL from user-supplied values. New regression coverage exercises authentication input and literal financial descriptions. Query safety and ownership checks are tested as distinct controls: a harmlessly stored description must not permit access to another user’s record.

In PostgreSQL, apostrophes and SQL-operator text were saved literally. Existing financial tables and rows remained intact. A second account could not read or edit the first account’s transaction or read its private graph; the first account’s ledger was unchanged after the denied requests. These are observed results for the exercised paths, not proof that every possible injection payload is harmless.

### CSV and scenario boundaries reviewed

Existing CSV import stays local and bounded: 1 MB, 5,000 data rows, 40 columns and 512 characters per cell. Malformed quoting, inconsistent columns, binary controls and invalid or formula amounts are rejected. Spreadsheet formulas are never executed. Export escapes cells and protects dangerous formula strings while preserving numeric negative values. Scenario parsing rejects invalid settings and prototype-related property names.

### Demo encryption and recovery reviewed

Demo budgets use AES-GCM with nonextractable CryptoKey handles stored through IndexedDB. The implementation does not serialize raw key bytes into localStorage. If a recovery key is missing, an encrypted orphan is preserved before reopening sample records. Readable keys, changed copies and authenticated account records are not silently discarded through that demo recovery path.

This is local storage protection, not a defense against arbitrary JavaScript running on the same origin or a compromised device. Scenario, portfolio and history caches and downloaded CSV files can contain financial information. Shared-device retention, export handling and account/data deletion need an operational policy before general public use.

### Migration and financial consistency

Fresh PostgreSQL applied V1 through V14 and repeated startup without changing the seeded 3 users, 19 nodes and 16 edges. A separate V6 database upgraded through V14 with those counts preserved and three default scenarios created. Persisted income and expense edits reconciled exactly; a recurring occurrence generated once and produced no duplicate on repeat. Independent stock lots remained separate through a partial sale.

Evidence: SqlInjectionBoundaryTest, BudgetingMigrationTest, the CSV/security frontend tests, docs/security-full-stack-results.json and the existing budget-crypto/demo-key-store implementations.

## 5. Backend, dependencies and deployment

- Python request boundary added. The ASGI middleware verifies the internal service token using a constant-time comparison, limits request bodies to 3 MB including chunked transfers, and bounds simultaneous simulation requests to two per process. Production refuses a missing or short internal token. Validation responses omit submitted input values and do not expose tracebacks.

- Service interoperability corrected. The dependency upgrade exposed an HTTP/2 cleartext upgrade incompatibility with the Python server that lost request bodies. Java now explicitly uses HTTP/1.1 with a 3-second connect timeout and 12-second read timeout. A real HTTP server test checks the protocol, complete JSON body and authority-scoped internal token.

- JSON and server limits retained. Java bounds request bytes, JSON parser work and server connections/threads. Authentication requests have tighter budgets. The existing client DTO contract was preserved during the framework upgrade using the official Jackson 2 compatibility module.

- Dependencies updated and checked. The final Java application uses Spring Boot 4.0.10 and resolved Spring Framework 7.0.11, alongside patched dependency versions. Python requirements were updated. The final OSV query checked 188 resolved Java compile/runtime and installed Python environment entries, including Python development tools, with zero known matches. Six npm scans likewise returned zero known advisories.

- Production startup made fail-closed. The Java production profile and hosted supervisor require explicit database, SMTP, HTTPS-origin and internal-token settings, secure cookies and disabled classroom/local seed settings. Missing or unsafe configuration is rejected rather than silently using development defaults.

- Container boundaries tightened. Build contexts exclude environment files, virtual environments, caches and backups. The frontend container uses a staged build, Node 24 runtime parity and a nonroot runtime user. Compose service bindings default to loopback. Production hosting configuration requires explicit secrets.

### Compatibility and remaining maintenance

The Jackson 2 bridge is intentionally retained to preserve existing request/response behavior, but it is deprecated and needs a planned future migration. OSV coverage here excludes Maven build/test dependencies and container operating-system packages. A clean advisory scan is time-limited evidence; dependencies must continue to be monitored.

Source guidance: Spring’s published advisory documents the affected Framework 6 line and open-source Framework 7 remediation. Deployment policy is covered by 17 automated tests; no public Render deployment was completed.

## 6. Regressions corrected and demo income

| Observed problem | Correction and validation |
| --- | --- |
| Clean CI redirect test used absent build output | Isolated its static fixture; retained valid and unsafe redirect assertions. |
| Concurrent gateway test startup could collide on ports | Bound OS-assigned port 0 atomically and reported the actual listener; retained startup diagnostics and security assertions. |
| Java CSRF cookie assertion and valid-write failures | Serialized Strict attributes explicitly and corrected request-local token rotation. |
| H2 failed on PostgreSQL enum persistence | Added a test-only named-enum mapping and kept the fixture connection alive; production enum behavior unchanged. |
| Photo uploads exceeded the general proxy limit | Added the bounded 6 MB profile PUT allowance; negative size/method tests retained. |
| Python simulation body lost after Java upgrade | Forced HTTP/1.1; real wire and full-stack calculations passed. |

### Zero recorded income across demo archetypes

The old starter ledger contained five expenses and no income. New demo ledgers now include labeled illustrative take-home receipts derived from the active plan’s income streams, recurrence frequency and estimated tax assumptions. What-if, disabled and archived streams are excluded. The receipt is a sample record, not a bank transaction or an automatically changing forecast.

| Archetype | Default sample monthly income, USD |
| --- | --- |
| Recent Grad with Loans | $3,666.66 |
| Mid-Career Family | $9,000.00 |
| FIRE Strategist | $6,533.34 |

An untouched old expense-only sample is upgraded once. Edited, additional and deliberately empty ledgers are preserved; a scoped marker prevents a deleted sample income from being recreated. Budgeting, the overview snapshot and workspace search share the same resolution logic. Illustrative records are marked separately so editing or deleting them does not reverse cash that was never applied to opening balances.

All three demos passed real browser checks for their initial amount, encrypted reload, an edit to $1,234, deletion and reload after deletion, with graph opening balances unchanged. Seven focused regression tests also cover the three archetypes, legacy migration, idempotence, custom ledgers, recurrence, alternate groups and connected cash accounts.

## 7. Release conditions and residual risks

The local audit is complete within the stated scope. Before accepting real public users, the following checks remain release conditions. They are not represented as completed by this report.

- Hosted staging. Exercise the exact gateway, private backends, database, domain, proxy and TLS configuration. Verify Secure cookies, HSTS, same-origin behavior and frontend navigation through the actual host. Render remains a deployment plan, not a completed public deployment.

- Provider configuration. Verify SMTP delivery, verification and password recovery end to end, plus Google OAuth client IDs and approved origins. Protect and rotate production credentials through the hosting secret store.

- Network and database access. Keep Java, Python, model runtime and database endpoints private. Use a dedicated least-privilege database role and encrypted transport. Validate firewall and database access rules against the deployed topology.

- Abuse and availability. Current rate and inference limits are process-local. Multi-instance deployment needs shared limits and coordinated compute budgets. Test realistic load, upstream outages and capacity before promising service availability.

- Operations and recovery. Rehearse backup restoration, incident response, log access, data retention/deletion and monitoring. Confirm exports and local caches meet the intended privacy policy and shared-device expectations.

- Continuous verification. Push the reviewed final commit and run GitHub’s frontend, Java, Python and CodeQL checks on that exact revision. Existing failed runs describe earlier code; local success does not retroactively make those runs green. Continue dependency and container scanning.

- Independent assurance. A separate security review or penetration assessment should challenge the deployed system before high-assurance use. This audit cannot establish the absence of undiscovered vulnerabilities or compliance with a regulated financial standard.

### Warnings retained

Frontend lint exited successfully with 28 existing warnings, primarily React effect-state warnings; these were not suppressed to obtain a pass. Python emitted one dependency deprecation warning. The Jackson 2 bridge is a documented compatibility debt. These are distinct from the passing security and functional assertions.

Production readiness depends on these deployment and operational checks as well as code. No final release approval, public-host availability, live-provider verification or external certification is asserted.

## 8. Evidence and reproduction

The durable evidence below is stored directly under docs. Private process logs, temporary browser profiles and intermediate render files remain outside the report under the ignored local QA build directory. No account passwords, verification codes or internal service tokens are included in the published evidence.

| Evidence file under docs | Purpose |
| --- | --- |
| security-audit-final-results.json | Final aggregate results, scope and limitations. |
| security-full-stack-results.json | All 15 real service/browser checks and tested JAR hash. |
| security-backend-audit-results.json | 159 Java / 360 Python results and reproduction settings. |
| security-backend-dependency-audit.json | Full 188-entry Maven/Python advisory inventory. |
| security-dependency-audit.json | Six npm audit summaries and lockfile SHA-256 values. |
| security-frontend-audit.md | Detailed frontend review, historical checks and final addendum. |

### Reproduction entry points

Run npm test --prefix frontend for the complete frontend suite and npm run lint --prefix frontend/dashboard for lint. Run Python’s pytest suite from python-backend and python -m pytest deploy/tests -q from the repository root. Build the Java JAR and use the Java command and FINAPP_TEST_DATABASE_* settings recorded in security-backend-audit-results.json; provide only a disposable PostgreSQL database for migration tests.

The full-stack runner is frontend/scripts/qa/security-full-stack-audit.cjs. It requires Docker, Java, the local Python environment, built frontend assets and Brave (or AUDIT_BROWSER). It creates and removes its own isolated database. It must not be pointed at live customer data. AUDIT_JAVA_JAR can select a JAR inside this checkout for a dependency trial.

Tested application JAR SHA-256: 7fdfac5c1534a5324fe08f083206a41bc435b0f60f7cdcfacd0348c0d6c3d3d8

### Reference guidance

[OWASP SQL Injection Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)

[OWASP Cross-Site Request Forgery Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)

[Spring Framework advisory CVE-2026-59281](https://spring.io/security/cve-2026-59281/)

References checked December 14, 2026. OWASP guidance informed the parameterized-query and layered request-origin/token review; it is not an OWASP certification of FinApp.

