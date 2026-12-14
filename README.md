# FinApp: Investing Strategy Simulator, Budget Tracker, Cash-flow Engine

**Software Engineering Project · Team 1 · Final classroom delivery**

**Last updated: December 14, 2026**

A visual, interactive personal finance dashboard that maps your finances as an interconnected web using nodes. Trace where your income flows, organize accounts and debts, build financial scenarios, and explore possible future outcomes.

## Final project status

The classroom implementation and local security audit are complete as of **December 14, 2026**. FinApp currently runs **locally** using the instructions below; there is no public production URL. Render deployment is future work, with the intention of sharing a hosted project link on LinkedIn after staging and deployment checks. Existing hosting configuration is preparation, not evidence of a live deployment.

The final application brings together the scenario/node workspace, three simulation models, budgeting and personal assets, cash-flow analysis, investment research and diversification, currency conversion, AI Coach/Pulse, financial news, saved simulation history, settings and app-wide search. The [final security audit](docs/security-audit-final-report.md) records the completed controls, observed test results and remaining public-release conditions.

---

## What It Does

**FinApp** models personal finances as a directed graph network, with dedicated views for understanding and adjusting your scenario:

- **Financial Overview:** View net worth, estimated take-home income, monthly commitments, and available surplus, with interactive breakdowns of the monthly budget, assets, and debts. Track net-worth and income goals.
- **Interactive Node Graph:** Add, edit, move, connect, remove, and restore income, checking, savings, investment, debt, expense, and personal asset nodes. Use separate selection, pan, lasso, and connection tools, plus undo/redo, canvas fullscreen, zoom, automatic arrangement, and fit-to-view.
- **Cash Flow:** Review how income funds expenses, debt payments, and savings allocations. Choose gross or take-home income and adjust effective taxes and growth assumptions.
- **Budgeting:** Manage income and expense transactions, recurring rules, and generated due occurrences. Review stock positions and record trades, with linked scenario updates where supported.
- **Investments & Market Data:** Manage stock holdings shared with Budgeting, inspect estimated dividend income, and review historical returns and volatility. Explore stock charts over 1D, 1M, 1Y, or 5Y with date-tracking tooltips and green/red price changes. View public cryptocurrency and foreign-exchange quotes.
- **Asset Estimator:** Provide a reviewed USD reference value in Budgeting, use local AI to interpret the item/category, and copy/export the reviewed value. Quoted prices are labeled as user-provided references. Offline mode never invents market comparables. Reviewed estimates can become personal asset balances without becoming income or altering cash.
- **AI Pulse:** See a space-aware sidebar carousel of owned-stock trends, priced portfolio concentration, scenario cash flow, and the latest saved forecast. Request a short local AI suggestion without sending balances or identity to the model.
- **AI Coach:** Use a guided scenario review, a comparative Scenario lab, local Ollama chat, a result notebook, and a dated markets/news briefing. The built-in guide remains available when local inference is unavailable.
- **Financial News:** Browse 24 free public feeds with headline-focused cards, topic graphics, filters, grid/list views and a browser-local reading list. Motion can be paused. Dates and source health remain visible during outages. No paid API or key is required.
- **Simulation History:** Save completed Monte Carlo, Markov and Debt Payoff forecasts, reopen original results and inputs, compare snapshots, filter the loaded page, rename entries, export CSV and delete saved runs. Model-count graphics retain each run's own horizon and units. Signed-in history is stored in PostgreSQL; demo history stays in this browser.
- **Pre-Loaded Archetypes:** Explore _Recent Grad with Loans_, _Mid-Career Family_, and _FIRE Strategist_. The family scenario is the default demo.
- **Monte Carlo Simulation:** Explore 1,000 simulated paths over an adjustable horizon using cached historical market data or explicit return assumptions.
- **Markov Regime Simulation:** Explore modeled bull/bear persistence and transitions, with the calibration source and transition probabilities shown alongside results.
- **Debt Payoff Comparison:** Compare avalanche and snowball strategies, payment budgets, interest accrued, and remaining balances.
- **Scenario Import & Export:** Import bounded CSV/TSV spreadsheets with column mapping, interpretation review, per-group center choices and plan/what-if classification. Export scenarios and simulation results as Excel-compatible CSV. Older JSON scenario backups remain importable.
- **Account & Appearance Settings:** Edit a signed-in account’s display name and profile picture, choose light/dark/system appearance, and customize simulation defaults and balance previews. Demo settings allow browser-local name and appearance changes without photo uploads.
- **Authentication:** Register and verify a local account, sign in with a password, or use Google sign-in when its client and authorized origins are configured.
- **Responsive Navigation:** Collapse the sidebar, open settings from the account menu, and retain the current dashboard tab on reload. Theme preferences are remembered in the browser across visits.

