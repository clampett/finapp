import type { CsvTable } from './csv-reader';
import type { CsvMapping } from './csv-model';

// Kept column correction separate from the review state so remapping always invalidated the previous confirmation.
export function CsvColumnMapping({
  table,
  mapping,
  transactions,
  onTransactions,
  onMapping,
  onReview,
}: {
  table: CsvTable;
  mapping: CsvMapping;
  transactions: boolean;
  onTransactions: (value: boolean) => void;
  onMapping: (value: CsvMapping) => void;
  onReview: () => void;
}) {
  const button =
    'rounded-lg border border-border px-3 py-2 text-sm hover:bg-hover-bg cursor-pointer';
  return (
    <section className="my-4 space-y-3 rounded-xl border border-border p-4">
      <h3 className="m-0 text-base text-text">Match your columns</h3>
      <label className="block text-sm">
        Sheet contains{' '}
        <select
          className="ml-2 rounded-lg border border-border bg-raised p-2"
          value={transactions ? 'transactions' : 'accounts'}
          onChange={(e) => {
            onTransactions(e.target.value === 'transactions');
          }}
        >
          <option value="accounts">Account balances and recurring budget amounts</option>
          <option value="transactions">Dated transactions → monthly averages</option>
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(Object.keys(mapping) as (keyof CsvMapping)[]).map((key) => (
          <label key={key} className="text-xs text-muted">
            {
              {
                amount: 'Amount / balance',
                type: 'Account type',
                group: 'Cash-flow group',
                apr: 'APR (%)',
                payment: 'Monthly debt minimum',
                frequency: 'Frequency',
                name: 'Name / description',
                date: 'Transaction date',
                purpose: 'Group purpose (optional)',
                transfer: 'Scheduled transfer / month (optional)',
                transferPercent: 'Scheduled transfer % (optional)',
              }[key]
            }
            <select
              className="mt-1 w-full rounded-lg border border-border bg-raised p-2 text-text"
              aria-label={`Map ${key} column`}
              value={mapping[key]}
              onChange={(e) => {
                onMapping({ ...mapping, [key]: Number(e.target.value) });
              }}
            >
              <option value={-1}>Not provided</option>
              {table.headers.map((h, i) => (
                <option key={i} value={i}>
                  {h}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-muted">
        Balances are snapshots; income and expenses recur at the chosen frequency. Debt payments are
        separate from debt balances. Missing debt minimums default to 2% of principal and can be
        changed. Transaction averages use each group’s first-to-last calendar month, including empty
        months. Transfers marked “transfer” are excluded; review all other transfers and refunds
        yourself.
      </p>
      <button className={button} onClick={onReview}>
        Review interpretation
      </button>
    </section>
  );
}
