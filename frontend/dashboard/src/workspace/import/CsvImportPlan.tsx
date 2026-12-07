import { graphLimits } from '../../common/finance';
import type { GraphData } from '../../common/finance';
import type { CsvDraft } from './csv-model';
import { csvDestination, csvImportCapacity, type CsvDestination } from './csv-capacity';

export function CsvImportPlan({
  graph,
  rows,
  destination,
  onDestination,
  onGroup,
  onAll,
}: {
  graph: GraphData;
  rows: CsvDraft[];
  destination: CsvDestination;
  onDestination: (value: CsvDestination) => void;
  onGroup: (group: string, include: boolean) => void;
  onAll: (include: boolean) => void;
}) {
  const capacity = csvImportCapacity(rows, csvDestination(graph, destination));
  const groups = [...new Set(rows.map((row) => row.group.trim()))];
  const button =
    'cursor-pointer rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text hover:bg-hover-bg';
  return (
    <section
      className="space-y-3 rounded-xl border border-border bg-raised p-4"
      aria-label="CSV import plan"
    >
      <label className="flex flex-wrap items-center gap-3 text-sm font-medium text-text">
        Import destination
        <select
          className="max-w-full rounded-lg border border-border bg-surface p-2 text-sm text-text"
          aria-label="Import destination"
          value={destination}
          onChange={(event) => onDestination(event.target.value as CsvDestination)}
        >
          <option value="append">Add to current workspace</option>
          <option value="replace">Replace workspace</option>
        </select>
      </label>
      <p role="status" className="m-0 text-xs leading-relaxed text-muted">
        {destination === 'append'
          ? `${graph.nodes.length} existing + ${capacity.importNodes} selected`
          : `${capacity.importNodes} selected`}{' '}
        = {capacity.nodes}/{graphLimits.nodes} nodes · {capacity.edges}/{graphLimits.edges}{' '}
        connections
      </p>
      {capacity.issue && (
        <p
          role="alert"
          className="m-0 rounded-lg border border-coral/30 bg-coral/10 p-3 text-sm text-coral"
        >
          {capacity.issue}
        </p>
      )}
      {destination === 'replace' && (
        <p className="m-0 text-sm leading-relaxed text-coral">
          Confirming will replace all {graph.nodes.length} existing nodes and {graph.edges.length}{' '}
          connections with the reviewed groups. Current simulation settings are kept. Undo restores
          the previous workspace.
        </p>
      )}
      <details className="text-sm text-text">
        <summary className="cursor-pointer font-medium">
          Choose groups to import ({groups.length})
        </summary>
        <div className="my-3 flex gap-2">
          <button type="button" className={button} onClick={() => onAll(true)}>
            Include all groups
          </button>
          <button type="button" className={button} onClick={() => onAll(false)}>
            Exclude all groups
          </button>
        </div>
        <div className="grid max-h-56 gap-2 overflow-auto sm:grid-cols-2">
          {groups.map((group) => {
            const members = rows.filter((row) => row.group.trim() === group);
            const count = members.filter((row) => row.include).length;
            return (
              <label
                key={group}
                className="flex min-w-0 items-start gap-2 rounded-lg border border-border bg-surface p-2 text-xs"
              >
                <input
                  type="checkbox"
                  checked={count === members.length}
                  ref={(input) => {
                    if (input) input.indeterminate = count > 0 && count < members.length;
                  }}
                  aria-label={`Import group ${group || 'Unnamed group'}`}
                  onChange={(event) => onGroup(group, event.target.checked)}
                />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {group || 'Unnamed group'}{' '}
                  <span className="text-muted">
                    · {count}/{members.length} nodes
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </details>
    </section>
  );
}