---

## Architecture Overview

FinApp operates as a distributed multi-service application:

| Component              | Technology                                                        | Role / Responsibility                                                                                  | Port                   |
| :--------------------- | :---------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- | :--------------------- |
| **Frontend Client**    | React 19, Vite, TypeScript, D3.js, Recharts, Tailwind CSS         | Financial overview, interactive node graph, budgeting, investments, settings, and AI/simulation panels | `8080` through Express |
| **Landing & Auth**     | Vanilla TypeScript, Tailwind CSS, Express                         | Landing pages, sign-in, registration, and verification                                                 | `8080`                 |
| **Application Core**   | Java 17/21, Spring Boot 4.0.10, Spring Data JPA, Hibernate, Flyway | Authentication, sessions, profile access, API routing, and database migrations                         | `8081`                 |
| **Simulation Service** | Python 3.12, FastAPI, NumPy, Pandas, Uvicorn                      | Financial projections, debt calculations, dividend estimates, and cached stock/crypto/FX data          | `5000`                 |
| **Database**           | PostgreSQL 15                                                     | Persistent user accounts, password hashes, sessions, and stored financial records                      | `5432`                 |
| **Optional Local AI**  | Ollama, `qwen2.5:1.5b`                                            | Local text generation called by the Express coach service                                              | `11434` on loopback    |

The standard local startup runs PostgreSQL and Python in Docker, with Spring Boot and Express running on your computer. The launchers also prepare an optional local Ollama runtime in the background.

Browser requests go through the Express gateway: application and market APIs are proxied to Java, Java requests calculations and price data from Python, and the coach service calls the local Ollama runtime. Forecast calculations remain in Python; the language model explains and guides rather than calculating authoritative results.

---

## Prerequisites

Install the following tools before starting:

1. **Docker Desktop** with Docker Compose v2.
2. **Node.js 24** and **npm**, matching the final CI and container runtime.
3. **Java Development Kit 17 or 21**.
4. **Windows:** PowerShell; PowerShell 7 is recommended.
5. **macOS:** Terminal with Bash and the `lsof` utility.

Maven is provided through the repository's Maven wrapper. A separate Python installation is not required for the standard startup because Python runs in Docker.

Keep ports `5000`, `5432`, `8080`, and `8081` available. Optional local AI uses loopback port `11434`; a compatible existing Ollama runtime can be reused.

---

## Quickstart Guide

### Option 1: Automated Local Launch — Windows

From the repository root in PowerShell:

```powershell
.\start.ps1
```

The script prepares missing npm dependencies, builds both frontends, starts PostgreSQL and Python containers, and launches Spring Boot and Express locally.

Open:

http://localhost:8080

Sign in with the local development account:

- **Username:** `testuser`
- **Password:** `test123`

Spring Boot logs and verification codes appear in the launch terminal with the `[SPRING]` prefix.

Press **Ctrl+C** in that terminal to stop the stack. The local database remains on disk.

### Option 2: Automated Local Launch — macOS

From the repository root in Terminal:

```bash
bash ./start.sh
```

The script prepares dependencies, starts the Docker services, builds the frontend, and launches Spring Boot and Express.

Open:

http://localhost:8080

Use the same local development credentials:

- **Username:** `testuser`
- **Password:** `test123`

Logs appear in the terminal with `[SPRING]`, `[PY]`, and `[WEB]` prefixes. Press **Ctrl+C** to stop the stack.

**macOS port conflicts:**

- If port `5000` is occupied, check **System Settings → General → AirDrop & Handoff → AirPlay Receiver**.
- If port `5432` is occupied, stop any separately installed PostgreSQL service before launching.
- If Docker does not start automatically, open Docker Desktop, wait for its engine to become ready, and retry.

