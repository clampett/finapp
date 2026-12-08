# Cash flow workspace

Cash flow presents the current scenario as a live plan. It shares the canonical graph, income basis, effective tax estimate, recurring amounts, debt payments and scheduled transfers with Overview, Budgeting and the simulation inputs. It does not manufacture historical spending or predicted investment returns.

## Visual layout

- **Summary cards:** take-home pay, living costs plus required loan payments, funded saving/investing transfers, and remaining unassigned cash or a funding gap.
- **Money map:** entered income splits into estimated tax and take-home pay, followed by living expenses, loan payments, savings, investing and unassigned cash. Selecting a legend item highlights its route and explains its meaning. A separate additional-funding route identifies a deficit; it is never labeled as income.
- **Waterfall:** entered income less taxes, bills and funded transfers equals unassigned money. In a deficit, the final bar is negative and labeled Shortfall.
- **Allocation ring:** shares are calculated against the allocation total. When commitments exceed income, that total includes unfunded commitments; the adjacent warning explains the difference.
- **Reserve coverage:** enabled checking and savings balances, net of overdrafts and floored at zero, divided by monthly living expenses and required loan payments. The meter covers 0–6 months. Investments and personal assets are excluded, and no ratio is shown without commitments.
- **Flow controls:** the searchable, filterable table switches income, expenses, debt payments and savings/investment destinations on or off. Changes persist through the existing graph update path and immediately refresh every chart.

Monthly and Annualized are display modes. Annualized multiplies the current monthly plan by 12; it does not simulate twelve future months. Reserve balances and coverage ratios stay in their original units. The CSV includes both periods, the income basis, tax estimate, funding gap and individual flow inclusion states.

## Calculation boundaries

`cash-flow-model.ts` calls the shared `totals` engine on `activeGraph(planGraph(graph))`. Archived nodes and what-if alternatives are excluded; disabled nodes remain available to turn back on, with zero funded flow. Income frequency normalization, expense routing and required debt payments use the existing shared helpers.

Account balances are not recurring flows. Savings and investment rows show funded scheduled transfers rather than opening balances. Fixed transfers receive the affordable after-bill surplus first, proportionally capped if necessary. Percentage transfers share the remaining surplus, with combined percentages capped at 100%. Per-account row amounts reconcile to the shared savings and investment category totals. No automatic borrowing is added to fund transfers.

Turning off an income stream can expose a deficit. Turning off a destination removes its funded transfer. Connections themselves remain intact, allowing the user to restore the original plan. Forecasts use the edited graph when launched; already saved simulation results remain snapshots.

The effective tax percentage is an editable planning estimate, not a tax-bracket calculation. This tab is a plan visualization, not a bank reconciliation or an independent financial forecast.

## Motion and accessibility

SVG route currents start through CSS immediately on mount; no click or tab change is required. Pause motion freezes the currents and pulse, while completing entry reveals so content cannot remain hidden. Resume motion restarts visual movement. Operating-system reduced-motion preferences disable animations and transitions throughout this tab.

Charts expose descriptive text and exact values to assistive technology. Legend controls, period controls, filters and inclusion switches support keyboard focus. Wide diagrams and tables scroll inside their own panels on small screens, rather than widening the whole page. Both light and dark themes use the application’s existing color tokens. Layout stacks the charts on laptop widths to keep their labels readable.

## Code and checks

- `frontend/dashboard/src/cashflow/CashFlowTab.tsx`: layout, controls, navigation and shared graph updates.
- `frontend/dashboard/src/cashflow/CashFlowCharts.tsx`: money map, waterfall and allocation ring.
- `frontend/dashboard/src/cashflow/cash-flow-model.ts`: visual data adapter and CSV rows.
- `frontend/dashboard/src/cashflow/cash-flow.css`: responsive styling, chart motion, pause and reduced-motion behavior.
- `frontend/test/dashboard/cash-flow.test.js`: reconciliation, zero-income deficits, archived/what-if exclusions, paused rows, frequency conversion, overdrafts, empty plans and 160 seeded transfer mixes.

Run the calculation/regression suite and dashboard build from the repository root:

```powershell
npm test --prefix frontend
npm run build --prefix frontend/dashboard
npm run lint --prefix frontend/dashboard
```

Run the isolated browser check after building:

```powershell
node frontend/scripts/qa/node-graph-browser-audit.cjs --cashflow
```

The browser check verifies actual amounts, immediate motion, pause/resume, annualization, route highlighting, deficit toggles, transfer filters, CSV download, reduced motion, responsive themes and Node Graph persistence. It uses a disposable scenario and does not modify the user's active workspace. Edge is the default; `AUDIT_BROWSER` can point to Brave. These checks passed in both browsers. Screenshots are written under `frontend/build/qa/`.

Scenario persistence retains the application's current browser-local scope. This redesign does not add cloud synchronization or bank connectivity.
