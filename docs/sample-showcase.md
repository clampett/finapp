# FinApp sample showcase

Import the current **12-scenario sample CSV** using **Import spreadsheet CSV → Preview sample scenarios**, or download and choose the file. When an older sample is already present, explicitly choose **Replace workspace** in the review rather than appending another copy. Confirm the review; Undo can restore the previous graph. Existing imported groups are not silently rewritten by a sample-file update.

The file contains 108 nodes and 96 internal routes. Only Baseline is marked as part of the plan. The other 11 groups are separate demonstrations, not additive pieces of one person's finances. Choose one group to select all its nodes, then run a model. For the numbers below, use **gross income, 20% estimated effective tax**. Values and rates are synthetic examples, not current market quotes or recommendations.

| Group                           | What to try                                                                                                                                                                                                                                         |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Baseline scenario               | Familiar income → checking → bills, debts, savings and investments; compare Monte Carlo and Markov. Opening net worth is $7,000; after-bill surplus is $1,580/month.                                                                                |
| Higher income                   | Compare the unchanged baseline with $1,000/month more salary. Keep model assumptions and selection consistent.                                                                                                                                      |
| Debt strategy showdown          | Three loans deliberately separate smallest balance from highest APR. Run Debt payoff and switch between both comparison cards.                                                                                                                      |
| Minimum payments fall behind    | A cash-flow shortfall and a card minimum below starting interest. Inspect borrowing in wealth forecasts and growing unpaid balances in Debt payoff. This case intentionally does not become debt-free.                                              |
| Weekly and annual cash flow     | Weekly wages and groceries, quarterly freelance income, annual insurance. Verify monthly equivalents; annual bills are spread over the model's monthly plan.                                                                                        |
| Direct income without checking  | Income routes directly to expenses, debt and saving/investment accounts. Choose a different visual center during import; a checking account is not required.                                                                                        |
| Investment compounding lab      | Compare return assumptions, volatility, Markov versus Monte Carlo, portfolio fees, inflation, target probabilities and 1–50-year horizons. Investment accounts share the selected benchmark; their names do not create asset-level diversification. |
| Cash reserve yields             | Multiple checking/savings accounts at different entered yields. Compare cash interest with investment returns; deposit rates are synthetic.                                                                                                         |
| Starting overdraft recovery     | A negative checking balance, positive reserves and loans. Observe opening borrowing and the effect of the shortfall borrowing APR.                                                                                                                  |
| One loan same strategy          | An honest tie: both priorities must repay the same single debt. The interface explains the identical path.                                                                                                                                          |
| Debt-free starting point        | Positive cash, savings and investments with no loan nodes. Wealth models work; Debt payoff is disabled.                                                                                                                                             |
| Scheduled savings and investing | Import a $200/month savings transfer and a 40% investment transfer. Set extra investing to 0% to isolate scheduled contributions; toggle scheduled investment transfers off to compare.                                                             |

## A debt comparison that visibly differs

Select **Debt strategy showdown**, choose **Debt payoff**, and keep gross income / 20% tax. All three loans must remain selected. Neither the comparison nor the sample needs manual edits.

| Extra surplus toward debt | Monthly payment budget | Avalanche                     | Snowball                      |
| ------------------------- | ---------------------: | ----------------------------- | ----------------------------- |
| 100%                      |                   $680 | 35 months; $3,373.73 interest | 36 months; $3,890.15 interest |
| 50%                       |                   $545 | 46 months; $4,794.02 interest | 47 months; $5,413.39 interest |

The loans start at $2,000 / 4% APR / $60 minimum, $6,000 / 24% APR / $150 minimum, and $12,000 / 9% APR / $200 minimum. Gross income is $3,600 and living costs are $2,200. Take-home is $2,880, leaving $270 after $410 of minimums. Thus the payment budget is `$410 + allocation × $270`. These expected outcomes are checked against the real engine.

## Scheduled transfer columns

`MonthlyTransfer` is a fixed USD/month contribution to a SAVINGS or INVESTMENT node. `TransferPercent` is a percentage of the after-bill surplus remaining after fixed transfers. Supply only one per destination. Review can map and edit both columns. Transfers move money into accounts; they do not count as living expenses or create additional wealth.

The scheduled example has $2,520/month after bills: $200 goes to savings, then 40% of $2,320 = $928 goes to investments, leaving $1,392 unassigned. The extra-investing slider applies to that remainder. Insufficient surplus caps transfers; borrowing is not used to manufacture contributions.

## Further presentation steps

Use the graph's arrow/Shift/Command/Control selection, box selection with edge panning, middle-button pan, group dragging, alternate visual centers, fullscreen model button, duplication, plan/what-if purpose and Undo. Compare a whole group with a custom selection to demonstrate that unselected income and routes are excluded.

The CSV demonstrates the six spreadsheet-importable node types. To show illiquid property, add an **ASSET** through the graph's Add node control, enter a value and growth/depreciation rate, and explicitly include it in the simulation selection. Property is balance-only and has no cash-flow routes. Export a scenario CSV to preserve all nodes, connections and layout; export results CSV to review the selected model's figures in Excel.
