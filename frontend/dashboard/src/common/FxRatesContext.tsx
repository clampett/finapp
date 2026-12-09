import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { API_BASE } from './finance';
import { FX_CACHE_KEY, parseFxQuotes, readFxCache, type CurrencyQuote } from './fx-rates';

const FxContext = createContext({
  quotes: [] as CurrencyQuote[],
  now: 0,
  loading: false,
  error: '',
  refresh: async () => {},
});
export const useFxRates = () => useContext(FxContext);

// Shared one public quote cache between Settings, balance labels and the converter; retained validated last-fetched rates during outages.
export function FxRatesProvider({ children }: { children: ReactNode }) {
  const [quotes, setQuotes] = useState(readFxCache);
  const [now, setNow] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const lastAttempt = useRef(-Infinity);
  const refresh = useCallback(async () => {
    if (request.current || Date.now() - lastAttempt.current < 5000) return;
    const controller = new AbortController();
    request.current = controller;
    lastAttempt.current = Date.now();
    setNow(lastAttempt.current);
    setLoading(true);
    const timeout = window.setTimeout(() => controller.abort('timeout'), 15000);
    try {
      const response = await fetch(`${API_BASE}/market/currencies`, { signal: controller.signal });
      if (!response.ok) throw Error('Exchange rates could not be refreshed.');
      const body: unknown = await response.json();
      const incoming = parseFxQuotes(body);
      if (!incoming.length) throw Error('No valid exchange rates were returned.');
      if (controller.signal.aborted) return;
      setQuotes((previous) => {
        const combined = new Map(parseFxQuotes(previous).map((q) => [q.code, q]));
        for (const q of incoming)
          if (
            !combined.has(q.code) ||
            Date.parse(q.as_of) >= Date.parse(combined.get(q.code)!.as_of)
          )
            combined.set(q.code, q);
        const next = [...combined.values()];
        return next;
      });
      setError(
        incoming.length < 9
          ? 'Some currencies were not refreshed. Their last fetched rates remain available where possible.'
          : '',
      );
    } catch (failure) {
      if (controller.signal.reason !== 'unmounted') {
        setQuotes((previous) => parseFxQuotes(previous));
        setError(
          failure instanceof Error && !controller.signal.aborted
            ? failure.message
            : 'Exchange rates took too long to respond.',
        );
      }
    } finally {
      window.clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        if (controller.signal.reason !== 'unmounted') setLoading(false);
      }
    }
  }, []);
  useEffect(() => {
    if (quotes.length)
      try {
        localStorage.setItem(FX_CACHE_KEY, JSON.stringify(quotes));
      } catch {
        /* Retained in-memory quotes when browser storage was unavailable. */
      }
  }, [quotes]);
  useEffect(() => {
    const startup = window.setTimeout(() => void refresh(), 0);
    const visible = () => {
      if (!document.hidden && Date.now() - lastAttempt.current >= 60000) void refresh();
    };
    const stored = (event: StorageEvent) => {
      if (event.key === FX_CACHE_KEY || event.key === null) setQuotes(readFxCache());
    };
    const timer = window.setInterval(visible, 60000);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', visible);
    window.addEventListener('storage', stored);
    return () => {
      window.clearTimeout(startup);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', visible);
      window.removeEventListener('storage', stored);
      request.current?.abort('unmounted');
      request.current = null;
      lastAttempt.current = -Infinity;
    };
  }, [refresh]);
  const value = useMemo(
    () => ({ quotes, loading, error, refresh, now }),
    [quotes, loading, error, refresh, now],
  );
  return <FxContext.Provider value={value}>{children}</FxContext.Provider>;
}
