# Budgeting and AI planning improvements

Updated December 7, 2026 on the `improvements` branch.

## Working with the budgeting tab

Recorded income, expenses, movement charts, spending categories and activity CSV exports use exactly the same records as the transaction ledger. The initial view includes all recorded dates; **This month**, **Last month**, custom date inputs and text search narrow the same data. Net worth and tracked holdings remain point-in-time balances and do not change with activity filters. Dates entered by the user use the local calendar rather than shifting at UTC midnight.

## Visual workspace and charts

The new layout pairs a continuously animated activity graphic with recorded income, expenses, net movement and current net worth cards. The cash-movement chart starts at zero and accumulates recorded income minus expenses; it is not an account balance. Its keyboard-accessible date slider exposes the income, expenses, entry count and cumulative movement for the selected date or grouped range. Only dates with activity are plotted. Histories are bounded to 24 chronological groups, preserving all dated amounts. Records without valid dates count in totals but cannot be plotted; unsupported amounts/types are disclosed and excluded from chart totals.

The spending ring and ranked category bars reconcile to recorded expenses, with missing categories labeled Uncategorized and smaller categories grouped after the top five. Aggregation uses cents to avoid visible floating-point drift. The export preserves individual records, search/date scope, exact totals and signed cash movement, using the shared spreadsheet-safe CSV download helper.

Monthly plan references remain separate from recorded activity. Comparison bars appear only for a complete calendar-month filter, avoiding a misleading comparison of several months of records with one month's budget. Income is compared as entered; the effective tax estimate is not deducted from ledger entries automatically. Search-filtered or incomplete records do not imply a complete reconciliation. Upcoming schedule cards show each active template's next saved date once, including overdue dates; they neither expand future occurrences nor imply that money has moved. This preview covers all schedules independently of the activity filters.

The original transaction, recurring, trade and asset workflows live in a new records panel with consistent navigation and table styling. Hero shortcuts switch to the correct record type, reveal the destination and move keyboard focus to that panel. Save feedback appears beside the records; errors are also surfaced above the dashboard. Pause/Resume freezes decorative movement, and reduced-motion preferences disable animations and transitions. Entry reveals complete when paused, leaving all content readable. Charts/tables scroll locally on narrow screens; page-level overflow is checked at 320, 390, 768 and 1024 pixels. Light and dark modes use shared theme tokens.

Transaction and recurring drafts reject nonfinite/out-of-range money, invalid calendar dates, unsupported frequencies and inconsistent schedule dates. Ledger amounts accept at most two decimal places. Mutations are serialized while saving, preventing double submissions and competing writes from the same tab. Network writes have a bounded wait and are not automatically retried when their outcome is uncertain. Graph capacity is checked before corresponding ledger writes. Pending updates are rebased onto the latest graph so unrelated account names, positions and balances are preserved.

Real ledger changes and generated plan schedules exclude what-if alternatives. Weekly income is normalized once for monthly comparisons and recurring synchronization, avoiding repeated conversion on refresh. Archived/excluded plan nodes pause linked rules without deleting transaction history. An explicitly chosen real-account mode remains authenticated even when identity is held in a cookie rather than session storage.

## Recurring generation

### Demo budget recovery

Preserved the existing AES-GCM storage format and plaintext migration support. Recovery now tries the persistent and tab keys independently, authenticates the saved payload, and promotes a surviving valid tab key back to persistent storage. A wrong persistent key no longer overwrites a working tab key before decryption. New encrypted saves require a persistable recovery key, with first-key creation serialized through Web Locks when available.

Rejected missing keys, invalid authentication, malformed JSON and invalid root collection types explicitly. These failures no longer become an empty ledger or allow normal budget writes. The recovery panel offers retry, an encrypted recovery CSV and a confirmed restart. Restart retains the original saved value under a profile-scoped recovery key before starting new demo records; it leaves the graph and holdings unchanged. Cancel changes nothing. A genuinely lost encryption key cannot be reconstructed from ciphertext.

### Monthly allocation targets

Corrected the strategy added in PR #88 to compare amounts with the same time basis. Both the Budgeting card and Budgeting Focus overview now use `totals(planGraph(graph))`: monthly living expenses plus required loan payments versus funded monthly investment and cash-savings transfers. The denominator is the sum of those allocations. Unassigned cash is excluded and disclosed. Asset balances, stock valuations, transaction history and what-if alternatives do not enter that comparison.

