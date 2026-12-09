import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { API_BASE } from '../common/finance';
import { instrumentKey, MAX_VISIBLE_MARKETS, parseWatchlist } from './market-desk-data';
import { createMarketLoader, MARKET_CACHE_TTL, type Instrument, type MarketSnapshot } from './market-desk-model';
const loader = createMarketLoader((url, options) => fetch(url, options), API_BASE);
interface DeskState { scope: string; key: string; snapshots: Record<string, MarketSnapshot>; errors: Record<string, string>; loading: boolean }

// Loaded only the visible page and active instrument; cancelled obsolete consumers without disrupting shared requests.
export function useMarketDeskData(instruments: Instrument[], scope: string) {
  const serialized = JSON.stringify(instruments.slice(0, MAX_VISIBLE_MARKETS));
  const list = useMemo(() => parseWatchlist(JSON.parse(serialized)), [serialized]);
  const key = `${scope}|${list.map(instrumentKey).join(',')}`;
  const [state, setState] = useState<DeskState>({ scope, key: '', snapshots: {}, errors: {}, loading: false });
  const [revision, setRevision] = useState({ value: 0, force: false });
  const usedRevision = useRef(0);
  const lastRefresh = useRef({ scope: '', at: -Infinity });
  const lastAuto = useRef(Date.now());
  const refresh = useCallback(() => {
    if (lastRefresh.current.scope === scope && Date.now() - lastRefresh.current.at < 10000) return false;
    lastRefresh.current = { scope, at: Date.now() };
    setRevision(value => ({ value: value.value + 1, force: true }));
    return true;
  }, [scope]);
  useEffect(() => {
    const controller = new AbortController();
    const force = usedRevision.current !== revision.value && revision.force;
    usedRevision.current = revision.value;
    const keys = new Set(list.map(instrumentKey));
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      setState(previous => ({ scope, key, snapshots: previous.scope === scope ? Object.fromEntries(Object.entries(previous.snapshots).filter(([id]) => keys.has(id))) : {}, errors: {}, loading: list.length > 0 }));
      await Promise.all(list.map(async instrument => {
        const id = instrumentKey(instrument);
        try {
          const snapshot = await loader.load(instrument, controller.signal, force);
          if (controller.signal.aborted) return;
          setState(previous => previous.key !== key ? previous : { ...previous, snapshots: { ...previous.snapshots, [id]: snapshot } });
        } catch (failure) {
          if (controller.signal.aborted) return;
          const error = failure instanceof Error ? failure.message : 'Chart unavailable.';
          setState(previous => previous.key !== key ? previous : { ...previous, errors: { ...previous.errors, [id]: error }, snapshots: previous.snapshots[id] ? { ...previous.snapshots, [id]: { ...previous.snapshots[id], stale: true, error } } : previous.snapshots });
        }
      }));
      if (!controller.signal.aborted) setState(previous => previous.key !== key ? previous : { ...previous, loading: false });
    });
    return () => controller.abort();
  }, [key, list, scope, revision]);
  useEffect(() => {
    const check = () => {
      if (!document.hidden && Date.now() - lastAuto.current >= MARKET_CACHE_TTL) {
        lastAuto.current = Date.now(); setRevision(value => ({ value: value.value + 1, force: false }));
      }
    };
    const timer = window.setInterval(check, 60000);
    document.addEventListener('visibilitychange', check);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, []);
  const current = state.key === key;
  const errors = current ? state.errors : {};
  return { snapshots: current ? state.snapshots : {}, errors, loading: current ? state.loading : list.length > 0, error: Object.keys(errors).length ? `${Object.keys(errors).length} market ${Object.keys(errors).length === 1 ? 'chart is' : 'charts are'} unavailable. Last fetched values are marked where available.` : '', refresh };
}
