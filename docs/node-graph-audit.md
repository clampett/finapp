# Node Graph calculation and interaction audit

Audit date: December 5, 2026. Branch: `nodes`.

The audit exercised Node Graph workflows in a real headless browser and checked the active Python simulation engine against independent accounting identities and loan formulas. It covered Monte Carlo, Markov regimes, and both debt payoff priorities. Passing these checks verifies the tested behavior under stated assumptions; it does not establish that a future market outcome will occur or certify the entire production deployment.

## Findings and corrections

| Finding                                                                                                                                              | Correction                                                                                                                                   | Regression evidence                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A positive reserve and an overdraft could distort the reserve yield, including an extremely large yield when their signed balances nearly cancelled. | Weighted deposit yields using positive opening reserves only. Charged overdrafts separately at the selected shortfall borrowing APR.         | Compared checking/savings under both wealth models with separately compounded deposits and overdrafts; tested extreme supported values.                                     |
| An unlinked recurring debt payment reduced the initial monthly budget but was omitted from subsequent wealth-model outflows.                         | Deducted the external payment each month without inventing an unknown loan balance. Exposed that amount in response metrics and assumptions. | Verified annual payment totals, ending wealth and initial budget against independent expected values. Selected Node Graph runs still exclude account-wide ledger schedules. |
| The debt summary could include external payments in the displayed budget even though that money was unavailable to the modeled loans.                | Reported the actual affordable budget used by the repayment engine.                                                                          | Checked displayed budget and first-month principal reduction against the same available cash.                                                                               |
| Weekly or annual income cards showed the unconverted amount with a monthly suffix.                                                                   | Normalized income labels to monthly amounts in the canvas and account table.                                                                 | Checked weekly, annual and multi-interval amounts; created a weekly income node through the browser and inspected its card.                                                 |
| The target field did not identify the currency units used by an inflation-adjusted forecast.                                                         | Labeled the target in today's dollars when inflation is enabled and future dollars otherwise.                                                | Checked the parameter interface and existing deterministic inflation tests.                                                                                                 |
| At the workspace limit, a rejected node save closed the editor and lost its unsaved input.                                                           | Returned validation success from scenario updates; closed node/connection inspectors only after a successful save.                           | Filled a 200-node workspace, attempted a 201st account, and checked that the saved graph remained unchanged and the draft name remained available to correct or cancel.     |

## Workflow coverage

The saved browser audit uses an isolated graph/profile, temporary loopback servers, the built dashboard, and the actual Python request handler. Unrelated account/news endpoints return fixtures. Historical calibration receives explicitly labeled synthetic monthly observations, allowing repeatable tests without treating fabricated prices as real market evidence. It does not alter a signed-in user's accounts or restart an existing service.

| Area        | Exercised cases                                                                                                                                                                                                                                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSV         | Actual file selection; all 108 sample nodes and 96 connections; column mapping; paginated review; a non-checking visual center; selected imported IDs; repeated-import capacity blocking; group inclusion/exclusion; explicit replacement; cancelled replacement; replacement mode reset; Undo restoration. |
| Selection   | Single click; Shift/Control/Command toggles; rectangular box selection; stationary-pointer edge panning; release stopping; Escape cancellation; selected group movement preserving relative positions; select all; plan-only selection; explicit what-if inclusion; empty selection blocking.               |
| Navigation  | Wheel zoom in all four idle tools; middle-button pan without modifying coordinates; fit selection/all; automatic readable framing; dark/light themes; narrow-screen overflow checks; persistence after reload.                                                                                              |
| Editing     | Add cash/income/expense nodes; weekly amount normalization; cancel an edit; apply changes; native negative-amount rejection; create and cancel connections; disable/reactivate; remove/restore a hub and its routes; Undo/Redo; delete selected nodes and Undo; confirmed/cancelled workspace clearing.     |
| Simulations | All three model choices from both control areas; partial selections; all imported groups; plan groups; no hidden portfolio or recurring-ledger injection; internal connections only; manual zero-return forecasts at 1, 5, 10, 30 and 50 years; independent ending-balance comparisons.                     |

