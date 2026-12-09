# Workspace search and account shortcuts

Updated: December 7, 2026.

The header search is present on every workspace tab, including Settings. Click **Search workspace** or press **Ctrl+K** on Windows/Linux or **Command+K** on Mac. The keyboard shortcut also works from the node canvas in fullscreen. The native modal traps focus; arrows browse results, Enter opens the highlighted item, and Escape closes search and returns focus to the launcher or the control that invoked the shortcut. Mouse, touch, category buttons, clear, and show-more controls are also available. Composition keystrokes are kept out of navigation handling.

## Searchable content and destinations

| Searchable content                          | Result behavior                                                                                                                                |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Pages and tools                             | Open the relevant workspace tab or section.                                                                                                    |
| Nodes, including excluded and removed nodes | Open the node inspector and fit the node into view; removed records open Recently removed nodes.                                               |
| Cash-flow groups, including what-ifs        | Select and frame the connected group.                                                                                                          |
| Connections                                 | Open the route editor and frame its endpoint accounts.                                                                                         |
| Recorded transactions                       | Open the matching transaction in Budgeting and focus its description.                                                                          |
| Recurring schedules                         | Open the matching recurring record without generating a transaction.                                                                           |
| Holdings                                    | Select the existing holding and reveal its price-history panel when its quote is available.                                                    |
| Saved crypto lists                          | Reveal the matching coin in the existing watchlist; no coin or position is added by search.                                                    |
| Financial goals                             | Find target amounts/deadlines and reveal Overview's goal controls.                                                                             |
| Headlines and reading-list entries          | Open the exact headline in a spotlight card in Financial News. Reading the full story remains an explicit publisher-link action.               |
| Saved simulations                           | Search all saved-summary pages within the existing 20-demo/100-account quota, then open the original immutable snapshot directly.              |
| Settings                                    | Open Profile, Appearance, or available account-only preferences. Existing unsaved-settings confirmation remains in force.                      |
| AI Coach                                    | Open the scenario lab, market briefing, temporary comparison notebook, or question field. Search does not run a forecast or send an AI prompt. |

Examples: `cafe salary` matches `Café Salary`; `checking account` finds checking nodes; `connection groceries` finds a route to a groceries node; `Costco` can match transaction notes; `December groceries` matches a dated grocery record; `dark mode` opens Appearance. Exact names rank first, followed by title prefixes, title matches and other metadata matches. All query words must match; this is literal, accent-insensitive text search, not an AI semantic search. Punctuation is normalized, regex syntax is never executed, and punctuation-only queries do not accidentally match everything. Duplicate names remain distinct records with their own IDs and context. Dates and dollar amounts are searchable without changing their financial meaning.

The account menu replaces **Workspace overview** with usable actions: **Workspace shortcuts** opens the same search palette; **My saved simulations**, **Manage my assets**, and **Profile & settings** open their existing features. The menu retains outside-click, blur and Escape dismissal.

## Data handling and refresh

Search loads read-only snapshots when opened or retried. Typing a query makes no network request. Private records use existing authenticated APIs and session headers. Demo budgets are read using the same encrypted-storage adapter as Budgeting. The initial demo ledger is shared with Budgeting so searching before opening that tab does not create different example records. Search does not synchronize recurring schedules to the server, generate transactions, change balances, add holdings, run simulations, or write search history.

Current in-memory scenario updates take precedence over the scoped browser draft, followed by the existing graph API when necessary. A profile switch remounts the search component, cancels previous requests and clears pending destinations. Data from other profiles is not indexed. Public news and private saved history are handled separately; an authentication failure does not fall back to another user's records. Queries stay in memory and are not sent to an AI model, analytics endpoint or external search provider. No paid resources, API keys or new service are required.

Sources publish results independently. Available transaction or history-page results remain usable if another request fails; the palette identifies incomplete sources and offers Retry. Requests are cancelled on close, replacement, profile switch and unmount, with 12-second timeouts for API reads. Saved history is bounded by the app's existing quota. Headlines cover the current feed plus the profile's local reading list, not publisher article bodies or the entire internet. Temporary AI conversations and unsaved comparison contents are not indexed; their tools are accessible as shortcuts.

Results use a snapshot from the current opening. Reopen or Retry to reflect changed server records. If a destination was deleted or changed after indexing, its normal view reports that the item is unavailable instead of substituting another record. Existing draft protections are respected before navigation. Node/group/connection navigation changes selection and viewport, not amounts or routes. Choosing a simulation-tool result selects its model; the user still chooses nodes and starts the calculation.

## Implementation map

| File                                                        | Responsibility                                                           |
| ----------------------------------------------------------- | ------------------------------------------------------------------------ |
| `frontend/dashboard/src/search/search-model.ts`             | Typed destinations, searchable metadata, matching and ranking.           |
| `frontend/dashboard/src/search/search-sources.ts`           | Read-only, scoped source loading and partial failures.                   |
| `frontend/dashboard/src/search/WorkspaceSearch.tsx`         | Shared launcher, native modal, keyboard control, cancellation and focus. |
| `frontend/dashboard/src/search/SearchNavigation.tsx`        | Destination context and committed-element reveal.                        |
| `frontend/dashboard/src/App.tsx`                            | Shared header/menu and guarded navigation.                               |
| `frontend/dashboard/src/settings/useWorkspaceNavigation.ts` | Navigation acceptance and existing settings return/draft rules.          |
| `frontend/dashboard/src/budgeting/demo-budget.ts`           | Initial demo transactions shared by search and Budgeting.                |

Each destination component consumes the target after its required data is loaded. A monotonically increasing request ID distinguishes repeated opens of the same item and prevents an earlier pending navigation from replacing a later intent. A queued modal close from an older opening is ignored after reopening. Highlighted result identities are preserved while additional sources arrive.

## Verification

```powershell
node --test frontend/test/dashboard/workspace-search.test.js
npm test --prefix frontend
npm run build --prefix frontend/dashboard
npm run lint --prefix frontend/dashboard
$env:AUDIT_BROWSER='C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe'
node frontend/scripts/qa/node-graph-browser-audit.cjs --workspace-search
```

The browser audit uses an isolated profile and explicitly hypothetical records. It covers every tab's launcher; nodes, groups, removed nodes and connections; transaction/recurring editors; holdings and crypto lists; goal amounts; current headlines; saved history beyond page one; settings and AI Coach sections; menu actions; Windows/Mac shortcuts, arrows, Enter, Escape and composition handling; rapid reopening; fullscreen; profile isolation; unsaved-settings keep/discard decisions; light/dark themes; and 320/390/768/1024-pixel layouts. Unit checks exercise matching, malformed records, source failures, cancellation, stable identities, read-only behavior, empty holdings, scope separation and history pagination.