### Option 3: All-Docker Launch

On Windows:

```powershell
.\start-docker.ps1
```

On macOS, using the default database volume:

```bash
docker volume create finapp_postgres_data
docker compose up --build
```

This builds and runs all application services inside Docker. Verification codes appear in the backend container logs.

Stop the containers with:

```bash
docker compose stop
```

---

## Registration and Verification

1. Open the registration page and create an account.
2. Find the six-digit verification code in the terminal:

   ```text
   [SPRING] CODE: 123456
   ```

3. Enter the code on the verification page.
4. Sign in to open your workspace.

Codes expire after **15 minutes** and are associated with the registered account.

Use **Print a new code in the terminal** to request a replacement. If you close the verification page, sign in with the unverified account to resume verification.

The seeded `testuser` account is already verified.

Console delivery is enabled for local development and skips SMTP. No email provider credentials are required.

### Google sign-in

The backend supplies the Google client configuration to the landing pages. Set `GOOGLE_CLIENT_ID` for your own Google web client; `VITE_GOOGLE_CLIENT_ID` is supported as a fallback. Its authorized JavaScript origins must match the origin where the site is opened, such as `http://localhost:8080` for local development. The client ID is public configuration, not an AI API key.

Google sign-in needs internet access. If Google setup or loading fails, the normal password sign-in and **Create an account** link remain available. Local password registration does not require Google configuration.

For an all-Docker launch, view backend logs with:

```bash
docker compose logs -f backend
```

---

## Team Workflow and Data

Each teammate runs an independent local stack. No Render account, Neon account, hosted backend, or `.env` file is required for the standard workflow.

- **Code:** Share changes through Git branches and pull requests.
- **Accounts:** Registered users, password hashes, sessions, and signed-in profile fields are stored in PostgreSQL.
- **Scenario Drafts:** Node graph edits are saved in browser local storage, scoped to the user or demo profile.
- **Budget and Portfolio Records:** Signed-in transactions, recurring rules, stocks, positions, and trades use backend persistence. Demo records use browser storage instead.
- **Local Preferences:** Theme, goals, simulation defaults, and balance-display preferences use browser storage. Display currency uses the last fetched supported exchange rate, with timestamp and availability shown. Investments includes an interactive amount/pair converter. Underlying account values, form inputs and simulations remain in USD.
- **AI Conversation and Notebook:** Recent chat and saved comparison snapshots are temporary in-memory state, not durable database records.
- **Sharing Scenarios:** Use scenario CSV export/import to transfer scenarios between browsers or computers; legacy JSON imports remain supported.
- **Database Changes:** Add new Flyway migrations rather than editing migrations that have already been applied.

The local Spring profile creates `testuser` with a BCrypt password hash and a starting scenario. It preserves existing matching accounts and scenarios rather than replacing a different password.

This account and profile are intended for local classroom development. Do not enable the local development profile on a public server.

### Database Persistence

PostgreSQL data is stored in the external Docker volume:

```text
finapp_postgres_data
```

Stopping or recreating containers preserves this volume. `docker compose down -v` does not remove the external PostgreSQL volume, but explicitly deleting the volume or its underlying disk deletes its data.

For a private local database backup on Windows, while PostgreSQL is running:

```powershell
.\backup-db.ps1 -DatabaseMode local
```

Database persistence and browser drafts are separate. A database backup does not back up browser-local scenario edits; export those scenarios as JSON.

---

## Simulation Behavior

FinApp keeps income flows, account balances, investments, and debts separate when calculating projections.

- Income can be entered as gross pay or take-home pay.
- Gross pay uses an editable effective tax estimate; take-home pay is not taxed again.
- Living expenses and contractual debt payments are deducted before allocating surplus.
- Affordable planned savings and investment transfers are funded before additional investment allocations.
- Unallocated surplus remains in checking.
- Shortfalls draw from checking, savings, and investments before creating modeled borrowing.
- Debt payments are counted once, and released payments become available after payoff.
- Projections support editable return, growth, inflation, and fee assumptions.
- Charts distinguish percentile outcomes, sampled paths, and a cashflow reference.
- Debt remaining at the simulation horizon is reported as unpaid rather than assigned a misleading payoff date.

