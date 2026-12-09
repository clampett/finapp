# Overview and AI Coach visual workspaces

Updated December 7, 2026.

## Overview

The redesigned Overview is a current scenario snapshot. Its balance-sheet graphic, net worth, monthly cost gauge, reserve coverage and composition chart use the shared finance helpers on the active real plan. Archived nodes and what-if alternatives are excluded; disabled nodes do not contribute to live values. Available tracked-stock valuations are included in total assets through the existing portfolio path, separately from graph investment balances.

The balance bridge shows assets minus liabilities equals net worth, including negative net worth below the zero line. Overdrawn checking/savings accounts count as liabilities. The hero's two-color balance bar shows the relative size of assets and liabilities against their combined total; it is not a return or credit score.

The monthly gauge divides living expenses plus required loan payments by take-home pay. Its arc stops at 100%, while its label retains an overcommitted ratio above 100%. Zero take-home income produces no percentage. Savings and investment transfers remain separate from required costs. The inline funding-gap message replaces the Overview popup; other graph warning behavior remains covered by regression tests. AI Coach's synthetic sample is independent of the main plan's shortfall.

Liquid reserves are enabled checking/savings balances net of overdrafts, floored at zero. Coverage divides that balance by required monthly costs; without costs no coverage ratio is shown. The 0–6 month meter is a planning ratio, not a statement that every dollar is immediately available. Investments and property are excluded from that reserve figure.

The original composition controls remain available for monthly allocation, assets, individual accounts/holdings and debt principal. Goals retain the same browser-local storage keys. Shortcuts open Cash flow, Budgeting, Node Graph and AI Coach through the existing app navigation. Snapshot CSV exports label balance-sheet amounts separately from monthly plan equivalents. No historical performance is fabricated for the design.

## AI Coach

The coach now distinguishes the experiment setup, calculated comparison and conversation visually. The animated branching illustration represents the process: one source scenario, a baseline, and one changed assumption. It is not a simulated investment path. Sample data and a snapshot of the real plan remain explicitly labeled. The graph is unchanged by a comparison; tracked-stock holdings and ledger records are not silently attached to the graph-only coach inputs.

Forecasts still use the actual Python service with the same starting inputs, model, seed, horizon and goal on both sides. Only the selected stress assumption changes. The comparison chart joins actual shared years, retaining complete ordered P10/P50/P90 points. It does not generate intermediate results or replace missing data with a decorative trajectory.

The range view shades P10–P90, the middle 80% of simulated outcomes at each year, and plots both medians. Downside, middle and upper controls use the actual corresponding percentiles. The year slider exposes exact values. Each yearly percentile summarizes a distribution; connecting those summaries does not create a single investor's continuous path. Blue denotes baseline; the dashed coral line denotes the stress case, so color is not the only distinction.

Goal probability bars come from the model's target probability, with a 0–100% scale. The difference is expressed in percentage points, separately from the dollar change in ending median net worth. Results and exported money use today's inflation-adjusted USD. The market return and volatility settings remain assumptions rather than claims about future returns.

Comparison CSV exports include ending metrics, target probabilities, actual yearly percentiles and the displayed/saved baseline assumptions. Numeric percentage conversion is rounded for readable exports without altering the simulation results. Downloads use the shared spreadsheet-safe CSV helper. Exporting does not rerun a forecast.

**Cancel comparison** aborts both client forecast requests, releases the UI and prevents abandoned results from reappearing. A deadline still bounds each paired run. Unmounting also clears the request identity before aborting. Cancelling does not promise that server-side computation already in progress has stopped. A new comparison can run afterward without adopting the cancelled responses.

The notebook continues to keep at most four immutable comparisons in memory during this visit; it does not claim cloud persistence or become Simulation History. Each saved chart/export uses that saved result and its original assumptions. Changing notebook selection, removing a saved comparison or switching coach sections stops a pending explanation so an abandoned reply does not arrive under a different result context.

