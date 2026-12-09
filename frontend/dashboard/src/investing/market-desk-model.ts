export interface Instrument {
  symbol: string;
  name: string;
  kind: 'stock' | 'crypto';
  sector?: string;
}
export interface MarketPoint {
  date: string;
  close: number;
}
export interface MarketSnapshot extends Instrument {
  points: MarketPoint[];
  last: number;
  change: number;
  date: string;
  fetchedAt: number;
  stale: boolean;
  interval: string;
  currency: 'USD';
  error?: string;
}
export const MARKET_CACHE_TTL = 300000;
export const MARKET_CACHE_LIMIT = 80;
export const MARKET_CACHE_STALE_LIMIT = 24 * 60 * 60 * 1000;
const aborted = () => new DOMException('Market request cancelled.', 'AbortError');

// Rejected invalid/mismatched prices instead of drawing a plausible-looking substitute line.
export function parseMarketSnapshot(
  instrument: Instrument,
  raw: unknown,
  now = Date.now(),
): MarketSnapshot {
  const value = raw as {
    symbol?: unknown;
    period?: unknown;
    currency?: unknown;
    interval?: unknown;
    stale?: unknown;
    fetched_at?: unknown;
    points?: unknown;
  } | null;
  if (
    !value ||
    value.symbol !== instrument.symbol ||
    value.period !== '1mo' ||
    value.currency !== 'USD' ||
    !Array.isArray(value.points) ||
    value.points.length < 2 ||
    value.points.length > 1500
  )
    throw Error('This market chart is unavailable or could not be read.');
  let previous = -Infinity;
  const points = value.points.map((point: unknown) => {
    const row = point as Partial<MarketPoint> | null;
    const time =
      typeof row?.date === 'string' && row.date.length <= 40 ? Date.parse(row.date) : NaN;
    if (
      !Number.isFinite(time) ||
      time <= previous ||
      typeof row?.close !== 'number' ||
      !Number.isFinite(row.close) ||
      row.close <= 0 ||
      row.close > 1e12
    )
      throw Error('This market chart contains invalid or unordered prices.');
    previous = time;
    return { date: row.date!, close: row.close };
  });
  const fetchedAt = typeof value.fetched_at === 'string' ? Date.parse(value.fetched_at) : now;
  if (!Number.isFinite(fetchedAt) || fetchedAt > now + 300000)
    throw Error('This market chart has an invalid fetch timestamp.');
  const last = points.at(-1)!;
  const change = (last.close / points[0].close - 1) * 100;
  if (!Number.isFinite(change))
    throw Error('This market chart exceeded the supported calculation range.');
  return {
    ...instrument,
    points,
    last: last.close,
    change,
    date: last.date,
    fetchedAt,
    stale: value.stale === true,
    interval: typeof value.interval === 'string' ? value.interval.slice(0, 20) : 'unknown',
    currency: 'USD',
  };
}