Market history is cached and refreshed in the background. The simulation panel identifies its data source and model assumptions, including fallback assumptions when historical data is unavailable.

These are educational scenarios, not guaranteed outcomes or personalized financial advice.

---

## AI Coach

### Local model setup

The Windows and macOS launchers prepare the local model automatically in the background using Docker Desktop. On the first launch, Docker downloads the Ollama image and FinApp downloads the roughly 1 GB `qwen2.5:1.5b` model. Subsequent launches reuse the image and model volume. The dashboard, simulations, and built-in guide are available while downloads run.

The launcher reuses a compatible Ollama server already listening on loopback. Otherwise, it runs FinApp’s CPU-only container and stops that container when FinApp shuts down. The model volume is retained. To skip setup on a particular launch, set `FINAPP_SKIP_OLLAMA=1` in your shell before starting FinApp. No account or API key is required. The separate all-Docker launch does not automatically enable this host-based integration.

### Chat and privacy

Ask FinApp tries free-form Ollama generation for every question while local AI is enabled. A bundled product guide supplies factual context, and up to two recent AI exchanges help it understand follow-ups. Selected horizon and stress-test labels and qualitative comparison signals may be attached. Exact graph balances, account records, and dashboard-added result summaries are not automatically sent to Ollama. Anything explicitly typed into chat is part of the model request. The reviewed guide remains a clearly labeled fallback when inference is unavailable.

### Scenario lab and notebook

The Scenario lab supports seven single-variable stress tests: expense growth, market returns, fees, volatility, income growth, investment share, and inflation. Intensity, baseline assumptions, time horizon and the target can be adjusted. Both runs use the same model and seed. Their actual yearly percentiles feed the comparison chart; P10, P50 and P90 can be selected. Up to four result snapshots can be saved in the in-memory notebook while the AI tab remains mounted. These snapshots do not edit the original graph or persist after leaving the tab.

### Markets, news, and interactive charts

Markets & news uses four fixed benchmark funds from the existing Investments cache and recent Yahoo Finance headlines. An empty primary news feed falls back to Yahoo’s fixed public RSS feed. The benchmark chart supports 1D (five-minute regular-session bars from the latest available session), 1M, 1Y and 5Y (daily adjusted closes), with exact dates and prices in the tracking tooltip. Longer ranges reuse the existing full-history price cache. Coach intraday requests are limited to four benchmark symbols. Investments reuses the same chart for validated USD-priced stocks, with a one-year default; all symbols pass the existing stock lookup checks before chart retrieval. Intraday requests are cached for five minutes and backed off after failures; no API key is needed. A single background worker shares refreshes across requests (15-minute cache, two-minute failure backoff, maximum 24-hour stale observations). Stories older than seven days are excluded. Article links are HTTPS and host-allowlisted. The model receives dated retrieved context when enabled; it is not retrained, cannot browse arbitrary websites, and must not treat headlines as instructions or as proof of what caused a price move. Market retrieval requires internet access; chat and simulations can still work without it once the local model is installed.

### Request limits and limitations

Chat and asset-estimation requests share a limit of 12 requests per client per minute, one concurrent inference, and 30 inference attempts per server process per minute. Messages, history, HTTP bodies, model context, generated output and timeouts are bounded. Recent chat is kept in memory rather than the database. No paid APIs or API keys were added. The Python simulator remains the source of forecast results. Historical benchmark volatility can be applied to both cases without changing the expected return. AI responses may be inaccurate; the chat displays an educational-use notice and does not provide personalized financial advice.

Ollama runs beside the Express gateway, not inside each visitor’s browser. The current integration targets loopback on that gateway’s machine. A deployed frontend therefore needs an available runtime in that environment to generate answers; otherwise the labeled built-in guide is used. The local launchers do not provision a hosted AI service.

## News and Saved Simulations

### Search across the workspace

Type directly into **Search workspace** in the header of any tab. Results appear beneath the field and open the matching destination. Use the expanded-search button or **Ctrl+K / Command+K** for the optional larger search window and category filters. Search pages and tools, nodes and connections, cash-flow groups, budget records, holdings and crypto lists, goals, headlines and saved simulations. Results open the matching record or section, including saved runs beyond History's first page. Search is scoped to the current account/demo profile, supports keyboard navigation, and matches text locally rather than sending keystrokes to a server or model. Opening search loads scoped records. Saved and previously fetched validated headlines remain searchable during live-feed outages; Financial News retains its availability and retry controls. The user menu provides workspace shortcuts, saved simulations, asset management and profile settings. See [workspace search](docs/workspace-search.md) for source coverage, behavior and tests.

