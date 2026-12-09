import { downloadCsv, detailRows } from '../common/csv-export';
import { useEffect, useRef, useState } from 'react';
import { API_BASE, dollars } from '../common/finance';
import { FeatureIcon } from '../common/FeatureIcon';
import { NumberField } from '../common/NumberField';
import { assetPlanningTypes, assetPlanningPrompt } from './asset-planning';
import { isAssetEstimate } from './asset-estimate';
import type { AssetEstimate } from './asset-estimate';

export interface AiAssetModalProps {
  isOpen: boolean;
  onCancel: () => void;
  onSaveAsset?: (name: string, amount: number) => void;
}

// Kept reviewed property balances separate from income and spendable cash.
export function AiAssetModal({ isOpen, onCancel, onSaveAsset }: AiAssetModalProps) {
  const [referenceValue, setReferenceValue] = useState('');
  const [description, setDescription] = useState('');
  const [assetType, setAssetType] = useState('');
  const [details, setDetails] = useState('');
  const [estimate, setEstimate] = useState<AssetEstimate | null>(null);
  const [amount, setAmount] = useState('');
  const [assetName, setAssetName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const active = useRef<AbortController | null>(null);
  const prompt = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    if (isOpen) {
      // Reset abandoned loading state before reopening the planning tool.
      setBusy(false);
      prompt.current?.focus();
    }
    // Cancelled abandoned requests before a closed panel could publish stale model results.
    return () => {
      active.current?.abort();
      active.current = null;
      if (previous?.isConnected) previous.focus();
    };
  }, [isOpen]);
  if (!isOpen) return null;
  const planningPrompt = assetPlanningPrompt(description, details, assetType);
  const hint =
    assetPlanningTypes.find((type) => type.value === assetType)?.hint ??
    'Include the item type, identifying details, age, condition and region. Enter a reference value you have reviewed.';
  const reviewed = Number(amount);
  const valid =
    amount.trim() !== '' &&
    Number.isFinite(reviewed) &&
    reviewed > 0 &&
    reviewed <= 1e9 &&
    assetName.trim().length > 0 &&
    assetName.trim().length <= 100;
  const action =
    'inline-flex items-center justify-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text cursor-pointer hover:bg-hover-bg disabled:opacity-50';
  return (
    <section
      aria-labelledby="asset-estimator-title"
      className="rounded-xl border border-border bg-surface p-5 sm:p-6 mb-6"
    >
      <header className="flex items-start justify-between gap-4 mb-5">
        <div>
          <span className="inline-flex items-center gap-2 text-[10px] font-semibold tracking-widest text-primary">
            <FeatureIcon name="spark" />
            AI PLANNING TOOLS
          </span>
          <h4 id="asset-estimator-title" className="text-base font-semibold text-text mt-3">
            AI asset review
          </h4>
          <p className="text-xs text-muted leading-relaxed mt-2 max-w-2xl">
            Describe any asset in your own words. Ollama helps organize its name and category. Enter
            a reference value you have reviewed against listings, records or an appraisal; AI does
            not set the price.
          </p>
        </div>
        <button
          type="button"
          className={action}
          aria-label="Close asset estimator"
          onClick={onCancel}
        >
          <FeatureIcon name="close" />
        </button>
      </header>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            active.current ||
            !description.trim() ||
            !Number.isFinite(Number(referenceValue)) ||
            Number(referenceValue) < 0.01 ||
            Number(referenceValue) > 1e9
          )
            return;
          if (planningPrompt.length > 500) {
            setMessage('Keep the description and details under 500 characters.');
            return;
          }
          const controller = new AbortController();
          active.current = controller;
          setBusy(true);
          setMessage('');
          setEstimate(null);
          setAmount('');
          const timeout = setTimeout(
            () => controller.abort(new Error('Estimate timed out.')),
            20000,
          );
          try {
            const res = await fetch(`${API_BASE}/coach/value-asset`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                description: planningPrompt,
                referenceValue: Number(referenceValue),
              }),
              signal: controller.signal,
            });
            const body = await res.json();
            if (!res.ok) throw new Error(body?.message || `Estimate unavailable (${res.status}).`);
            // Rejected the older service contract instead of presenting a stale refusal as missing details.
            if (body.data?.estimatorVersion !== 2)
              throw new Error(
                'The asset service needs to reload. Restart the local FinApp server, then retry.',
              );
            if (!isAssetEstimate(body.data))
              throw new Error(
                'The estimate response was invalid. Try a more specific description.',
              );
            if (controller.signal.aborted) return;
            // Retained the estimate only as a reviewable reference; no transaction action was invoked.
            setEstimate(body.data);
            // Kept the saved name reviewable rather than forcing a model-generated label.
            setAssetName(
              body.data.description.startsWith('Asset category:')
                ? description.trim().slice(0, 100)
                : body.data.description,
            );
            setAmount(body.data.amount === null ? '' : String(body.data.amount));
          } catch (error) {
            if (active.current === controller)
              setMessage(
                controller.signal.aborted
                  ? 'Estimation stopped or timed out. Please try again.'
                  : error instanceof Error
                    ? error.message
                    : 'The estimate is unavailable.',
              );
          } finally {
            clearTimeout(timeout);
            if (active.current === controller) {
              active.current = null;
              setBusy(false);
            }
          }
        }}
      >
        <label htmlFor="ai-asset-type" className="block text-xs font-medium text-text mb-2">
          Asset type
        </label>
        <select
          id="ai-asset-type"
          value={assetType}
          disabled={busy}
          className="mb-4 w-full rounded-lg border border-border bg-raised p-3 text-xs text-text"
          onChange={(event) => {
            setAssetType(event.target.value);
            setEstimate(null);
            setAmount('');
            setMessage('');
          }}
        >
          <option value="">Identify from my description</option>
          {assetPlanningTypes.map((type) => (
            <option key={type.value} value={type.value}>
              {type.label}
            </option>
          ))}
        </select>
        <label
          htmlFor="ai-asset-description-prompt"
          className="block text-xs font-medium text-text mb-2"
        >
          Describe your asset
        </label>
        <textarea
          ref={prompt}
          id="ai-asset-description-prompt"
          className="w-full min-h-20 rounded-lg border border-border bg-raised p-3 text-xs leading-relaxed text-text"
          required
          maxLength={280}
          disabled={busy}
          value={description}
          placeholder="e.g. a laptop, home, antique desk, watch, painting, tractor, musical instrument or another item you own"
          onChange={(event) => {
            setDescription(event.target.value);
            setEstimate(null);
            setAmount('');
            setMessage('');
          }}
        />
        <label htmlFor="ai-asset-details" className="mt-3 block text-xs font-medium text-text">
          Condition and identifying details
        </label>
        <input
          id="ai-asset-details"
          className="mt-2 w-full rounded-lg border border-border bg-raised p-3 text-xs text-text"
          maxLength={160}
          disabled={busy}
          value={details}
          placeholder={hint}
          onChange={(event) => {
            setDetails(event.target.value);
            setEstimate(null);
            setAmount('');
            setMessage('');
          }}
        />
        <label htmlFor="ai-asset-reference" className="mt-3 block text-xs font-medium text-text">
          Your reviewed reference value (USD)
        </label>
        <NumberField
          id="ai-asset-reference"
          required
          min="0.01"
          max="1000000000"
          step="0.01"
          value={referenceValue}
          disabled={busy}
          className="mt-2 w-full max-w-sm"
          placeholder="Enter a value you have checked"
          onChange={(event) => {
            setReferenceValue(event.target.value);
            setEstimate(null);
            setAmount('');
            setMessage('');
          }}
        />
        <div className="flex justify-between gap-4 flex-wrap items-center mt-3">
          <p className="text-[11px] text-muted">
            Only the description and asset details are sent to local Ollama; your reference value
            stays outside the model prompt. Avoid personal or identifying details.{' '}
            <span>{planningPrompt.length}/500</span>
          </p>
          <button
            className="inline-flex gap-2 items-center rounded-lg bg-primary text-primary-fg px-4 py-2 text-xs cursor-pointer disabled:opacity-50"
            disabled={
              busy ||
              !description.trim() ||
              !Number.isFinite(Number(referenceValue)) ||
              Number(referenceValue) < 0.01 ||
              Number(referenceValue) > 1e9
            }
          >
            <FeatureIcon name={busy ? 'clock' : 'spark'} />
            {busy ? 'Reviewing…' : 'Review asset with AI'}
          </button>
        </div>
        {busy && (
          <button
            type="button"
            className={action}
            onClick={() => {
              // Cancelled inference explicitly and freed the UI for another attempt.
              active.current?.abort();
              active.current = null;
              setBusy(false);
              setMessage('Review cancelled.');
            }}
          >
            Cancel review
          </button>
        )}
      </form>
      {estimate && (
        <div className="mt-5 rounded-xl border border-border bg-raised p-4 sm:p-5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-primary">
            {estimate.source === 'local_ai'
              ? 'Illustrative AI estimate'
              : estimate.source === 'provided'
                ? estimate.aiReviewed
                  ? 'AI-organized asset · your reference value'
                  : 'Your reference value'
                : estimate.availability === 'offline'
                  ? 'AI offline'
                  : estimate.availability === 'busy'
                    ? 'AI busy'
                    : estimate.availability === 'failed'
                      ? 'Estimate unavailable'
                      : 'More detail needed'}
          </span>
          <h5 className="font-semibold text-text mt-2 text-sm">{estimate.description}</h5>
          <p className="text-xs text-muted mt-1">
            {estimate.categoryName} · USD · Not market verified
          </p>
          {estimate.amount !== null && (
            <p className="text-2xl font-semibold text-text my-4">{dollars(estimate.amount)}</p>
          )}
          <p className="text-xs leading-relaxed text-muted mt-3">{estimate.notes}</p>
          <label className="block text-xs text-text mt-4" htmlFor="reviewed-asset-name">
            Asset name
          </label>
          <input
            id="reviewed-asset-name"
            className="mt-2 w-full rounded-lg border border-border bg-surface p-3 text-sm text-text"
            maxLength={100}
            value={assetName}
            onChange={(event) => setAssetName(event.target.value)}
          />
          <label className="block text-xs text-text mt-4" htmlFor="reviewed-asset-value">
            Reviewed reference value (USD)
          </label>
          <NumberField
            id="reviewed-asset-value"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            min="0.01"
            max="1000000000"
            step="0.01"
            placeholder="Enter your own value if needed"
            className="w-full max-w-sm rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text mt-2"
          />
          <div className="flex gap-2 flex-wrap mt-4">
            {/* Required explicit review before adding an illiquid balance to the scenario. */}
            {onSaveAsset && (
              <button
                type="button"
                className={action}
                disabled={!valid}
                onClick={() => onSaveAsset(assetName.trim(), reviewed)}
              >
                Add asset balance
              </button>
            )}
            <button
              type="button"
              className={action}
              disabled={!valid}
              onClick={() =>
                downloadCsv(
                  [
                    ['FinApp asset estimate'],
                    ['Amounts in USD; unverified reference estimate'],
                    ['Field', 'Value'],
                    ...detailRows({
                      ...estimate,
                      description: assetName.trim(),
                      amount: reviewed,
                      source: reviewed === estimate.amount ? estimate.source : 'manual',
                      verified: false,
                      createdAt: new Date().toISOString(),
                    }),
                  ],
                  'finapp-asset-reference.csv',
                )
              }
            >
              <FeatureIcon name="download" />
              Export reference CSV
            </button>
            <button
              type="button"
              className={action}
              disabled={!valid}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(reviewed.toFixed(2));
                  setMessage('Reference value copied.');
                } catch {
                  setMessage('Copy is unavailable. Export the estimate instead.');
                }
              }}
            >
              Copy value
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-muted mt-4">
            An asset reference value is not cash income. Record a transaction separately only when
            money actually changes hands. Add a reviewed balance to include it in net worth and
            simulations; growth starts at 0% and can be edited in Assets.
          </p>
        </div>
      )}
      <p role="status" aria-live="polite" className="text-xs text-primary min-h-5 mt-3">
        {message}
      </p>
    </section>
  );
}
