import { useEffect, useState } from 'react';
import { API_BASE, dollars } from '../common/finance';

export interface Position {
  symbol: string;
  value: number;
}

interface Share {
  name: string;
  percent: number;
}

interface Warning {
  level: 'high' | 'medium' | 'info';
  code: string;
  message: string;
}

interface Result {
  score: number;
  rating: string;
  total_value: number;
  by_type: Share[];
  by_sector: Share[];
  warnings: Warning[];
  unclassified: string[];
}

interface Outcome {
  query: string;
  result?: Result;
  error?: string;
}

const isShares = (value: unknown): value is Share[] =>
  Array.isArray(value) &&
  value.every((item) => typeof item?.name === 'string' && Number.isFinite(item?.percent));

function isResult(value: unknown): value is Result {
  if (!value || typeof value !== 'object') return false;
  const result = value as Partial<Result>;
  return (
    Number.isFinite(result.score) &&
    typeof result.rating === 'string' &&
    Number.isFinite(result.total_value) &&
    isShares(result.by_type) &&
    isShares(result.by_sector) &&
    Array.isArray(result.warnings) &&
    result.warnings.every((w) => typeof w?.message === 'string') &&
    Array.isArray(result.unclassified)
  );
}

const LABEL = 'text-[9px] text-(--ui-text-a9b7ce) tracking-[1.7px] font-semibold mb-2';
const CARD =
  'p-[18px_19px] bg-surface border border-(--ui-border-283145) rounded-[11px] flex flex-col gap-2.5 max-[760px]:p-3.5';

const levelStyle = {
  high: { label: 'High risk', tone: 'text-coral' },
  medium: { label: 'Worth a look', tone: 'text-coral' },
  info: { label: 'Note', tone: 'text-muted' },
};

function Bars({ title, items }: { title: string; items: Share[] }) {
  return (
    <div className={CARD}>
      <span className="text-[11px] text-(--ui-text-9cacbf)">{title}</span>
      {items.map((item) => (
        <div key={item.name}>
          <div className="flex justify-between text-xs text-text">
            <span>{item.name}</span>
            <span>{item.percent.toFixed(1)}%</span>
          </div>
          <div className="h-2 bg-(--ui-surface-1b2535) rounded-full overflow-hidden mt-1.5">
            <div
              className="h-full bg-primary rounded-full transition-all"
              style={{ width: `${Math.min(100, Math.max(0, item.percent))}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export function Diversification({ positions }: { positions: Position[] }) {
  // Sent each holding's dollar value so Python only has to look up its type and sector.
  const query = positions
    .filter((p) => Number.isFinite(p.value) && p.value > 0)
    .map((p) => `${p.symbol}:${p.value.toFixed(2)}`)
    .sort()
    .join(',');
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    // Waited briefly so typing shares does not send a request for every keystroke.
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(
          `${API_BASE}/market/diversification?holdings=${encodeURIComponent(query)}`,
          { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]) },
        );
        const body = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            typeof body?.detail === 'string'
              ? body.detail
              : `Could not check your portfolio (${response.status}).`,
          );
        }
        if (!isResult(body)) throw new Error('The diversification check returned bad data.');
        if (!controller.signal.aborted) setOutcome({ query, result: body });
      } catch (err) {
        if (controller.signal.aborted) return;
        setOutcome({
          query,
          error:
            err instanceof Error && err.name !== 'TimeoutError'
              ? err.message
              : 'The diversification check took too long. Try again.',
        });
      }
    }, 500);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const result = query ? outcome?.result : undefined;
  const error = query && outcome?.query === query ? outcome.error : undefined;
  const updating = Boolean(query) && !error && outcome?.query !== query;

  return (
    <section className="flex flex-col gap-4 mb-6" aria-label="Portfolio diversification">
      <div>
        <div className={LABEL}>DIVERSIFICATION</div>
        <h3 className="text-[17px] font-semibold tracking-[-0.2px] text-text m-0">
          Portfolio diversification check
        </h3>
        <p className="text-xs text-(--ui-text-8998b0) m-0 mt-1.5">
          Spreading your money across different companies, sectors, and kinds of investments
          lowers the damage any one of them can do.
        </p>
      </div>
      {!query && (
        <p className="text-xs text-(--ui-text-8998b0) m-0">
          Add a stock to your holdings above to see how spread out your portfolio is.
        </p>
      )}
      {query && !result && !error && (
        <div className="flex items-center gap-2 text-(--ui-text-91a3bd) text-[13px]" role="status">
          <span className="stock-loading-spinner" aria-hidden="true" />
          Checking your portfolio…
        </div>
      )}
      {error && (
        <p className="text-xs text-coral m-0 negative" role="alert">
          {error}
        </p>
      )}
      {result && (
        <>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,260px))] gap-3.5">
            <div className={CARD}>
              <span className="text-[11px] text-(--ui-text-9cacbf)">Diversification score</span>
              <strong className="text-[clamp(20px,2vw,28px)] tracking-[-0.7px] font-semibold text-text">
                {result.score} / 100
              </strong>
              <small
                className={`text-[11px] ${result.score >= 75 ? 'text-mint' : result.score >= 50 ? 'text-text' : 'text-coral'}`}
              >
                {result.rating}
                {updating ? ' · updating…' : ''}
              </small>
              <small className="text-[10px] text-(--ui-text-73839a)">
                Based on {dollars(result.total_value)} in stocks
              </small>
            </div>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-3.5">
            <Bars title="By type of investment" items={result.by_type} />
            <Bars title="By sector" items={result.by_sector} />
          </div>
          {result.warnings.length > 0 ? (
            <ul className="m-0 p-0 list-none flex flex-col gap-2.5" aria-label="Warnings">
              {result.warnings.map((warning, index) => {
                const style = levelStyle[warning.level] ?? levelStyle.info;
                return (
                  <li
                    key={`${warning.code}-${index}`}
                    className="text-xs text-text p-[12px_14px] bg-surface border border-(--ui-border-283145) rounded-[11px]"
                  >
                    <strong className={`mr-2 ${style.tone}`}>{style.label}</strong>
                    {warning.message}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-xs text-mint m-0 positive">
              Nothing stands out. Your money is spread out well.
            </p>
          )}
          {result.unclassified.length > 0 && (
            <p className="text-[11px] text-(--ui-text-73839a) m-0">
              We could not look up the type or sector of {result.unclassified.join(', ')}, so{' '}
              {result.unclassified.length === 1 ? 'it is' : 'they are'} counted as plain stocks.
            </p>
          )}
        </>
      )}
      <p className="text-[11px] text-(--ui-text-73839a) leading-relaxed m-0">
        A rough guide based on each holding&apos;s type and sector, not financial advice. Only your
        stock holdings are included.
      </p>
    </section>
  );
}