Retained saved percentage preferences and preset identifiers for compatibility. The displayed target match is `100 − abs(actual spending share − target spending share)`, in percentage points. It measures agreement with a user's chosen split, not forecast accuracy or financial health. Transfers retain the canonical proportional funding caps; a larger asset balance alone cannot improve a budget score. This separation follows the monthly income/spending basis described by the [CFPB monthly budget tool](https://files.consumerfinance.gov/f/documents/cfpb_well-being_monthly-budget.pdf).

Demo generation uses encrypted local storage, with schedule advances and new records committed as one budget snapshot. Each occurrence carries a recurring-rule/date identity, making repeated generation idempotent. Monthly schedules keep their original day across shorter months (January 31 → February 28/29 → March 31). End dates and inactive rules are honored. Catch-up batches are bounded at 500 new occurrences and 5,000 inspected dates; an excessive batch is rejected before persistence. Signed-in generation continues through the existing API.

Generated rules contain the amounts entered or imported from the scenario. They are planning templates, not bank-confirmed deposits or automatic tax withholding. Review payroll schedules against the actual take-home deposit and record taxes/fees separately when appropriate. The effective tax estimate used by forecasts is not a payroll tax engine.

## Holdings and cash

Adding a stock ticker records an opening holding or a zero-share watch item. It does not imply that a new purchase occurred. Buy/Sell records actual trades: purchase cost reduces the selected existing checking/savings account and sale proceeds return to it. Investment transfers are not recorded as living expenses. Overselling, invalid quantities/prices and unsupported funding accounts are rejected. Missing quotes no longer invent a $100 valuation or one owned share. Quote cancellation prevents an older symbol response from pricing a newer ticker.

Principal debt payments reduce cash and loan principal together; they do not increase net worth. An amount above the recorded principal is rejected rather than clamped into a balance that cannot be reversed accurately. Interest and fees must be recorded separately as expenses. The ledger does not infer a loan servicer's actual principal/interest split.

## AI planning tools for all asset types

The heading is **AI PLANNING TOOLS**. Category guidance covers vehicles, property/land, electronics/appliances, valuables/instruments, collectibles/art/antiques, and other owned assets such as furniture and equipment. Each category has relevant detail hints; nonvehicle assets do not require mileage. Automatic category identification remains available.

The user chose to retain the installed Ollama `qwen2.5:1.5b` model and require reviewed reference values. The tool is now **AI asset review**. Enter a natural description and a reference value checked against records, listings or an appraisal. Ollama organizes the name and category; it does not supply the numeric price. Shorthand and word order do not gate the request. The reference amount is deliberately excluded from the model prompt, and any model-authored price is discarded.

The current service contract is version 2. Responses preserve the reviewed value with `source: provided`, `aiReviewed`, the model name, and an explicit unverified label. The frontend rejects older service responses so stale server code does not masquerade as a request for more details. Missing reference values do not invoke AI. An unavailable/busy/invalid runtime preserves the reference and permits manual review without inventing a price. Reference amounts explicitly present in older descriptions remain supported.

The user can edit the organized name and reviewed USD value before **Add asset balance** updates the canonical graph. Property stays separate from cash income, uses 0% initial growth, and participates in net worth, export/import, undo and wealth simulations. Reference CSV export and copy retain the reviewed value. Cancellation and reopening cannot publish an abandoned result or leave the tool loading.

The installed small model was observed to misclassify recognizable items and produce implausible prices when asked to value them. Those observations motivated the reference-only valuation choice. AI naming/category output still requires user review. No live valuation provider, larger model download or model replacement was introduced.

Assets now uses the same typography, spacing and active/inactive tab styles as Transactions, Recurring Transactions and Trade ledger. The browser regression compares computed font family, size, weight, line height and vertical padding for all four tabs.

## Verification and debugging

