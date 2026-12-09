import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import {
  currencyFormatters,
  currencySnapshot,
  currencyStorageKey,
  displayCurrencies,
  currencyPreference,
  usdDisplay,
  type DisplayCurrencyCode,
} from './display-currency';
import { FxRatesProvider, useFxRates } from './FxRatesContext';
import { fetchedTime, FX_STALE_AGE, rateFor } from './fx-rates';

const eventName = 'finapp-display-currency-updated';
const defaultContext = {
  ...currencyFormatters(usdDisplay),
  scope: '',
  requestedCurrency: 'USD' as DisplayCurrencyCode,
  asOf: null as string | null,
  unavailable: false,
  stale: false,
  saveDisplay: (_value: DisplayCurrencyCode): void => {
    throw Error('Open the workspace to save a currency preference.');
  },
};
const CurrencyContext = createContext(defaultContext);
export const useCurrency = () => useContext(CurrencyContext);
export function CurrencyCode() {
  return <>{useCurrency().currency}</>;
}

// Subscribed every financial display to the active profile, including portals, memoized charts and other tabs.
export function CurrencyProvider({ scope, children }: { scope: string; children: ReactNode }) {
  return (
    <FxRatesProvider>
      <CurrencySession scope={scope}>{children}</CurrencySession>
    </FxRatesProvider>
  );
}
function CurrencySession({ scope, children }: { scope: string; children: ReactNode }) {
  const { quotes, now } = useFxRates();
  const raw = useSyncExternalStore(
    (notify) => {
      const changed = () => notify();
      window.addEventListener(eventName, changed);
      window.addEventListener('storage', changed);
      return () => {
        window.removeEventListener(eventName, changed);
        window.removeEventListener('storage', changed);
      };
    },
    () => currencySnapshot(scope),
    () => '',
  );
  const requestedCurrency = currencyPreference(raw);
  const selectedRate = rateFor(requestedCurrency, quotes, now);
  const asOf = quotes.find((q) => q.code === requestedCurrency)?.as_of ?? null;
  const stale = !!asOf && now - Date.parse(asOf) > FX_STALE_AGE;
  // Preserved formatter identity when only quote metadata changed, avoiding unnecessary D3 canvas redraws during gestures.
  const formats = useMemo(
    () =>
      currencyFormatters(
        selectedRate === null ? usdDisplay : { currency: requestedCurrency, rate: selectedRate },
      ),
    [requestedCurrency, selectedRate],
  );
  const value = useMemo(
    () => ({
      ...formats,
      scope,
      requestedCurrency,
      asOf,
      unavailable: selectedRate === null,
      stale,
      saveDisplay: (currency: DisplayCurrencyCode) => {
        if (!displayCurrencies.includes(currency)) throw Error('Choose a supported currency.');
        if (rateFor(currency, quotes) === null)
          throw Error(
            'A fetched exchange rate is needed before this currency can be applied. Refresh rates and try again.',
          );
        // Stored the choice only; derived conversion from fetched quotes rather than any earlier manual rate.
        localStorage.setItem(currencyStorageKey(scope), JSON.stringify({ currency }));
        window.dispatchEvent(new Event(eventName));
      },
    }),
    [scope, quotes, requestedCurrency, selectedRate, asOf, stale, formats],
  );
  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function CurrencyNotice() {
  const { currency, rate, requestedCurrency, unavailable, asOf, stale } = useCurrency();
  if (currency === 'USD' && !unavailable) return null;
  return (
    <p
      className="mx-4 my-3 rounded-lg border border-border bg-surface px-4 py-2 text-xs text-muted"
      role="status"
    >
      {unavailable
        ? `${requestedCurrency} exchange rate unavailable. Showing USD until a valid rate is fetched.`
        : `Displaying ${currency} using the ${stale ? 'last available' : 'last fetched'} rate: ${rate.toLocaleString('en-US', { maximumSignificantDigits: 8 })} per USD${asOf ? ` · fetched ${fetchedTime(asOf)}` : ''}.`}{' '}
      Inputs, saved records and CSV exports remain USD.
    </p>
  );
}
