import { useState } from 'react';
import { downloadCsv } from '../common/csv-export';

// Preserved unreadable records and exposed recovery actions before allowing another budget write.
export function DemoBudgetRecovery({
  recovery,
  busy,
  onRetry,
  onReset,
}: {
  recovery: { storageKey: string; raw: string; message: string };
  busy: boolean;
  onRetry: () => Promise<unknown>;
  onReset: () => Promise<unknown>;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <section
      className="bd-panel mb-5 border border-coral rounded-xl p-5"
      role="alert"
      aria-label="Demo budget recovery"
    >
      <h3 className="text-text">Saved demo budget unavailable</h3>
      <p className="text-muted mt-3">{recovery.message} The saved copy has been kept unchanged.</p>
      <p className="text-muted mt-2">
        Retry after restoring this browser's site data, or start a new demo budget. Starting again
        resets only this demo's transaction records and recurring schedules; its graph and
        investment holdings stay in place. Records encrypted with a lost key cannot be decrypted.
      </p>
      <div className="flex flex-wrap gap-3 mt-4">
        <button type="button" className="bd-button" disabled={busy} onClick={() => void onRetry()}>
          Retry saved budget
        </button>
        <button
          type="button"
          className="bd-button"
          onClick={() =>
            downloadCsv(
              [
                ['Format', 'FinApp demo budget recovery v1'],
                ['Storage key', recovery.storageKey],
                ['Saved value', recovery.raw],
              ],
              'finapp-demo-budget-recovery.csv',
            )
          }
        >
          Download recovery copy CSV
        </button>
        {!confirming ? (
          <button
            type="button"
            className="bd-button"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            Start a new demo budget
          </button>
        ) : (
          <>
            <span className="text-muted self-center">
              Keep a recovery copy and restart this demo's budget?
            </span>
            <button
              type="button"
              className="bd-button"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                void onReset();
              }}
            >
              Confirm restart
            </button>
            <button type="button" className="bd-button" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </>
        )}
      </div>
    </section>
  );
}
