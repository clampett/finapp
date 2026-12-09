import type { Instrument } from './market-desk-model';
export type { Instrument } from './market-desk-model';

export const MAX_WATCHLIST = 24;
export const MAX_VISIBLE_MARKETS = 12;
export const instrumentKey = (instrument: Pick<Instrument, 'kind' | 'symbol'>) =>
  `${instrument.kind}:${instrument.symbol}`;

// Curated discovery names without treating the list as a guarantee of provider availability or a trading recommendation.
const stockGroups: Record<string, string[]> = {
  'Broad market ETFs': [
    'SPY|SPDR S&P 500 ETF',
    'QQQ|Invesco QQQ Trust',
    'DIA|SPDR Dow Jones Industrial Average ETF',
    'IWM|iShares Russell 2000 ETF',
    'VOO|Vanguard S&P 500 ETF',
    'VTI|Vanguard Total Stock Market ETF',
    'VT|Vanguard Total World Stock ETF',
    'VXUS|Vanguard Total International Stock ETF',
  ],
  Technology: [
    'AAPL|Apple',
    'MSFT|Microsoft',
    'GOOGL|Alphabet',
    'AMZN|Amazon',
    'META|Meta Platforms',
    'ORCL|Oracle',
    'CRM|Salesforce',
    'ADBE|Adobe',
    'NOW|ServiceNow',
    'IBM|IBM',
    'INTU|Intuit',
    'PLTR|Palantir Technologies',
    'SHOP|Shopify',
    'UBER|Uber Technologies',
    'SNOW|Snowflake',
    'CRWD|CrowdStrike',
    'PANW|Palo Alto Networks',
    'DDOG|Datadog',
    'NET|Cloudflare',
    'ZS|Zscaler',
  ],
  Semiconductors: [
    'NVDA|NVIDIA',
    'AMD|Advanced Micro Devices',
    'AVGO|Broadcom',
    'INTC|Intel',
    'QCOM|Qualcomm',
    'MU|Micron Technology',
    'TXN|Texas Instruments',
    'AMAT|Applied Materials',
    'LRCX|Lam Research',
    'KLAC|KLA',
    'ASML|ASML Holding ADR',
    'TSM|Taiwan Semiconductor ADR',
    'SMH|VanEck Semiconductor ETF',
    'SOXX|iShares Semiconductor ETF',
  ],
  Financials: [
    'JPM|JPMorgan Chase',
    'BAC|Bank of America',
    'WFC|Wells Fargo',
    'C|Citigroup',
    'GS|Goldman Sachs',
    'MS|Morgan Stanley',
    'BLK|BlackRock',
    'SCHW|Charles Schwab',
    'V|Visa',
    'MA|Mastercard',
    'AXP|American Express',
    'BRK-B|Berkshire Hathaway Class B',
    'COIN|Coinbase Global',
    'PYPL|PayPal',
  ],
  Healthcare: [
    'JNJ|Johnson & Johnson',
    'UNH|UnitedHealth Group',
    'LLY|Eli Lilly',
    'PFE|Pfizer',
    'MRK|Merck',
    'ABBV|AbbVie',
    'ABT|Abbott Laboratories',
    'TMO|Thermo Fisher Scientific',
    'AMGN|Amgen',
    'GILD|Gilead Sciences',
    'ISRG|Intuitive Surgical',
    'CVS|CVS Health',
  ],
  Consumer: [
    'TSLA|Tesla',
    'WMT|Walmart',
    'COST|Costco Wholesale',
    'TGT|Target',
    'HD|Home Depot',
    'LOW|Lowe’s',
    'MCD|McDonald’s',
    'SBUX|Starbucks',
    'NKE|Nike',
    'KO|Coca-Cola',
    'PEP|PepsiCo',
    'PG|Procter & Gamble',
    'NFLX|Netflix',
    'DIS|Walt Disney',
    'BKNG|Booking Holdings',
    'ABNB|Airbnb',
  ],
  'Energy & materials': [
    'XOM|Exxon Mobil',
    'CVX|Chevron',
    'COP|ConocoPhillips',
    'SLB|SLB',
    'OXY|Occidental Petroleum',
    'LIN|Linde',
    'FCX|Freeport-McMoRan',
    'NEM|Newmont',
    'GLD|SPDR Gold Shares',
    'SLV|iShares Silver Trust',
  ],
  Industrials: [
    'CAT|Caterpillar',
    'DE|Deere & Company',
    'GE|GE Aerospace',
    'BA|Boeing',
    'RTX|RTX',
    'LMT|Lockheed Martin',
    'HON|Honeywell',
    'UPS|United Parcel Service',
    'FDX|FedEx',
    'UNP|Union Pacific',
  ],
  'Income & sectors': [
    'AGG|iShares Core U.S. Aggregate Bond ETF',
    'BND|Vanguard Total Bond Market ETF',
    'TLT|iShares 20+ Year Treasury Bond ETF',
    'SHY|iShares 1–3 Year Treasury Bond ETF',
    'VNQ|Vanguard Real Estate ETF',
    'SCHD|Schwab U.S. Dividend Equity ETF',
    'VIG|Vanguard Dividend Appreciation ETF',
    'XLK|Technology Select Sector SPDR',
    'XLF|Financial Select Sector SPDR',
    'XLE|Energy Select Sector SPDR',
    'XLV|Health Care Select Sector SPDR',
    'XLI|Industrial Select Sector SPDR',
    'XLP|Consumer Staples Select Sector SPDR',
    'XLY|Consumer Discretionary Select Sector SPDR',
    'XLU|Utilities Select Sector SPDR',
    'XLB|Materials Select Sector SPDR',
    'XLC|Communication Services Select Sector SPDR',
    'XLRE|Real Estate Select Sector SPDR',
  ],
};
const cryptoNames = [
  'BTC|Bitcoin',
  'ETH|Ethereum',
  'SOL|Solana',
  'BNB|BNB',
  'XRP|XRP',
  'ADA|Cardano',
  'DOGE|Dogecoin',
  'AVAX|Avalanche',
  'LINK|Chainlink',
  'DOT|Polkadot',
  'LTC|Litecoin',
  'BCH|Bitcoin Cash',
  'UNI|Uniswap',
  'ATOM|Cosmos',
  'XLM|Stellar',
  'ETC|Ethereum Classic',
  'NEAR|NEAR Protocol',
  'ICP|Internet Computer',
  'FIL|Filecoin',
  'AAVE|Aave',
  'ALGO|Algorand',
  'HBAR|Hedera',
  'VET|VeChain',
  'SUI|Sui',
  'APT|Aptos',
  'ARB|Arbitrum',
  'OP|Optimism',
  'INJ|Injective',
  'IMX|Immutable',
  'GRT|The Graph',
  'RENDER|Render',
  'THETA|Theta Network',
  'LDO|Lido DAO',
  'CRV|Curve DAO',
  'SNX|Synthetix',
  'USDT|Tether',
  'USDC|USD Coin',
  'DAI|Dai',
  'SHIB|Shiba Inu',
  'PEPE|Pepe',
  'TON|Toncoin',
  'XMR|Monero',
  'ZEC|Zcash',
  'ENA|Ethena',
  'JUP|Jupiter',
  'PYTH|Pyth Network',
  'SEI|Sei',
  'STX|Stacks',
  'TRX|TRON',
  'TAO|Bittensor',
];
export const MARKET_CATALOG: Instrument[] = [
  ...Object.entries(stockGroups).flatMap(([sector, rows]) =>
    rows.map((row) => {
      const [symbol, name] = row.split('|');
      return { symbol, name, kind: 'stock' as const, sector };
    }),
  ),
  ...cryptoNames.map((row) => {
    const [symbol, name] = row.split('|');
    return { symbol, name, kind: 'crypto' as const, sector: 'Digital assets' };
  }),
];
export const DEFAULT_WATCHLIST = [
  'stock:SPY',
  'stock:QQQ',
  'stock:DIA',
  'stock:AAPL',
  'stock:MSFT',
  'stock:NVDA',
  'crypto:BTC',
  'crypto:ETH',
  'crypto:SOL',
].map((key) => MARKET_CATALOG.find((item) => instrumentKey(item) === key)!);