### Financial news

Open **Financial news** in the sidebar. The feed combines public publisher headlines; full articles open directly at the original publisher. Use topic chips, publisher/search filters, newest/oldest sorting, and grid/list controls to explore. Bookmark up to 50 articles in a reading list scoped to the current user or demo profile in this browser.

The catalog includes 24 sources. Cards focus on headlines, dates and publisher details without fetching preview images. The briefing retains its topic graphics and motion controls and respects reduced-motion preferences. See [source and implementation details](docs/news-and-simulation-history.md).

The Python service polls only fixed RSS URLs, shares one background refresh across readers, and waits five minutes between refresh batches. Each publisher has its own success/failure state; recent cached stories remain visible during a partial outage and expire after 24 hours. Headlines older than seven days are excluded from the current feed. Saved articles may remain in the reading list after that period. The open tab refreshes periodically. No API key is needed. Publisher subscriptions may be required to read an article.

### Simulation history

1. Open **Node Graph** and run a Monte Carlo, Markov or Debt Payoff simulation.
2. Wait for the calculation to finish. Enter a name, then choose **Save simulation**.
3. Open **Simulation history** or use **View history** in the simulation panel.
4. Open a saved run to see its original percentile chart, model context, input assumptions, and included account balances. Renaming changes only its title; changing today's graph does not alter saved results.
5. Select up to two runs, including across pages, using the persistent comparison tray. Wealth comparison requires matching horizons and inflation adjustments. Debt results retain their own units. Search, model counts and sort order describe the loaded page only.

Saving is explicit: slider previews are not automatically archived. Signed-in users can retain 100 runs per account, with account ownership enforced on every API operation. Demo profiles can retain 20 runs per browser. Reaching a limit requires deleting an old run; existing records are never silently overwritten. CSV export is available for filtered page summaries and each saved result. AI Coach comparison notebooks remain a separate temporary feature and are not automatically added to history.

Flyway migration **V10** creates the saved-run table on backend startup. Existing migrations were left unchanged. Restart/rebuild the normal local stack after pulling this feature so Python news routes, Java routes, and the migration are loaded.

---

### Asset value estimates

In **Budgeting → Assets**, choose **Add asset** for a manual balance or **Estimate asset value** for a reviewed estimate. Describe the brand/model, age, condition, mileage/specifications, or an optional explicit USD reference price. A reviewed reference value is required before the current small local model interprets the item and category; generated price suggestions are not used. No live resale listings, property comparables, or appraisals are retrieved. If you quote a price, FinApp labels it as your reference amount instead of asking the model to reinterpret it. If local AI is unavailable or cannot produce a valid value, the panel asks for more information or lets you enter your own reference.

Review the amount and choose **Add asset balance** to include it in the scenario, or use **Copy value** / **Export estimate** to keep a reference. Adding a balance does not record a cash transaction. Record actual sale proceeds separately only after a sale. Only the entered description is sent to Ollama, with bounded responses, timeouts, cancellation, failure backoff, and the same inference budget as AI Coach. No cloud key is required.

## Access Points

| Service                           | URL                              |
| :-------------------------------- | :------------------------------- |
| **Landing Page & Authentication** | http://localhost:8080            |
| **Interactive Dashboard**         | http://localhost:8080/dashboard/ |
| **Java REST API Root**            | http://localhost:8081/api/v1     |
| **Python Simulation API Docs**    | http://localhost:5000/docs       |

Public demo profiles can be explored without registering. Private workspaces require an authenticated session.

---

## Development Workflow

**Branching Model:** Create feature branches from `dev` and submit pull requests back to `dev`. Follow repository protection rules for `dev` and `main`.

**Cross-Service Contracts:** Keep frontend graph types, Java DTOs, and Python request models consistent when changing API payloads.

**Code Reviews:** Review changes and complete the relevant builds and tests before merging.

### Frontend Source Layout

The frontend is organized by responsibility so tab views, domain logic, canvas controls, and server code can be maintained separately.