- Frontend regression suite includes budgeting validation, generation, reconciliation, multi-asset service coverage and the new activity-chart calculations.
- Isolated Java transaction, recurring and stock service tests: 19 passed.
- Production dashboard build passed. Lint completed with warnings; this is not a zero-warning baseline.
- Brave and Edge browser checks covered duplicate submission, transaction edits, demo generation twice, reviewed asset saving, cancellation/reopening, buying/selling with cash reconciliation, oversell rejection and a narrow viewport.
- Node Graph regression checked 24 actual Python forecasts alongside graph editing, imports, recovery, selection and fullscreen behavior.
- The installed local model was exercised with varied ordering/spelling and a nonvehicle item. Reference values were preserved exactly while model-written money was ignored. Automated multi-category tests also use controlled responses, not live-price evidence.

Reproduce from the repository root after building the dashboard:

```powershell
npm test --prefix frontend
node frontend/scripts/qa/node-graph-browser-audit.cjs --budgeting
node frontend/scripts/qa/node-graph-browser-audit.cjs --budgeting-design
node frontend/scripts/qa/node-graph-browser-audit.cjs
```

Set `AUDIT_BROWSER` to the Brave executable to select Brave. Browser tests use temporary profiles and isolated data.

The design browser check verifies filtered totals against actual ledger rows, monthly presets, date exploration, animation on load and pause/resume, CSV contents, shortcut destinations, empty states and responsive themes. Pure activity tests cover cent precision, same-day entries, 2,000 dates, category grouping, invalid dates/amounts and schedule preview boundaries.

Key paths: `BudgetSummaryCards.tsx`, `BudgetActivityCharts.tsx`, `budget-activity.ts`, `budgeting.css`, `budget-validation.ts`, `budget-occurrences.ts`, `budget-graph-update.ts`, `useBudgetData.ts`, `useBudgetActions.ts`, `budgeting-bridge.ts`, `AiAssetModal.tsx`, `asset-planning.ts`, and `server/coach/coach-asset-valuation.js`.

## Deployment boundaries

Replaced the decorative budgeting wheel with an animated ledger flow: selected recorded income enters a receipt, recorded expenses leave it, and the net amount reconciles below. Used the same filtered totals and count as the activity cards and charts. Stopped the corresponding flow when its amount is zero; respected Pause motion and reduced motion. Removed overlapping duplicate zero-axis labels from the recorded cash movement chart. Monetary displays follow the profile's saved display currency; input fields and CSV records remain USD.

Signed-in ledger data is persisted by the Java API; scenario edits remain browser-local. They are not one distributed database transaction, and an interrupted save or an account removed during a pending request requires refresh/reconciliation before resubmission. Cross-tab/browser synchronization and production concurrency/load require separate deployment validation. The local app was reloaded through its normal launcher to load the version-2 asset service. Existing database/model volumes were retained. No production database or cloud deployment was modified. The wider application security review remains separate.

## Removing an asset

In Budgeting → Assets, each active card has a **Remove** action. Confirmation removes its value from active net worth and simulations and removes it from the active Assets count. The saved node is archived, preserving its value, growth, position and ID. Expand **Removed assets** in the same tab to restore it; Node Graph Undo and recently removed-node recovery also use the same graph history. Cancelling removal changes nothing. Removal persists through page reload. It does not record sale proceeds, delete a related debt, or permanently erase transaction history.

## Keyless demo budgets

Preserved an encrypted demo budget whose local and session keys were both missing under a unique `:recovery:` entry before reopening sample transactions and graph-derived schedules. Verified the backup before removing the active orphaned entry. Applied this only to demo profiles, never account records; retained graphs, holdings and other profiles. Displayed a notice explaining that old records were archived rather than decrypted. Kept the existing explicit recovery screen for wrong keys, corrupt records, surviving-key races or failed backups. New demo keys remain persistent across browser sessions.

## Demo key storage hardening

Replaced raw localStorage/sessionStorage secrets with non-extractable AES-GCM CryptoKey handles persisted by IndexedDB structured clone. Generated new keys using Web Crypto and committed them before returning ciphertext. Read old string keys solely to authenticate/decrypt legacy budgets, then persisted the proven non-extractable derived key before removing old string copies. Failed storage/migration leaves original ciphertext and legacy material intact for retry. Keyless archival now also checks IndexedDB before treating a budget as orphaned. Browser tests store only non-extractable fixture handles; no raw fixture secrets are written to Web Storage. Same-origin script can still invoke a stored key, so this does not replace XSS protections or provide protection against a compromised browser profile.
