import { useRef } from 'react';
import { CanvasIcon } from '../CanvasIcon';

// Kept file selection and sample actions together while the import dialog retained validation and confirmation state.
export function CsvFileControls({
  fileName,
  reading,
  onFile,
  onSample,
}: {
  fileName: string;
  reading: boolean;
  onFile: (file: File | undefined) => void;
  onSample: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const button =
    'rounded-lg border border-border px-3 py-2 text-sm hover:bg-hover-bg cursor-pointer disabled:opacity-40';
  return (
    <>
      <input
        ref={fileInput}
        type="file"
        accept=".csv,.tsv,text/csv,text/tab-separated-values"
        aria-label="Choose CSV spreadsheet"
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
        className="hidden"
        tabIndex={-1}
      />
      {/* Presented the native picker through a keyboard-accessible button and retained the selected filename as text. */}
      <div className="my-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-raised p-4">
        <button
          type="button"
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-blue/50 bg-blue/10 px-4 py-2 text-sm font-semibold text-text shadow-sm transition-colors hover:bg-blue/20 focus-visible:outline-blue disabled:cursor-wait disabled:opacity-50"
          onClick={() => fileInput.current?.click()}
          disabled={reading}
          aria-describedby="csv-file-details"
        >
          <CanvasIcon name="import" />
          {fileName ? 'Choose another file' : 'Choose CSV file'}
        </button>
        <div id="csv-file-details" className="min-w-0 flex-1 text-sm">
          <p role="status" className="m-0 font-medium text-text [overflow-wrap:anywhere]">
            {fileName || 'Select your spreadsheet to get started'}
          </p>
          <p className="mb-0 mt-1 text-xs text-muted">CSV or TSV · Up to 1 MB</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <a
          className="text-sm text-primary underline"
          href="/static/finapp-cash-flow-groups-sample.csv"
          download
        >
          Download the 12-scenario sample CSV
        </a>
        <button className={button} disabled={reading} onClick={onSample}>
          Preview sample scenarios
        </button>
      </div>
      <p className="m-0 text-xs leading-relaxed text-muted">
        Try “Debt strategy showdown” to compare Avalanche and Snowball. The sample also includes
        weekly pay, annual bills, overdrafts, cash yields, and scheduled savings/investment
        transfers. Baseline is the plan; the other groups are standalone what-if examples.
      </p>
    </>
  );
}