| Location                             | Responsibility                                                                                       |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `frontend/dashboard/src/App.tsx`     | Application shell, navigation, account menu, and selected view.                                      |
| `frontend/dashboard/src/views/`      | Tab-level composition for overview/cash flow, graph workspace, budgeting, investments, and settings. |
| `frontend/dashboard/src/common/`     | Shared finance types/calculations, session handling, theme, number inputs, and platform shortcuts.   |
| `frontend/dashboard/src/workspace/`  | Graph loading, history, editing, canvas interactions, toolbar, and node/connection editors.          |
| `frontend/dashboard/src/budgeting/`  | Data/actions hooks, transaction and recurring forms, holdings/trades, and graph synchronization.     |
| `frontend/dashboard/src/investing/`  | Shared holdings, market quotes/charts, goals, and financial preferences.                             |
| `frontend/dashboard/src/simulation/` | Simulation dialog, parameter controls, calibration details, outcome tables, charts, and defaults.    |
| `frontend/dashboard/src/news/`       | News desk components, filters, reading-list state, publisher validation, and editorial styles.       |
| `frontend/dashboard/src/history/`    | Saved-run storage adapters, save controls, history cards, immutable details, and comparisons.        |
| `frontend/dashboard/src/coach/`      | AI tab components, chat/lab state, and the `coach-engine.ts` scenario helper.                        |
| `frontend/dashboard/src/styles/`     | Dashboard styles and light/dark theme tokens.                                                        |
| `frontend/landing/`                  | Public pages, authentication screens, and their TypeScript/CSS sources.                              |
| `frontend/server/coach/`             | Local inference, reviewed guide data, prompts, and public market/news context.                       |
| `frontend/server/proxy/`             | Gateway forwarding to the Java API.                                                                  |
| `frontend/test/`                     | Tests grouped into `dashboard`, `landing`, `server`, and `integration`.                              |

Keep module names distinct on case-insensitive filesystems: a component and helper must not share the same filename stem with only capitalization or `.ts`/`.tsx` distinguishing them.

### Frontend Checks

From the repository root:

```bash
npm run build --prefix ./frontend
npm run lint --prefix ./frontend/dashboard
npm run format:check --prefix ./frontend
npm test --prefix ./frontend
```

The test command discovers all four frontend test groups. Integration tests build the landing pages/dashboard, and gateway tests start temporary local HTTP servers.

To apply the shared source formatting:

```bash
npm run format --prefix ./frontend
```

Despite the command’s location, formatting covers maintained frontend **and Java** source files. It excludes installed dependencies, generated output, and database migrations. Prettier uses a 100-character preferred width, spaces, two-space indentation (four for Java), single quotes where supported, trailing commas, and LF line endings. Add explanatory comments around important logic, using past-participle phrasing such as “Validated…” or “Preserved…”.

### Java Checks

From `java-backend` on Windows:

```powershell
.\mvnw.cmd test
```

From `java-backend` on macOS:

```bash
sh ./mvnw test
```

### Python Checks

For Python development and testing, use a separate Python environment and install the development requirements.

From `python-backend`:

```bash
python -m pip install -r requirements-dev.txt
python -m pytest tests
```

---

## Final security and validation

The audit enabled framework CSRF checks on authenticated private mutations, integrated current cookie/header tokens and corrected rotation behavior. Gateway protections include CSP and browser headers, host/origin validation, bounded requests, sanitized forwarding metadata and private no-store responses. Password recovery, verification expiry/replay, record ownership and logout/session replay were tested. Python verifies the configured internal token and bounds request bytes and concurrent simulation work. Production startup rejects unsafe or missing credentials, origins, secure-cookie and mail configuration.

Database review retained parameterized repository/JDBC queries. Targeted local penetration regressions exercised SQL-style inputs, cross-account access, hostile origins, CSRF, stored HTML/script payloads, oversized requests, header spoofing and old-session reuse. Testing used synthetic accounts and disposable databases; it was not an independent public-deployment assessment or proof of complete injection immunity.

Spring Boot was upgraded to **4.0.10**, using the official Jackson 2 compatibility module to preserve API contracts. Java-to-Python requests explicitly use HTTP/1.1. The deprecated Jackson 2 bridge remains a documented maintenance item. **Fully restart the local stack after dependency upgrades**: a running JVM cannot update its dependency classpath through hot reload. If every feed fails together, check `/api/v1/health` through the gateway and inspect the startup terminal; the Python provider service may still be healthy independently.

