export const displayCurrencies = [
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'CAD',
  'AUD',
  'CHF',
  'MXN',
  'INR',
  'CNY',
] as const;
export type DisplayCurrencyCode = (typeof displayCurrencies)[number];
export interface DisplayCurrency {
  currency: DisplayCurrencyCode;
  rate: number;
}
export const usdDisplay: DisplayCurrency = { currency: 'USD', rate: 1 };

// Kept conversion strictly in presentation; all stored balances, API inputs and CSV amounts remained USD.
export function normalizeDisplayCurrency(value: unknown): DisplayCurrency {
  const item = value as Partial<DisplayCurrency> | null;
  if (!item || !displayCurrencies.includes(item.currency as DisplayCurrencyCode))
    return { ...usdDisplay };
  if (item.currency === 'USD') return { ...usdDisplay };
  return typeof item.rate === 'number' &&
    Number.isFinite(item.rate) &&
    item.rate >= 1e-9 &&
    item.rate <= 1e9
    ? { currency: item.currency!, rate: item.rate }
    : { ...usdDisplay };
}
export const currencyStorageKey = (scope: string) => `finapp-balance-display-v2:${scope}`;
export function currencySnapshot(scope: string): string {
  try {
    const raw = localStorage.getItem(currencyStorageKey(scope));
    // Migrated earlier signed-in preferences without sharing them with matching demo IDs.
    return (
      raw ??
      (scope.startsWith('user:')
        ? localStorage.getItem(`finapp-balance-display:${scope.slice(5)}`)
        : null) ??
      ''
    );
  } catch {
    return '';
  }
}
export function parseCurrencySnapshot(raw: string): DisplayCurrency {
  try {
    return normalizeDisplayCurrency(JSON.parse(raw));
  } catch {
    return { ...usdDisplay };
  }
}
// Migrated the selected currency without reusing an earlier user-entered exchange rate.
export function currencyPreference(raw: string): DisplayCurrencyCode {
  try {
    const value = JSON.parse(raw)?.currency;
    return displayCurrencies.includes(value) ? value : 'USD';
  } catch {
    return 'USD';
  }
}
export function currencyFormatters(display: DisplayCurrency) {
  const current = normalizeDisplayCurrency(display);
  const exact = new Intl.NumberFormat('en-US', { style: 'currency', currency: current.currency });
  const whole = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: current.currency,
    maximumFractionDigits: 0,
  });
  const compact = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: current.currency,
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  return {
    ...current,
    convert: (usd: number) => usd * current.rate,
    dollars: (usd: number) => exact.format(usd * current.rate),
    money: (usd: number, shortened = false) =>
      (shortened ? compact : whole).format(usd * current.rate),
  };
}
