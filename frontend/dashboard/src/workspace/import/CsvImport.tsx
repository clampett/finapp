import { changeCsvCenters } from './csv-centers';
import { useEffect, useRef, useState } from 'react';
import type { GraphData } from '../../common/finance';
import { CSV_BYTES, readCsv } from './csv-reader';
import type { CsvTable } from './csv-reader';
import { buildCsvGraph, draftError, interpretCsv, mapCsv } from './csv-model';
import type { CsvDraft, CsvMapping } from './csv-model';
import { CsvReviewRows } from './CsvReviewRows';
import { CsvColumnMapping } from './CsvColumnMapping';
import { CsvLayoutPreview } from './CsvLayoutPreview';
import { CsvFileControls } from './CsvFileControls';
import { CsvImportPlan } from './CsvImportPlan';
import { csvDestination, csvImportCapacity, type CsvDestination } from './csv-capacity';
import { isScenarioCsv } from '../scenario-csv';
const button =
  'rounded-lg border border-border px-3 py-2 text-sm hover:bg-hover-bg cursor-pointer disabled:opacity-40';
export function CsvImport({
  graph,
  onCommit,
  onClose,
}: {
  graph: GraphData;
  onCommit: (g: GraphData) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [fileName, setFileName] = useState('');
  const [destination, setDestination] = useState<CsvDestination>('append');
  const [table, setTable] = useState<CsvTable | null>(null),
    [mapping, setMapping] = useState<CsvMapping | null>(null);
  const [rows, setRows] = useState<CsvDraft[]>([]),
    [transactions, setTransactions] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState(''),
    [page, setPage] = useState(0),
    [reading, setReading] = useState(false);
  const [centers, setCenters] = useState<Record<string, number>>({});
  const [purposes, setPurposes] = useState<Record<string, 'plan' | 'what-if'>>({});
  const generation = useRef(0);
  useEffect(() => {
    const el = dialog.current;
    const pending = generation;
    el?.showModal();
    return () => {
      pending.current++;
      el?.close();
    };
  }, []);
  async function file(file: File | undefined) {
    if (!file) return;
    setFileName(file.name);
    setDestination('append');
    const request = ++generation.current;
    setReading(true);
    setError('');
    setRows([]);
    setTable(null);
    setConfirmed(false);
    try {
      if (!/\.(csv|tsv)$/i.test(file.name) || file.size > CSV_BYTES)
        throw new Error(
          'Choose a .csv or .tsv file up to 1 MB. Excel workbooks must be exported as CSV.',
        );
      // Decoded strictly on this device; invalid UTF-8 and binary uploads never reached a server.
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      if (request !== generation.current) return;
      const next = readCsv(text);
      if (isScenarioCsv(next.headers))
        throw new Error(
          'This is a FinApp scenario CSV backup. Use Import scenario in the canvas toolbar menu to restore it.',
        );
      const columns = mapCsv(next.headers);
      setTable(next);
      setMapping(columns);
      setTransactions(columns.date >= 0);
    } catch (err) {
      if (request === generation.current)
        setError(err instanceof Error ? err.message : 'The file could not be read.');
    } finally {
      if (request === generation.current) setReading(false);
    }
  }
  async function loadSample() {
    const request = ++generation.current;
    setReading(true);
    setError('');
    try {
      // Loaded synthetic sample data through the same local validation and review path as an uploaded sheet.
      const response = await fetch('/static/finapp-cash-flow-groups-sample.csv', {
        signal: AbortSignal.timeout(10000),
        cache: 'no-store',
      });
      if (!response.ok)
        throw new Error(
          'The sample CSV could not be loaded. Download it and choose the file instead.',
        );
      const bytes = await response.arrayBuffer();
      if (request !== generation.current) return;
      await file(new File([bytes], 'finapp-cash-flow-groups-sample.csv', { type: 'text/csv' }));
    } catch (err) {
      if (request === generation.current)
        setError(err instanceof Error ? err.message : 'Sample loading failed.');
    } finally {
      if (request === generation.current) setReading(false);
    }
  }
  function review() {
    try {
      if (!table || !mapping) return;
      const next = interpretCsv(table, mapping, transactions);
      if (next.length > 200)
        throw new Error(
          'The review produced more than 200 accounts. Split the CSV or group transaction descriptions first.',
        );
      setCenters({});
      setPurposes({});
      setRows(next);
      setPage(0);
      setConfirmed(false);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review failed.');
    }
  }
  const target = csvDestination(graph, destination);
  const capacity = csvImportCapacity(rows, target);
  const invalid = rows.some((r) => draftError(r)),
    count = rows.filter((r) => r.include).length;
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-labelledby="csv-title"
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-6xl overflow-auto rounded-2xl border border-border bg-surface p-5 text-text shadow-xl backdrop:bg-black/60"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="csv-title" className="m-0 text-xl font-semibold">
            Bring your spreadsheet to life
          </h2>
          <p className="text-sm text-muted">
            Match columns, review the interpretation, then add connected cash-flow groups. Nothing
            changes until you confirm.
          </p>
        </div>
        <button className={button} onClick={onClose} aria-label="Close CSV import">
          Close
        </button>
      </div>
      <p className="text-xs text-muted">
        CSV/TSV · UTF-8 · USD with decimal points · 1 MB · 5,000 rows · 200 total nodes. Files stay
        on your device. Formulas are never executed.
      </p>
      <CsvFileControls
        fileName={fileName}
        reading={reading}
        onFile={(chosen) => void file(chosen)}
        onSample={() => void loadSample()}
      />
      {reading && <p role="status">Reading spreadsheet…</p>}
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-coral/30 bg-coral/10 p-3 text-sm text-coral"
        >
          {error}
        </p>
      )}
      {table && mapping && (
        <CsvColumnMapping
          table={table}
          mapping={mapping}
          transactions={transactions}
          onTransactions={(value) => {
            setTransactions(value);
            setRows([]);
            setConfirmed(false);
          }}
          onMapping={(value) => {
            setMapping(value);
            setRows([]);
            setConfirmed(false);
          }}
          onReview={review}
        />
      )}
      {!!rows.length && (
        <section className="space-y-3">
          <h3 className="text-base text-text">Review {count} included accounts</h3>
          <CsvImportPlan
            graph={graph}
            rows={rows}
            destination={destination}
            onDestination={(value) => {
              setDestination(value);
              setConfirmed(false);
              setError('');
            }}
            onGroup={(group, include) => {
              setRows((current) =>
                current.map((row) => (row.group.trim() === group ? { ...row, include } : row)),
              );
              setConfirmed(false);
              setError('');
            }}
            onAll={(include) => {
              setRows((current) => current.map((row) => ({ ...row, include })));
              setConfirmed(false);
              setError('');
            }}
          />
          {invalid && (
            <p className="text-sm text-coral">
              Some included rows need correction.{' '}
              <button
                className={button}
                onClick={() => setPage(Math.floor(rows.findIndex((r) => !!draftError(r)) / 10))}
              >
                Go to the first error
              </button>
            </p>
          )}
          <CsvReviewRows
            rows={rows.slice(page * 10, page * 10 + 10)}
            onChange={(key, patch) => {
              setRows((current) => current.map((r) => (r.key === key ? { ...r, ...patch } : r)));
              setConfirmed(false);
            }}
          />
          <div className="flex items-center gap-3 text-xs">
            <button className={button} disabled={page === 0} onClick={() => setPage(page - 1)}>
              Previous rows
            </button>
            <span>
              Page {page + 1} of {Math.ceil(rows.length / 10)}
            </span>
            <button
              className={button}
              disabled={(page + 1) * 10 >= rows.length}
              onClick={() => setPage(page + 1)}
            >
              Next rows
            </button>
          </div>
          <CsvLayoutPreview
            rows={rows}
            centers={centers}
            purposes={purposes}
            onPurpose={(group, kind) => {
              setPurposes((current) => ({ ...current, [group]: kind }));
              setConfirmed(false);
            }}
            onChange={(group, key, scope) => {
              setCenters((current) => changeCsvCenters(rows, current, group, key, scope));
              setConfirmed(false);
            }}
          />
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>
              I reviewed the types, signs, frequencies, group purposes, center nodes, and debt
              payments. I checked whether income is gross or take-home in my scenario settings.
              {destination === 'replace' && (
                <strong className="mt-2 block text-coral">
                  I understand this will replace all {graph.nodes.length} existing nodes and their
                  connections.
                </strong>
              )}
            </span>
          </label>
          <button
            className={`${button} bg-primary text-primary-fg`}
            disabled={!confirmed || invalid || !count || !!capacity.issue}
            onClick={() => {
              try {
                const next = buildCsvGraph(rows, target, centers, purposes);
                onCommit(next);
                onClose();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Import failed.');
              }
            }}
          >
            {destination === 'replace'
              ? 'Replace workspace with reviewed groups'
              : 'Add reviewed groups'}
          </button>
          <p className="text-xs text-muted">
            {destination === 'replace'
              ? 'Replaced only after confirmation, as one undoable action.'
              : 'Added to your current graph as one undoable action.'}{' '}
            Each cash-flow group is separate. Review or remove connections afterward; no balances
            are fetched or inferred from an AI service.
          </p>
        </section>
      )}
    </dialog>
  );
}