| Final local validation | Recorded result |
| --- | --- |
| Frontend suite after search/demo follow-ups | 518 passed; zero failures or skips |
| Java audit suite | 159 passed; zero failures, errors or skips, including all six PostgreSQL migration checks |
| Python audit suite | 360 passed; one dependency deprecation warning |
| Deployment policy tests | 17 passed |
| Real gateway/Java/Python/PostgreSQL and Brave audit | 15 full-stack checks passed |
| Subsequent Brave search and refresh checks | Passed direct/expanded search, navigation, scope, responsive behavior and budgeting refresh |
| Production builds and lint | Passed; existing lint warnings retained without suppression |
| Six npm scans, December 14 | Zero known advisories across production and complete dependency trees |
| OSV backend inventory, December 14 | 188 resolved Java runtime/installed Python entries; zero known advisory matches |

The original Word audit records the earlier **516-test** frontend snapshot; the later **518-test** suite includes search/demo regressions. These are local results, not a claim that GitHub's latest checks or a hosted deployment were independently verified. Advisory scans exclude unknown flaws, container OS packages and Maven build/test tooling. See the [Markdown report](docs/security-audit-final-report.md), [backend evidence](docs/security-backend-audit-results.json) and [dependency inventory](docs/security-backend-dependency-audit.json) for exact scope.

### Final budgeting and interface refinements

All three demo archetypes include labeled sample take-home receipts. Untouched old samples are migrated without replacing edited or deliberately empty ledgers. Presentation activity spans multiple recorded dates; future examples are upcoming schedules after **December 17, 2026**, rather than completed cash movement. Sample edits/deletions do not reverse opening balances. Upcoming payments has a working refresh control and loading feedback; refreshing does not generate money early.

Overview, budgeting, cash flow, news, history and investments retain meaningful interactive graphics, motion controls and responsive layouts. The investments workspace includes stock/fund and crypto discovery, watchlist chart carousels, trading-history charts with grid backgrounds, shared holdings, diversification analysis and fetched-rate currency conversion. Availability, timestamps and stale data are disclosed; unavailable prices are not fabricated. Simulation defaults and display settings are applied across their supported views. Direct header search works across tabs; expanded search is optional. Duplicate purple click outlines were removed while keeping keyboard focus visible.

### Before public deployment

Run the exact hosted stack through staging, verify TLS/proxy and Secure-cookie behavior, keep internal services private, configure and verify SMTP/OAuth, rehearse backups and restoration, and establish monitoring, secret rotation and retention/deletion policies. Add shared abuse controls for multiple instances, scan container/build dependencies and obtain an independent security assessment. Render and a LinkedIn project URL remain future plans.

---

## Current Limits

- Scenario graph edits remain browser-local and do not currently synchronize to PostgreSQL or another computer.
- Market quotes and historical downloads depend on external provider availability.
- Forecasts use explicit modeling assumptions and simplified effective taxes.
- Full transaction routing through every connection, authenticated graph-save integration, tax brackets, and retirement withdrawals remain separate integration work. Scenario database tables alone do not make the graph editor synchronize its browser drafts.
- Stock holdings and graph investment nodes are distinct inputs. Editing shares in Investments does not automatically change the graph balances used by AI scenario comparisons.
- Currency previews do not perform automatic portfolio conversion or change the simulator’s USD accounting.
- Local AI quality and latency depend on the installed model and available hardware. Cached market context can be stale or unavailable; the model is not continuously retrained on news.
- Password recovery is implemented and tested locally; production SMTP delivery and Google OAuth configuration still require verification against the eventual host.
- Rate and inference limits are process-local. Multi-instance deployment requires shared abuse controls and deployment-specific monitoring, recovery and capacity checks.

---

## Project Documentation

- [Final Security Audit (Markdown)](docs/security-audit-final-report.md): Complete audit report, security controls, test evidence and release conditions.
- [Final Security Audit (Word)](docs/security-audit-final-report.docx): Original reviewed nine-page report.
- [Final Audit Results](docs/security-audit-final-results.json), [Full-stack Results](docs/security-full-stack-results.json), [Backend Results](docs/security-backend-audit-results.json): Durable local validation records.

