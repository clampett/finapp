# Financial news and saved simulation runs

Updated: 12/07/2026. User stories 23 and 26.

## User journeys

**News:** Open Financial News for a visual briefing, topic-count chart, source-health panel, and headline-focused cards. Filter by topic/publisher, search, order, switch list/grid, or save a reading list. Open headlines at their original publishers. The reading list stores public article metadata in browser storage, scoped to the account or selected demo profile. Full articles and publisher photographs are not copied into FinApp. Motion can be paused; system reduced-motion preferences are honored.

**History:** Run Monte Carlo, Markov, or Debt Payoff in Node Graph, wait for completion, and choose **Save simulation**. Simulation History shows library capacity, model counts and horizon ranges for the loaded page, and each run's actual saved outcomes. Search, model filters, and ordering explicitly apply to the loaded page, not all pages. Page export downloads filtered summaries as CSV. Open a run for original charts, assumptions, model context, included balances, and full result CSV. Select up to two runs, including across pages; the comparison tray retains their names. Wealth comparisons require matching horizons/inflation rates and align values by forecast year. Debt results retain their own units. Renaming changes only the title. Deletion requires confirmation. No charts average unrelated simulations or invent historical observations.

Saving is deliberate, not automatic on every slider preview. AI Coach's temporary comparison notebook remains separate. Saved results are never recalculated against today's market data when opened.

## Source map

| Area                                                              | Location                                                                               |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| News desk UI, filters, reading list, publisher checks             | `frontend/dashboard/src/news/`                                                         |
| Saved-run adapters, controls, history cards, details, comparisons | `frontend/dashboard/src/history/`                                                      |
| Shared line icons                                                 | `frontend/dashboard/src/common/FeatureIcon.tsx`                                        |
| Fixed RSS definitions and normalization                           | `python-backend/app/news_sources.py`                                                   |
| Background cache and source health                                | `python-backend/app/news_service.py`                                                   |
| Fixed publisher catalog (service build contexts; parity tested)   | `python-backend/app/news_catalog.json`, `frontend/server/coach/data/news-sources.json` |
| News HTTP route                                                   | `python-backend/app/routers/news.py`                                                   |
| News forwarding                                                   | Java `MarketController.news()`                                                         |
| Account-scoped history API                                        | Java `SimulationRunController` / `SimulationRunService`                                |
| Durable storage                                                   | `V10__Saved_simulation_runs.sql`                                                       |

## Public feed contracts