type Fetcher = (
  input: string,
  init: { signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
type Entry = {
  controller: AbortController;
  consumers: Set<symbol>;
  promise: Promise<MarketSnapshot>;
};
type Job = {
  signal: AbortSignal;
  run: () => Promise<MarketSnapshot>;
  resolve: (snapshot: MarketSnapshot) => void;
  reject: (reason: unknown) => void;
  cancel: () => void;
};

// Bounded provider concurrency, shared in-flight requests and an LRU cache across visible desk pages.
export function createMarketLoader(fetcher: Fetcher, base: string, now: () => number = Date.now) {
  const cache = new Map<string, { at: number; snapshot: MarketSnapshot }>();
  const pending = new Map<string, Entry>();
  const queue: Job[] = [];
  let active = 0;
  function drain() {
    while (active < 3 && queue.length) {
      const job = queue.shift()!;
      job.signal.removeEventListener('abort', job.cancel);
      if (job.signal.aborted) {
        job.reject(aborted());
        continue;
      }
      active++;
      void job
        .run()
        .then(job.resolve, job.reject)
        .finally(() => {
          active--;
          drain();
        });
    }
  }
  function schedule(signal: AbortSignal, run: Job['run']) {
    return new Promise<MarketSnapshot>((resolve, reject) => {
      if (signal.aborted) {
        reject(aborted());
        return;
      }
      if (queue.length >= 32) {
        reject(Error('Market charts are busy. Try again shortly.'));
        return;
      }
      const job: Job = {
        signal,
        run,
        resolve,
        reject,
        cancel: () => {
          const index = queue.indexOf(job);
          if (index >= 0) {
            queue.splice(index, 1);
            signal.removeEventListener('abort', job.cancel);
            reject(aborted());
          }
        },
      };
      queue.push(job);
      signal.addEventListener('abort', job.cancel, { once: true });
      drain();
    });
  }
  function load(
    instrument: Instrument,
    signal: AbortSignal,
    force = false,
  ): Promise<MarketSnapshot> {
    if (signal.aborted) return Promise.reject(aborted());
    const valid =
      instrument.kind === 'stock'
        ? /^[A-Z0-9][A-Z0-9.\-]{0,9}$/.test(instrument.symbol)
        : instrument.kind === 'crypto' && /^[A-Z0-9]{1,15}$/.test(instrument.symbol);
    if (!valid) return Promise.reject(Error('Choose a valid market symbol.'));
    const key = `${instrument.kind}:${instrument.symbol}`,
      saved = cache.get(key);
    if (saved && !force && now() - saved.at < MARKET_CACHE_TTL) {
      cache.delete(key);
      cache.set(key, saved);
      return Promise.resolve({ ...saved.snapshot, name: instrument.name });
    }
    let entry = pending.get(key);
    if (!entry || entry.controller.signal.aborted) {
      const controller = new AbortController();
      const next: Entry = {
        controller,
        consumers: new Set(),
        promise: Promise.resolve(null as never),
      };
      next.promise = schedule(controller.signal, async () => {
        const timeout = new AbortController();
        const timer = setTimeout(() => timeout.abort(), 14000);
        try {
          const response = await fetcher(
            `${base}/market/${instrument.kind === 'stock' ? 'stocks' : 'crypto'}/${encodeURIComponent(instrument.symbol)}/chart?period=1mo`,
            { signal: AbortSignal.any([controller.signal, timeout.signal]) },
          );
          if (!response.ok)
            throw Error(
              response.status === 429
                ? 'Market data is busy. Retry in a moment.'
                : `Chart unavailable (${response.status}).`,
            );
          const body = await response.json();
          if (controller.signal.aborted) throw aborted();
          if (timeout.signal.aborted) throw Error('Market history took too long to respond.');
          const snapshot = parseMarketSnapshot(instrument, body, now());
          if (!cache.has(key) && cache.size >= MARKET_CACHE_LIMIT)
            cache.delete(cache.keys().next().value!);
          cache.delete(key);
          cache.set(key, { at: now(), snapshot });
          return snapshot;
        } catch (failure) {
          // Retained a bounded previous observation on provider failures without relabeling it as newly fetched.
          if (saved && !controller.signal.aborted && now() - saved.at <= MARKET_CACHE_STALE_LIMIT)
            return {
              ...saved.snapshot,
              name: instrument.name,
              stale: true,
              error: failure instanceof Error ? failure.message : 'Chart unavailable.',
            };
          throw failure;
        } finally {
          clearTimeout(timer);
        }
      }).finally(() => {
        if (pending.get(key) === next) pending.delete(key);
      });
      pending.set(key, next);
      entry = next;
    }
    const shared = entry;
    return new Promise((resolve, reject) => {
      const token = Symbol(key);
      shared.consumers.add(token);
      const cleanup = () => {
        signal.removeEventListener('abort', cancel);
        shared.consumers.delete(token);
      };
      const cancel = () => {
        cleanup();
        reject(aborted());
        if (!shared.consumers.size) shared.controller.abort();
      };
      signal.addEventListener('abort', cancel, { once: true });
      if (signal.aborted) {
        cancel();
        return;
      }
      shared.promise
        .then(
          (snapshot) => {
            if (!signal.aborted) resolve({ ...snapshot, name: instrument.name });
          },
          (failure) => {
            if (!signal.aborted) reject(failure);
          },
        )
        .finally(cleanup);
    });
  }
  return {
    load,
    inspect: () => ({ active, queued: queue.length, cached: cache.size, pending: pending.size }),
  };
}