The canvas and node inspector describe the saved graph. A partial simulation uses only selected active nodes and connections with both endpoints selected. For example, excluding the source of a $450 expense route removes that route from the run, so an included expense with a $300 default uses $300. Selecting the source as well restores the $450 route. The browser audit checks both outcomes. This distinction prevents excluded accounts from silently affecting a partial forecast.

## Independent calculation checks

The additional Python audit includes every sample scenario at 1-, 10- and 50-year horizons in both wealth models; combined groups at 1, 5, 30 and 50 years; partial node sets; seeded cash-flow and overdraft variations; individual loan closed forms; first-month conservation for every sample's debt run; strategy ordering; repeatable paths; monotonic target probabilities; extreme supported amounts; and the full 200-node/500-connection workspace at 50 years for all three models.

The expected-value checks were derived independently of the production allocation loop:

- With asset yields, fees and new-borrowing interest set to zero, ending net worth equals opening net worth plus after-tax external income minus living expenses and contractual loan interest. Transfers and loan principal payments cancel from this identity. Decimal arithmetic supplies the sample-scenario oracle.
- A loan with monthly rate `r = APR / 12`, opening balance `P`, and end-of-month payment `A` follows `B_n = P(1+r)^n - A((1+r)^n - 1)/r` until payoff. At zero interest, balance is `max(0, P - nA)`. Negative amortization and payments larger than the balance are included in the checks.
- An untouched positive deposit with annual yield `y` becomes `P(1+y)^years`; an opening overdraft at nominal borrowing APR `b` becomes `D(1+b/12)^(12*years)`. Netting these before computing a deposit yield is invalid.
- At zero volatility, investment growth, annual fees and inflation compound separately: `P * ((1+return)*(1-fee)/(1+inflation))^years`. Contributions enter at month end. Existing tests also check annuity accumulation.
- Gross income uses the entered effective tax estimate; net income receives no second deduction. Annual growth begins in year two. Inflation discounts net worth before percentiles and target comparisons.
- Non-monthly income and expenses become monthly planning equivalents rounded to cents. For example, $1,000 weekly becomes $4,333.33 per modeled month. This is a monthly budget model, not a calendar of the actual number of paydays in each month.
- Debt payoff uses affordable minimums plus the chosen surplus allocation, with monthly interest charged before payment. Avalanche prioritizes highest APR and snowball prioritizes smallest remaining balance; released payments remain available to the other loans. Known minimums are counted once.
- Percentiles, distribution counts and target frequencies exclude the no-growth reference path. The 95% Wilson interval measures finite-path sampling error only.

The implementation's repayment priorities agree with the [CFPB explanation of debt reduction methods](https://www.consumerfinance.gov/archive/blog/how-reduce-your-debt/). Sampling intervals follow the [NIST treatment of proportion confidence intervals](https://www.itl.nist.gov/div898/handbook/prc/section2/prc241.htm).

## Repeating the checks

Debt strategy follow-up: Avalanche and Snowball now share one numeric month-axis domain instead of independently stretching categorical schedules to fill the chart. Side-by-side payoff/interest summaries and synchronized pressed states identify the selected strategy. Identical monthly schedules receive an explicit explanation, including one-debt and first-month-payoff cases. `npm run test:debt:browser --prefix frontend` checks differing real-engine repayment curves, stable axes, synchronized sidebar/card selectors, explained ties, and switching without redundant simulation requests. The repayment algorithms remain unchanged.

December 6 follow-up: added a Play action and model chooser directly to the canvas toolbar, reusing the exact selected-node graph and the existing model action. Forecast dialogs are mounted inside the fullscreen element, or inside the expanded-canvas fallback, so opening results does not require leaving the graph. The extended browser audit checks all three models plus the quick-run action in fullscreen, visible result controls, selection/viewport preservation, empty and debt-free selections, and the narrow-screen chooser. It performs 24 real simulation requests per run. The disposable browser origin receives fullscreen permission for native top-layer testing; `--fullscreen-fallback` separately tests the app's fallback without changing any real browser profile.

