import { useEffect, useState } from 'react';
import { API_BASE } from '../common/finance';
import { useCurrency } from '../common/CurrencyContext';
import {
  diversificationQuery,
  isResult,
  type Position,
  type Result,
  type Share,
} from './diversification-model';

interface Outcome {
  query: string;
  result?: Result;
  error?: string;
}

const LABEL = 'text-[9px] text-(--ui-text-a9b7ce) tracking-[1.7px] font-semibold mb-2';
const CARD =
  'p-[18px_19px] bg-surface border border-(--ui-border-283145) rounded-[11px] flex flex-col gap-2.5 max-[760px]:p-3.5';

const levelStyle = {
  high: { label: 'High concentration', tone: 'text-coral' },
  medium: { label: 'Concentration', tone: 'text-coral' },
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
  const { dollars } = useCurrency();
  // Preserved USD inputs while formatting results with the shared display currency.
  const query = diversificationQuery(positions);
  const omitted = positions.filter((p) => !Number.isFinite(p.value) || p.value <= 0).length;
  const [attempt, setAttempt] = useState(0);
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
  }, [query, attempt]);

  const result = query && outcome?.query === query ? outcome.result : undefined;
  const error = query && outcome?.query === query ? outcome.error : undefined;
  const retryCheck = () => {
    setOutcome(null);
    setAttempt((n) => n + 1);
  };

  return (
    <section className="flex flex-col gap-4 mb-6" aria-label="Portfolio diversification">
      <div>
        <div className={LABEL}>DIVERSIFICATION</div>
        <h3 className="text-[17px] font-semibold tracking-[-0.2px] text-text m-0">
          Portfolio diversification check
        </h3>
        <p className="text-xs text-(--ui-text-8998b0) m-0 mt-1.5">
          Review position weights, identified asset types and sector concentration in your tracked
          holdings.
        </p>
      </div>
      {omitted > 0 && (
        <p className="text-xs text-muted" role="status">
          {omitted} holding(s) without a positive available valuation were excluded. Results cover
          priced holdings only.
        </p>
      )}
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
          {error}{' '}
          <button type="button" className="underline cursor-pointer" onClick={retryCheck}>
            Retry check
          </button>
        </p>
      )}
      {result && (
        <>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),260px))] gap-3.5">
            <div className={CARD}>
              <span className="text-[11px] text-(--ui-text-9cacbf)">
                Allocation screening score
              </span>
              <strong className="text-[clamp(20px,2vw,28px)] tracking-[-0.7px] font-semibold text-text">
                {result.score === null ? 'Unavailable' : `${result.score} / 100`}
              </strong>
              <small
                className={`text-[11px] ${result.score === null ? 'text-muted' : result.score >= 75 ? 'text-mint' : result.score >= 50 ? 'text-text' : 'text-coral'}`}
              >
                {result.rating}
              </small>
              <small className="text-[10px] text-(--ui-text-73839a)">
                Based on {dollars(result.total_value)} in priced holdings
              </small>
            </div>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] gap-3.5">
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
              No threshold alerts were found in the available classifications.
            </p>
          )}
          {result.unclassified.length > 0 && (
            <p className="text-[11px] text-(--ui-text-73839a) m-0">
              We could not look up the type or sector of {result.unclassified.join(', ')}, so{' '}
              {result.unclassified.length === 1 ? 'it remains' : 'they remain'} unclassified. The
              score is withheld until classification is complete. Failed lookups are retried after
              ten minutes.{' '}
              <button type="button" className="underline cursor-pointer" onClick={retryCheck}>
                Check again
              </button>
            </p>
          )}
        </>
      )}
      <p className="text-[11px] text-(--ui-text-73839a) leading-relaxed m-0">
        A rules-based allocation screen, not a risk forecast or a simulation input. Thresholds:
        individual positions above 25%, identified sectors above 40%, and fewer than five individual
        holdings without funds. Missing bond or international allocations also affect the score.
        Fund holdings are not expanded into their underlying securities, so overlap, overseas
        exposure and correlations are not measured. The score is not a validated financial risk
        model. Only priced tracked securities are included; graph accounts, watchlists and personal
        assets are excluded.
      </p>
    </section>
  );
}