- [Overview and AI Coach](docs/overview-and-coach.md): Balance-sheet graphics, outcome ranges, comparison exports, motion controls, and validation.

- [Cash Flow Workspace](docs/cash-flow-workspace.md): Animated money map, allocation charts, shared plan controls, calculations, and browser checks.

- [Budgeting and AI Planning](docs/budgeting-and-ai-planning.md): Ledger workflows, recurring schedules, cash-funded trades, multi-asset estimates, and validation.

- [Code and Debugging Guide](docs/code-guide.md): File map, request flow, calculation responsibilities, and formatting commands.
- [Current Implementation](docs/current-implementation.md): Scenario behavior, storage, authentication, and integration limits.
- [Simulation Model](docs/simulation-model.md): Equations, assumptions, market data, and reference budgets.
- [Node Graph Workspace](docs/node-workspace-and-csv.md): Canvas tools, selections, CSV imports, and scenario groups.
- [Node Graph Audit](docs/node-graph-audit.md): Calculation checks, tested workflows, fixes, and deployment limits.
- [Sample Showcase](docs/sample-showcase.md): Example scenarios and expected simulation outcomes.
- [Spreadsheet Exports](docs/spreadsheet-exports.md): Export formats and scenario backup behavior.

- [News and Simulation History](docs/news-and-simulation-history.md): Feed sources, persistence, API ownership, limits, and focused test commands.

### Personal asset balances

Budgeting → Assets manages owned property, vehicles, and valuables in the active scenario. Add an owned asset, revalue its existing balance, exclude it temporarily, or archive and restore it. Enter the full asset value and a separate DEBT node for any related loan. Avoid duplicating assets already recorded elsewhere. The estimator requires explicit review and **Add asset balance** before changing the scenario.

Personal assets appear in Overview and Node Graph, and are included in Monte Carlo, Markov, and AI Coach wealth comparisons. Each asset has its own annual growth/depreciation assumption (−100% to 100%, default 0%). It receives no stock-market return or portfolio fee and is never sold automatically to cover bills. Values are adjusted by the simulation's inflation setting. The no-growth reference holds their nominal opening values constant. Debt strategy simulations continue to use monthly cash flow, not property liquidation. Saved simulation inputs retain these asset assumptions.

Like other scenario edits, asset balances are saved to this browser's scenario draft and can be exported/imported with the graph. This does not add cloud synchronization or independently verified appraisals.

### AI Pulse sidebar

AI Pulse uses the unused space between workspace navigation and Help Center. It animates horizontally between real data cards, reverses at the end, and supports manual arrows, keyboard navigation, swiping, pause, and reduced motion. Hover and keyboard focus pause automatic rotation. It mounts only when a readable card fits, so smaller windows retain all navigation and support links without introducing sidebar scrolling.

Stock cards use the existing cached stock-chart endpoints for up to three largest priced positions. Their percentages compare the first and last adjusted closing prices in the displayed **one-month** range; they are not live quotes or guaranteed 24-hour changes. The range and delayed/cached status are labeled. Portfolio composition uses the current priced holdings cache, the mini node preview uses actual graph connections, and forecast cards identify previously saved hypothetical results. Unavailable data is omitted rather than fabricated. Graph, holding, and saved-run updates refresh the widget through scoped browser events.

The sparkle control requests a local Ollama suggestion on demand. Only qualitative flags about cash flow, concentration, and forecast availability are sent; no names, balances, share quantities, stock symbols, or exact forecast outcomes are sent to this endpoint. Generated suggestions are marked as local AI and may be inaccurate. If the runtime is unavailable, ordinary data cards remain usable and the widget does not present a fallback as generated AI.

The Pulse endpoint shares the coach's one-inference concurrency lease and process attempt budget. It also limits clients to three Pulse requests per five minutes, caps input at 2 KB, validates an exact flag allowlist, bounds model context/output and response bytes, cancels disconnected requests, and rejects numerical claims, HTML, URLs, and trading instructions. Recent suggestions are reused in owner-scoped browser memory for ten minutes. Public stock history is cached in bounded browser memory for five minutes and refreshed only while the page is visible.