export function normalizeInstrument(value: unknown): Instrument | null {
  const item = value as Partial<Instrument> | null;
  if (!item || (item.kind !== 'stock' && item.kind !== 'crypto') || typeof item.symbol !== 'string')
    return null;
  const symbol = item.symbol.trim().toUpperCase();
  if (!(item.kind === 'stock' ? /^[A-Z0-9][A-Z0-9.\-]{0,9}$/ : /^[A-Z0-9]{1,15}$/).test(symbol))
    return null;
  const name = typeof item.name === 'string' ? item.name.trim().slice(0, 120) : symbol;
  const sector = typeof item.sector === 'string' ? item.sector.trim().slice(0, 60) : undefined;
  return { symbol, kind: item.kind, name: name || symbol, ...(sector ? { sector } : {}) };
}
export function filterCatalog(
  query: string,
  kind?: Instrument['kind'] | 'all',
  limit = 24,
): Instrument[] {
  const words = query.trim().toLocaleLowerCase('en-US').split(/\s+/).filter(Boolean);
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.min(100, Math.floor(limit))) : 24;
  return MARKET_CATALOG.filter(
    (item) =>
      (!kind || kind === 'all' || item.kind === kind) &&
      words.every((word) =>
        `${item.symbol} ${item.name} ${item.sector}`.toLocaleLowerCase('en-US').includes(word),
      ),
  )
    .sort(
      (a, b) =>
        Number(b.symbol.toLowerCase() === query.trim().toLowerCase()) -
        Number(a.symbol.toLowerCase() === query.trim().toLowerCase()),
    )
    .slice(0, safeLimit);
}
export function parseWatchlist(raw: unknown): Instrument[] {
  if (!Array.isArray(raw)) return [];
  const found = new Map<string, Instrument>();
  for (const value of raw.slice(0, 200)) {
    const item = normalizeInstrument(value);
    if (item && !found.has(instrumentKey(item))) found.set(instrumentKey(item), item);
    if (found.size === MAX_WATCHLIST) break;
  }
  return [...found.values()];
}
const watchlistKey = (scope: string) => `finapp-market-watchlist-v1:${scope}`;
// Preserved an intentionally empty watchlist and kept discovery separate from actual portfolio holdings.
export function readWatchlist(scope: string): Instrument[] {
  try {
    const raw = localStorage.getItem(watchlistKey(scope));
    return raw === null ? [...DEFAULT_WATCHLIST] : parseWatchlist(JSON.parse(raw));
  } catch {
    return [...DEFAULT_WATCHLIST];
  }
}
export function saveWatchlist(scope: string, instruments: Instrument[]) {
  const next = parseWatchlist(instruments);
  localStorage.setItem(watchlistKey(scope), JSON.stringify(next));
  return next;
}
