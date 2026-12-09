# Portfolio allocation screening

Reviewed PR #91 on the `diversification` branch. The Investments panel uses owned, priced securities from the existing holdings ledger. Research watchlists, graph accounts, personal property and what-if scenarios are excluded. This prevents double counting and keeps a holdings classification screen separate from graph simulations.

## Values and display

Each input is shares multiplied by the available USD quote, falling back to the holding's saved price. Duplicate ticker lots are combined. Missing, zero or invalid valuations are excluded and disclosed; a positive sub-cent position is preserved. Percentages use the included USD total, so changing display currency changes the formatted total without changing allocation weights or persisted balances.

The component is reset on workspace changes, cancels superseded requests, and hides the previous portfolio's result while the next result loads. Errors offer a retry. Response shapes and percentage bounds are validated before rendering.

## Classification and limitations

Common funds have explicit profiles. Other securities use cached Yahoo instrument metadata. Sector funds retain their identified sector. Commodity and trading funds are classified separately and are not automatically exempted from position concentration. Unsupported instruments or incomplete metadata remain unclassified; they are never silently converted into ordinary stocks. Any unclassified holding withholds the score.

Fund percentages are reported as **Funds (no sector look-through)** when underlying sectors are unavailable. This label does not assert that those funds are diversified. The check does not measure fund overlap, underlying issuer counts, correlation, duration, leverage or suitability. Asset type and sector classifications are approximate summaries, not a covariance model. A missing international allocation alert means none was identified, not that all holdings are exclusively domestic.

## Score calculation

The score is a transparent application heuristic, not an empirically validated risk measure. It starts at 100 and subtracts:

- For the largest flagged individual or specialized position above 25%: up to 35 points, calculated as `round((weight - 0.25) * 60)`.
- For the largest identified sector above 40%: up to 20 points, calculated as `round((sectorWeight - 0.40) * 40)`.
- For fewer than five holdings without funds: five points per missing holding. Funds suppress this count penalty because wrapper count is not underlying issuer count.
- Ten points each when no bond or international allocation is identified.

The result is floored at zero. A dominant individual/specialized position above 50% caps it at 49; an identified sector above 40% caps it at 74. Ratings use 75 and 50 as thresholds. Missing classification returns a null score and an incomplete classification label. None of these numbers feeds Monte Carlo, Markov or debt payoff calculations.

## Availability and request bounds

Requests accept at most 25 unique tickers, 100 input lots, 4,096 characters, and a positive finite total up to 1,000 trillion USD. Validation runs before provider lookups. Public requests share in-flight ticker work; six workers and at most 32 outstanding tasks bound provider activity. Each response waits at most eight seconds, below the Java proxy's 12-second read timeout. Saturation or slow lookups produce unclassified exposure rather than invented data. Positive profiles expire after 24 hours; failed lookups pause for ten minutes. Known and cached profiles remain usable during saturation.

## Regression coverage

Python tests cover parser limits, duplicate lots, classification, sector and specialized funds, unknown exposure, score thresholds, expiry, provider failure, queue saturation and concurrent request sharing. Frontend tests cover fractional values, malformed responses, display currency, portfolio changes, cancellation, error/retry rendering and removed holdings. The existing Java controller and security tests cover encoded forwarding, upstream errors, public reads and protected nested routes.


## Review validation

The full frontend suite passed 504 tests; the Python suite passed 350 tests; the Java market controller and security suites passed 28 tests. Production build and lint completed successfully (existing lint warnings remain). The expanded Investments audit passed in Brave using an isolated browser profile and synthetic quote/classification fixtures. It exercised duplicate lots, display currency, retry/error and empty states alongside the existing chart, watchlist, responsive layout and motion checks. No live portfolio records were used or changed.