Recorded results: **392 frontend tests passed** and **287 Python tests passed**, including 125 additional calculation-audit cases. The browser audit completed **20 real simulation requests** per run and passed both Windows and emulated Mac-shortcut runs. Landing and dashboard production builds passed, including dashboard TypeScript checks. Dashboard lint exited successfully with 22 existing warnings; it was not warning-free.

From the repository root:

```powershell
npm test --prefix frontend
npm run test:node-graph:browser --prefix frontend
npm run lint --prefix frontend/dashboard
npm run build --prefix frontend
```

From `python-backend`, using the project's installed environment:

```powershell
.\.venv\Scripts\python.exe -m pytest -q
```

The browser command builds the dashboard, starts disposable local services, exercises the UI, and closes its own processes. It requires the Python environment and Chromium/Edge. Windows defaults to the installed Edge path. Set `AUDIT_BROWSER` to another Chromium executable and `AUDIT_PYTHON` to another prepared Python executable if needed. Add `--mac` when running `node frontend/scripts/qa/node-graph-browser-audit.cjs` to check Mac shortcut hints. This emulates platform hints, not a native Safari or macOS test.

Screenshots and captured real simulation responses are written under ignored `frontend/build/qa/`. Browser profiles and results contain only isolated fixture data.

## Remaining scope and model limits

- Combined selections add amounts and pool their resources; they do not average alternative scenarios. A what-if is an explicit alternative and can double-count money if deliberately combined with its original.
- All investments share the selected benchmark process. The model does not estimate individual-security covariance, account-level tax treatment, legal separation between groups, or transaction-level liquidity restrictions.
- Historical mode uses completed adjusted monthly prices and consecutive 12-month bootstrap blocks; Markov mode estimates bull/bear regimes. Manual assumptions are user inputs. The audit checks calibration behavior and fallback labeling; the isolated browser run does not validate current third-party provider availability or today's prices.
- Effective tax, fees, borrowing rates, growth, and inflation are assumptions. Unentered costs, retirement withdrawals, tax brackets, transaction taxes, future purchases and loan-rate changes are not inferred. Legacy recurring schedules are normalized as ongoing monthly equivalents; their calendar start/end dates are not a retirement or event scheduler. Selected Node Graph runs exclude those external schedules entirely.
- A seed makes comparisons repeatable; it does not make market paths predictions. Probability intervals omit model and real-world uncertainty. The [SEC guidance on performance claims](https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-47) explains the limits of hypothetical and past performance.
- Production authentication, infrastructure permissions, live provider outages, sustained concurrent load, native Safari/macOS gestures and independent security review were outside this isolated Node Graph audit. Existing dashboard lint warnings are recorded rather than described as a clean lint baseline.

Use this report alongside [the workspace/import walkthrough](node-workspace-and-csv.md) when preparing the presentation or debugging a selection or calculation.


## Final scoped review — December 6, 2026

Reviewed the tab's graph validation, selection and history transitions, group construction and duplication, CSV import/export, layout and gestures, request lifecycle, forecast scope, repayment scheduling, result saving and shared calculation engine. This pass retained the earlier accounting-identity, closed-form loan and 200-node/500-route boundary checks.

Corrections from this pass:

- Invalidated previous forecast results immediately when any calculation input changed, before the request debounce. Save/export remain unavailable until the current run succeeds. Cancelled responses, including an older timed-out request, cannot publish results or errors into the next run.
- Treated an explicitly supplied empty recurring list as authoritative rather than fetching account-wide rules. Selected graph requests continue to contain only selected nodes and internal routes.
- Auto arrange now keeps visible disabled nodes with their saved connected family. Layout does not enable them or include them in a simulation.
- Captured the original group IDs when opening Duplicate group. A changed or partial selection now requires cancelling and choosing the source again, instead of duplicating another group or silently creating a new one.
- Aligned Python's monthly conversion with the browser's positive half-cent rounding rule. The prior Python ties-to-even behavior could differ by a cent from the displayed budget. Regression examples include monthly amounts divided over two intervals and annual/weekly conversions.