- [Yahoo Finance](https://feeds.finance.yahoo.com/rss/2.0/headline?s=SPY&region=US&lang=en-US)
- [CNBC](https://www.cnbc.com/id/100003114/device/rss/rss.html)
- [BBC Business](https://feeds.bbci.co.uk/news/business/rss.xml)
- [Federal Reserve press releases](https://www.federalreserve.gov/feeds/press_all.xml)

Added 20 free public feeds: NPR Business, Guardian Business, ABC News Business, Deutsche Welle Business, MarketWatch, Investing.com, The Conversation Business, TechCrunch, Ars Technica, the Bureau of Economic Analysis, Euronews Business, European Central Bank, Bank for International Settlements, Bank of England, Bank of Canada, Reserve Bank of Australia, SEC, Financial Conduct Authority, France 24 Business & Tech, and PBS NewsHour Economy. Exact URLs and allowed article hosts are maintained in the catalogs above. No paid news API, subscription, API key, or new paid dependency is required by FinApp. Some publishers may restrict individual linked articles; free feed access does not grant republication rights to their content.

`GET /api/v1/market/news` is public and forwards to Python `GET /api/news`. It returns articles, publisher health, the last successful refresh time, and pending/partial status. Category labels come from headline keywords; they are not sentiment predictions. Source feeds may be delayed, incomplete, or unavailable, and publishers may require subscriptions.

One shared refresh downloads fixed feeds with at most four concurrent requests, normally once per five minutes per process. Total outages back off from 10 seconds to five minutes. Each fetch has a six-second timeout and a 512 KB response limit. RSS 2, RSS 1/RDF and Atom are supported. Redirects, XML entity/DOCTYPE declarations, non-HTTPS article links, unexpected destination hosts, timestamps more than five minutes in the future, and headlines older than seven days are rejected. HTML is removed; only headlines, links, dates, and attribution are retained. Cached publisher data expires after 24 hours. The response is capped at 240 deduplicated headlines, reserving room for quieter sources before filling remaining slots by recency. Outages are reported without inventing headlines. Local development must retain certificate validation; a machine trust-store error is surfaced as a source outage.

## Headline-focused cards

News cards show publisher headlines, topic labels, publication dates and direct source links. Preview photos, fallback illustrations, photo controls and background image lookups have been removed. No image service or image metadata cache is used. The briefing retains its topic-count chart, animated interface graphics, source-health panel and motion controls.

## Private history contracts

All `/api/v1/simulation-runs` operations require the existing cookie plus matching tab session header. Ownership comes from the validated principal; client-supplied user IDs cannot select another account.

| Method | Route                             | Behavior                                                                |
| ------ | --------------------------------- | ----------------------------------------------------------------------- |
| GET    | `/simulation-runs?page=0&size=12` | Paginated summaries; maximum page size 25.                              |
| POST   | `/simulation-runs`                | Save title, model kind, original input JSON, and completed result JSON. |
| GET    | `/simulation-runs/{id}`           | Read one owner's immutable snapshot.                                    |
| PATCH  | `/simulation-runs/{id}`           | Rename only.                                                            |
| DELETE | `/simulation-runs/{id}`           | Remove only the owner's record.                                         |

Signed-in accounts retain up to 100 runs. The save transaction locks the owner row before checking the quota. Inputs are limited to 256 KB and results to 512 KB. Only completed model-version-3 results are accepted: Monte Carlo/Markov require matching inputs, complete sequential yearly points and finite ordered percentiles; Debt Payoff requires a validated monthly snapshot and matching selected-strategy summary. SQL values are parameterized. Every read/update/delete includes the owner predicate. Account deletion cascades to its runs. Versioned snapshots use `simulation_run_snapshots`; the earlier `simulation_runs` table and legacy records are preserved unchanged.

Demo profiles use a separate browser-only adapter capped at 20 runs, with explicit storage/quota errors. Private API failures never fall back to demo history. Demo rows and reading-list entries are validated before use. Reaching either quota does not silently discard earlier records.

## Verification

From the repository root:

```bash
npm test --prefix frontend
npm run build --prefix frontend/dashboard
npm run lint --prefix frontend/dashboard
npm run format:check --prefix frontend
```

From `python-backend`:

```bash
python -m pytest tests/test_news.py
```

From `java-backend` on Windows:

```powershell
.\mvnw.cmd "-Dtest=SimulationRunServiceTest,SimulationRunSecurityTest,MarketControllerTest" test
```

Automated checks cover the actual migration, ownership, authentication, quota enforcement, SQL-injection-like title input, malformed/oversized results, cache expiry, shared refreshes, partial publisher failures, unsafe links, demo persistence, immutable inputs, browser storage errors, and private-session failures. Browser smoke checks also cover reading-list/filter controls, themes, mobile overflow, saving completed simulations, reload persistence, and reopening charts. Test fixtures are explicitly hypothetical; no fixture headlines are shown to production users.

Redesign checks: `node frontend/scripts/qa/node-graph-browser-audit.cjs --news-history-design` exercises 24 sources, reading-list persistence, page CSV, comparison limits/cross-page selection, compatible/incompatible horizons, rename/delete/cancel, empty states, motion and reduced motion, light/dark themes and widths 320/390/768/1024. Set `AUDIT_BROWSER` to the Brave executable to check Brave specifically. `--live-news` checks the actual running localhost service and image-free news cards; it needs the full stack running. Feed availability is external and can change.

Replaced the archive orbit with a gently highlighted stack of actual saved runs from the current page, showing each title, model and horizon. Kept empty states explicit and preserved pause/reduced-motion behavior. Result amounts and chart labels follow the current profile's display currency; stored snapshots and CSV amounts remain their original USD values. Currency changes do not rerun or modify saved simulations.