The conversation retains its existing Ollama and built-in-guide behavior. Readiness, preparing-a-reply indicators, source labels and unavailable-model fallback remain distinct. Exact calculated outcomes are appended locally when appropriate; numeric comparison values are not automatically sent to the language model. The animated graphics do not indicate that Ollama is online. The existing AI disclosure and privacy controls remain beside the input.

## Motion, layout and checks

Both workspaces have Pause/Resume controls. Decorative movement starts through CSS on mount; operating-system reduced-motion preferences disable animations/transitions. Pausing completes entry reveals so no content remains partially hidden. Theme colors come from the shared palette. Charts and tables scroll inside their panels on narrow screens, and the coach conversation sits beside the lab on sufficiently wide screens.

Calculation/adapter coverage is in `frontend/test/dashboard/overview-coach-graphics.test.js`. It checks signed net worth, overdrafts, disabled/archived/what-if exclusions, zero denominators, actual shared forecast years, invalid percentile data, probability-point differences and snapshot exports. Overspending tests separately check graph popups and the redesigned tabs' inline behavior.

From the repository root:

```powershell
npm run build --prefix frontend/dashboard
npm test --prefix frontend
npm run lint --prefix frontend/dashboard
node frontend/scripts/qa/node-graph-browser-audit.cjs --overview-design
node frontend/scripts/qa/node-graph-browser-audit.cjs --coach-design
```

The isolated browser checks exercise the actual local Python simulation service with explicitly synthetic market observations, not live historical evidence. They verify Overview values, composition modes, goal persistence, exports, empty/negative states, coach model comparisons, percentile/year controls, saved snapshots, cancellation/reruns, guide fallback and responsive themes. `AUDIT_BROWSER` selects Brave; Edge is the default. Tests use disposable browser data and do not mutate the user's active scenario. Wider deployment validation and existing browser-local graph/goal storage boundaries remain unchanged.

Key source files: `DashboardTab.tsx`, `OverviewGraphics.tsx`, `overview-insights.ts`, `ScenarioCoach.tsx`, `CoachBlueprint.tsx`, `CoachComparison.tsx`, `comparison-graphics.ts`, `CoachConversation.tsx`, `overview.css` and `coach-workspace.css`.

## Investments-branch regression audit (2026-12-08)

Replaced the decorative overview orbit and simple equation cards with a net-worth composition map. Traced actual cash/savings, investments and personal-property balances through animated branches into net worth. Labeled debt and overdrafts as **What you owe**, with the explanation “Net worth is what you own after subtracting what you owe.” Kept numbers static, skipped active branches for zero balances, retained negative results and respected pause/reduced motion. Budgeting/Portfolio Focus layouts retain their monthly allocation graphics. Applied the shared fetched display currency to monetary cards and chart labels; settings and USD calculation boundaries are documented in [Simulation math](simulation-model.md#applied-workspace-settings-2026-12-08).

Reviewed the overview layouts introduced in PR #89 alongside the budgeting strategy from PR #88. Kept the new layouts, charts and animations.

- Rolled back an optimistic overview selection after network or demo-storage save failures. Bounded account saves and invalidated pending saves when their profile scope ended.
- Preserved unsaved profile name/photo fields when only the overview preference changed.
- Required known purchase costs and quotes for every lot before reporting a combined ticker's gain/loss. Partial costs no longer appeared as a complete profit calculation.
- Corrected Portfolio Focus descriptions to identify cached prices rather than live trading data.
- Reused the corrected monthly allocation target in Budgeting Focus. See [Budgeting and AI planning](budgeting-and-ai-planning.md) for its calculation and demo recovery behavior.

Added the `--investments-release` browser audit for missing/stale key recovery, unchanged ciphertext after cancel, preservation before confirmed reset, monthly target totals, all three overview layouts, storage/network rollback and unsaved profile fields. Verified the release audit in Brave and Edge and checked layouts at 320, 390, 768 and 1024 pixels. The broader graph audit checked 24 actual Python model runs; cash flow, coaching, news/history, workspace search, budgeting, debt strategies and CSV centers were also exercised separately.
