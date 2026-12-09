# Investment market workspace

Built a research workspace around fetched US stock/ETF and USD crypto histories. Kept research watchlists separate from holdings, transactions and forecasts. Prices are provider observations, not a simulated trading feed; the interface does not submit orders.

## Research and chart controls

- Added 122 curated US stock/fund names and 50 crypto names as discovery suggestions. These are examples, not a whitelist. Provider search finds additional company names/tickers and USD crypto pairs. Exact valid ticker lookup remains available when search has no result.
- Added profile-scoped watchlists with a 24-instrument limit, preserving empty lists and storage-error feedback. Loaded pages of eight plus the selected research instrument and up to three compared instruments: at most 12 chart requests, three concurrent. Watchlists do not add assets to net worth.
- Added a large chart carousel and scrolling fetched-price rail. Labeled their change as **1M price movement**, calculated from the first and last returned monthly observations. Did not label it today's move, a live quote, total return or a market-wide breadth statistic.
- Added graph-paper rules behind each mini chart, with major/minor lines in both themes. Animated path drawing and carousel movement without inventing price ticks. Paused autoplay on hover, keyboard focus, hidden documents and reduced-motion preference; exposed manual navigation and a motion toggle.
- Added D3 line/area research charts with 1D, 5D, 1M, 6M, 1Y and 5Y ranges; wheel zoom, drag pan, reset, crosshair, touch inspection and keyboard observation selection. Added price/percentage views, a trailing 20-observation simple moving average and raw-USD CSV export. Kept sub-cent precision for small crypto prices. Used actual dates and closing-price labels; no invented OHLC candles or volume.
- Matched comparison series on actual shared daily dates and indexed each starting observation to 100. Rejected incompatible or non-finite normalization. Compared price changes rather than claiming total returns. Preserved compared symbols across pages within the request budget.
- Sized the D3 portfolio map by actual available holding valuations. Omitted unpriced positions from weights and never treated the research watchlist as an owned portfolio. Routed **Add to holdings** to the existing form for user confirmation; merely opening a chart creates no position.

## Provider and cache boundaries

Reused Yahoo Finance through the installed `yfinance` client. Added no paid data service or API key. Source observations can be delayed or unavailable. Calendar charts reuse the existing daily/full-history price cache (24 hours); 1D/5D intraday chart snapshots cache for five minutes. Stock/crypto chart cache identities are separate. Preserved up to 2,000 daily observations for five-year crypto histories and 1,500 for stock histories.

Bounded the server chart cache to 256 snapshots, stock history cache to 200 symbols, discovery search by format/result limits/cache/request budgets, and the browser desk cache to 80 entries. Shared pending browser consumers so cancelling one observer does not cancel another. Aborted obsolete and timed-out requests. Kept last-fetched desk histories during short outages for up to 24 hours, retaining original fetch timestamps and explicit cached/error markers; never drew substitute prices. Display-currency conversion applies to chart labels and instrument values; underlying holdings and CSV data remain USD.

Added read-only routes:

| Java application route | Python data route | Purpose |
| --- | --- | --- |
| `/api/v1/market/stocks/search?q=…` | `/api/stocks/search?q=…` | Bounded US listing / USD crypto discovery |
| `/api/v1/market/stocks/{symbol}/chart?period=…` | `/api/stocks/{symbol}/chart?period=…` | Validated stock closing history |
| `/api/v1/market/crypto/{symbol}/chart?period=…` | `/api/crypto/{symbol}/chart?period=…` | Validated USD crypto history |

Kept write endpoints and private nested routes authenticated. Added no account data to public quote caches. Deployment and any commercial feed/distribution arrangements remain separate from these code changes.

## Verification

Added pure tests for catalog coverage, watchlist scope/empty/deduplicated states, parser validation, concurrency, shared-request cancellation, cache bounds, outage fallback, comparisons, moving averages, range statistics and tiny-price formatting. Backend tests cover symbol/search validation, route forwarding/security, chart periods and cache behavior.

Run the isolated browser check with:

```powershell
node frontend/scripts/qa/node-graph-browser-audit.cjs --investment-workspace
```

Set `AUDIT_BROWSER` to the Brave executable to select Brave; Edge is the default. The browser audit uses explicitly synthetic observations in a disposable profile and tests search, watchlist add/remove/reload, carousel motion, graph-paper rules, stock/crypto ranges, zoom/reset, percentage/SMA views, pointer/keyboard inspection, CSV, comparisons, the holding-form bridge, reduced motion and 320/390/768/1024-pixel layouts in light/dark themes.

Separately checked the installed provider using isolated temporary app and yfinance caches: NVIDIA name search returned US results, SPY returned a real monthly USD stock history, and BTC returned a real monthly USD crypto history. Existing user caches/databases were not used. No running localhost stack was available for a full live-stack request; backend proxy/security tests used mocked HTTP, and the browser audit used its isolated local server.
