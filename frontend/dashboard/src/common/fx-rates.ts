import { displayCurrencies, type DisplayCurrencyCode } from './display-currency';

export const currencyNames: Record<DisplayCurrencyCode, string> = {
  USD: 'US Dollar',
  EUR: 'Euro',
  GBP: 'British Pound',
  JPY: 'Japanese Yen',
  CAD: 'Canadian Dollar',
  AUD: 'Australian Dollar',
  CHF: 'Swiss Franc',
  MXN: 'Mexican Peso',
  INR: 'Indian Rupee',
  CNY: 'Chinese Yuan',
};
export interface CurrencyQuote {
  code: Exclude<DisplayCurrencyCode, 'USD'>;
  name: string;
  per_usd: number;
  usd_per_unit: number;
  change_percent: number;
  as_of: string;
}
export const FX_CACHE_KEY = 'finapp-fx-quotes-v1';
export const FX_MAX_AGE = 24 * 60 * 60 * 1000;
export const FX_STALE_AGE = 5 * 60 * 1000;

// Rejected unsupported codes, unsafe timestamps, zero/negative prices and inconsistent reciprocals before conversion.
export function validCurrencyQuote(value: unknown, now = Date.now()): value is CurrencyQuote {
  const q = value as Partial<CurrencyQuote> | null;
  if (
    !q ||
    !displayCurrencies.includes(q.code!) ||
    (q.code as string) === 'USD' ||
    typeof q.name !== 'string' ||
    q.name.length > 100
  )
    return false;
  const timestamp = typeof q.as_of === 'string' ? Date.parse(q.as_of) : NaN;
  return (
    [q.per_usd, q.usd_per_unit].every(
      (rate) => typeof rate === 'number' && Number.isFinite(rate) && rate >= 1e-9 && rate <= 1e9,
    ) &&
    typeof q.change_percent === 'number' &&
    Number.isFinite(q.change_percent) &&
    Math.abs(q.per_usd! * q.usd_per_unit! - 1) < 0.005 &&
    Number.isFinite(timestamp) &&
    timestamp <= now + 300000 &&
    now - timestamp <= FX_MAX_AGE
  );
}
export function parseFxQuotes(value: unknown, now = Date.now()): CurrencyQuote[] {
  if (!Array.isArray(value) || value.length > 20) return [];
  const found = new Map<string, CurrencyQuote>();
  for (const item of value)
    if (validCurrencyQuote(item, now) && !found.has(item.code)) found.set(item.code, item);
  return [...found.values()];
}
export function readFxCache(): CurrencyQuote[] {
  try {
    return parseFxQuotes(JSON.parse(localStorage.getItem(FX_CACHE_KEY) ?? 'null'));
  } catch {
    return [];
  }
}
export function rateFor(code: DisplayCurrencyCode, quotes: CurrencyQuote[], now = Date.now()) {
  if (code === 'USD') return 1;
  const quote = quotes.find((q) => q.code === code && validCurrencyQuote(q, now));
  return quote?.per_usd ?? null;
}
// Used one USD bridge for both directions and all cross-currency pairs; rounded only in the UI.
export function fxConversion(
  amount: number,
  from: DisplayCurrencyCode,
  to: DisplayCurrencyCode,
  quotes: CurrencyQuote[],
  now = Date.now(),
) {
  if (
    !displayCurrencies.includes(from) ||
    !displayCurrencies.includes(to) ||
    !Number.isFinite(amount) ||
    amount < 0 ||
    amount > 1e12
  )
    return null;
  if (from === to) return { amount, rate: 1, asOf: null, stale: false };
  const source = rateFor(from, quotes, now),
    target = rateFor(to, quotes, now);
  if (source === null || target === null) return null;
  const used = quotes.filter((q) => q.code === from || q.code === to);
  const oldest = Math.min(...used.map((q) => Date.parse(q.as_of)));
  const result = (amount / source) * target;
  if (!Number.isFinite(result)) return null;
  return {
    amount: result,
    rate: target / source,
    asOf: new Date(oldest).toISOString(),
    stale: now - oldest > FX_STALE_AGE,
  };
}
export function parseConversionAmount(raw: string): number | null {
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw.trim()) || raw.length > 40) return null;
  const amount = Number(raw);
  return Number.isFinite(amount) && amount >= 0 && amount <= 1e12 ? amount : null;
}
export const formatRate = (rate: number) =>
  new Intl.NumberFormat('en-US', { maximumSignificantDigits: 8 }).format(rate);
export const fetchedTime = (stamp: string) => new Date(stamp).toLocaleString();
