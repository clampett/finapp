import { useMemo, useRef, useState } from 'react';
import { FeatureIcon } from '../common/FeatureIcon';
import { modelName, saveRun } from './run-store';
import type { RunOwner } from './run-store';
import type { SimulationResult } from '../simulation/simulation-types';
import type { SimulationType } from '../common/finance';

export function SaveRunControl({
  forecast,
  kind,
  disabled,
  owner,
  onOpenHistory,
  strategy = 'avalanche',
}: {
  forecast: SimulationResult | null;
  kind: SimulationType;
  disabled: boolean;
  owner: RunOwner;
  onOpenHistory?: () => void;
  strategy?: 'avalanche' | 'snowball';
}) {
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState<SimulationResult | null>(null);
  const inFlight = useRef(false);
  const snapshot = useMemo(
    () =>
      forecast && kind === 'debt'
        ? { ...forecast, inputs: { ...forecast.inputs, debt_strategy: strategy } }
        : forecast,
    [forecast, kind, strategy],
  );
  const suggested = `${modelName(kind)}${kind === 'debt' ? ' · ' + strategy : ''} · ${forecast?.inputs?.years ?? '—'} years`;
  return (
    <section className="min-w-0" aria-label="Save simulation run">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!snapshot || disabled || inFlight.current || saved === snapshot) return;
          inFlight.current = true;
          setBusy(true);
          setNotice('');
          const completed = snapshot!;
          try {
            await saveRun(owner, title || suggested, kind, completed);
            setSaved(completed);
            setNotice('Saved. Find this forecast in Simulation history.');
          } catch (reason) {
            setNotice(reason instanceof Error ? reason.message : 'This run could not be saved.');
          } finally {
            inFlight.current = false;
            setBusy(false);
          }
        }}
      >
        <input
          aria-label="Run name"
          className="w-40 min-w-0 rounded-lg border border-border bg-raised px-3 py-2 text-xs text-text"
          value={title}
          maxLength={100}
          placeholder={suggested}
          onChange={(event) => setTitle(event.target.value)}
        />
        <button
          className="inline-flex gap-2 items-center rounded-lg bg-primary text-primary-fg px-3 py-2 text-xs cursor-pointer disabled:opacity-50"
          disabled={disabled || !forecast || busy || saved === snapshot}
        >
          <FeatureIcon name={saved === snapshot ? 'check' : 'save'} />
          {busy ? 'Saving…' : saved === snapshot ? 'Saved' : 'Save simulation'}
        </button>
        {onOpenHistory && (
          <button
            type="button"
            className="rounded-lg border border-border px-3 py-2 text-xs text-muted cursor-pointer"
            onClick={onOpenHistory}
          >
            View history
          </button>
        )}
      </form>
      <p className="text-[11px] text-primary mt-2 min-h-4" role="status">
        {saved === snapshot || !notice.startsWith('Saved.') ? notice : ''}
      </p>
    </section>
  );
}
