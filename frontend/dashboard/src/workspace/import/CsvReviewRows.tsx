import { draftError, frequencies, importTypes } from './csv-model';
import type { CsvDraft } from './csv-model';
const field = 'w-full min-w-24 rounded-md border border-border bg-raised p-2 text-xs text-text';
// Kept every inferred field editable, including rows that failed amount or type validation.
export function CsvReviewRows({
  rows,
  onChange,
}: {
  rows: CsvDraft[];
  onChange: (key: number, patch: Partial<CsvDraft>) => void;
}) {
  return (
    <div className="overflow-auto rounded-xl border border-border">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">Review imported accounts and correct guesses</caption>
        <thead className="bg-raised text-muted">
          <tr>
            {[
              'Include',
              'Name',
              'Type',
              'USD amount / balance',
              'Cash-flow group',
              'Frequency',
              'APR (%)',
              'Debt minimum / month',
              'Scheduled transfer / month',
              'Scheduled transfer (%)',
            ].map((t) => (
              <th className="p-2" key={t}>
                {t}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-t border-border">
              <td className="p-2">
                <input
                  type="checkbox"
                  aria-label={`Include row ${row.key + 2}`}
                  checked={row.include}
                  onChange={(e) => onChange(row.key, { include: e.target.checked })}
                />
              </td>
              {(
                [
                  'name',
                  'type',
                  'amount',
                  'group',
                  'frequency',
                  'apr',
                  'payment',
                  'transfer',
                  'transferPercent',
                ] as const
              ).map((key) => (
                <td key={key} className="p-2 align-top">
                  {key === 'type' || key === 'frequency' ? (
                    <select
                      className={field}
                      aria-label={`${key} for row ${row.key + 2}`}
                      value={row[key] ?? ''}
                      onChange={(e) => onChange(row.key, { [key]: e.target.value })}
                    >
                      {(key === 'type' ? importTypes : frequencies).map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className={field}
                      aria-label={`${key} for row ${row.key + 2}`}
                      maxLength={key === 'name' || key === 'group' ? 80 : 30}
                      value={row[key]}
                      onChange={(e) => onChange(row.key, { [key]: e.target.value })}
                    />
                  )}
                  {key === 'name' && (
                    <small
                      className={
                        draftError(row) ? 'mt-1 block text-coral' : 'mt-1 block text-muted'
                      }
                    >
                      {draftError(row) || row.note}
                    </small>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