Verification:

- Frontend suite: **406 passed**. Dashboard production build passed. Lint completed with warnings; it is not a zero-warning baseline.
- Python suite: **294 passed**, including independent deterministic accounting/loan checks, all sample groups, extreme supported amounts and maximum workspace sizes.
- Java saved-run service and ownership tests: **8 passed**, using an isolated H2 database and the actual save-history migrations.
- New cross-language parity audit: **160 deterministic seeded scenarios × three models = 480 actual model runs**. Compared the browser's real totals/allocation functions with Python's initial balances, income, tax, expenses, minimums, surplus and scheduled allocations. Cases varied recurrence, intervals, fixed/percentage routes, minimum overrides, absent endpoints, disabled/archived nodes and partial selections. It caught the rounding discrepancy above. Debt contribution intentionally represents extra repayment rather than investment.
- Full browser audit exercised native fullscreen; the expanded-canvas fallback with Mac shortcut hints also passed. Each full pass checked **24 actual Python forecasts**, selection identity, imports/capacity, editing, restore-all, history, exports and responsive layout.
- Dedicated browser checks passed for shared CSV centers/fallbacks/reload, debt minimum editing and saved strategy/history, and a deliberately delayed older simulation arriving after the newer response. Saving persisted the newer target and inputs.

Reproduction additions (from the repository root, after building the dashboard):

```powershell
node frontend/scripts/qa/budget-parity.cjs
node frontend/scripts/qa/node-graph-browser-audit.cjs --simulation-races
node frontend/scripts/qa/node-graph-browser-audit.cjs --csv-centers
node frontend/scripts/qa/node-graph-browser-audit.cjs --debt-strategies
node frontend/scripts/qa/node-graph-browser-audit.cjs --fullscreen-fallback --mac
```

This was a functional/model audit of Node Graph, with synthetic market-history fixtures for deterministic browser tests. It does not certify live market-provider availability, concurrent production load or native Safari behavior. The broader app security review remains a separate requested phase. Deployment must load the updated Python calculation code and run the existing V12 saved-debt migration through normal Java startup; no running user service or production database was modified by this audit.


## Browser audit transport follow-up — December 6, 2026

Addressed the supplied GitHub CodeQL improper-code-sanitization findings in the QA harness. Button labels, node IDs, model choices, field values, selectors and fixture data now travel in `Runtime.callFunctionOn` argument values. Function source comes from self-contained callbacks; input data is never interpolated into it. DOM polling evaluates unchanged static expressions and checks remote values without serializing DOM object graphs. Remote handles are released, and navigation acquires a fresh execution realm.

Regression checks include quotes, JavaScript-like strings, backticks, newlines and Unicode separators. The real browser round-trip checks that the text stays data without executing its contents. Protocol tests cover argument separation, remote-handle cleanup, polling and error propagation. Full Node Graph browser audits passed in both Brave and Edge; dedicated debt-history and delayed-response checks passed in Brave. These tests use disposable browser profiles and do not open or modify the user's existing tabs.

To run the harness in Brave on Windows:

```powershell
$env:AUDIT_BROWSER = 'C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe'
node frontend/scripts/qa/node-graph-browser-audit.cjs
```

`AUDIT_BROWSER` accepts other Chromium browser executables, including Chrome and Edge. This CDP-based automation is separate from the app's browser support. Firefox and Safari require their own native-browser test coverage. GitHub's hosted CodeQL scan must rerun on the updated commit to confirm the remote alerts close; no local CodeQL CLI was available for this follow-up.
