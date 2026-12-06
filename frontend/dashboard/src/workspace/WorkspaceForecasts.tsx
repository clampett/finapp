import { lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import type { ComponentProps } from 'react';
import type { GraphData, SimulationType } from '../common/finance';
import { canSimulateSelection, simulationModels } from './selection-forecast';

// Deferred loading of the simulation interface until a forecast was opened.
const SimulationModal = lazy(() =>
  import('../simulation/SimulationModal').then((module) => ({ default: module.SimulationModal })),
);

export function WorkspaceForecastControls({
  live,
  simulationGraph,
  selectionIds,
  onSelect,
  onSimulate,
}: {
  live: GraphData;
  simulationGraph: GraphData;
  selectionIds: string[];
  onSelect: (ids: string[]) => void;
  onSimulate: (type: SimulationType) => void;
}) {
  const button =
    'rounded-lg border border-border bg-raised px-4 py-2.5 text-xs font-medium text-text hover:bg-hover-bg cursor-pointer disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <section
      aria-label="Simulate canvas selection"
      className="mt-4 space-y-4 rounded-xl border border-border bg-surface p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="m-0 text-sm font-semibold text-text">Simulate your selection</h3>
          <p className="mb-0 mt-2 text-xs leading-relaxed text-muted">
            All three models use the same highlighted active nodes and only their internal
            connections. Unselected income, bills, balances, holdings and ledger schedules are
            excluded.
          </p>
        </div>
        <button className={button} disabled={!selectionIds.length} onClick={() => onSelect([])}>
          Clear selection
        </button>
      </div>
      <p role="status" className="m-0 text-sm font-medium text-mint">
        {simulationGraph.nodes.length} of {live.nodes.filter((node) => !node.disabled).length}{' '}
        active nodes selected · {simulationGraph.edges.length} internal connections
      </p>
      {!simulationGraph.nodes.length && (
        <p className="m-0 text-xs text-muted">
          Choose a group above, click nodes, or box-select an area to start. Selecting everything
          includes every active selected group, including what-ifs.
        </p>
      )}
      {!!simulationGraph.nodes.length && (
        <details className="rounded-lg border border-border p-3 text-xs text-text">
          <summary className="cursor-pointer">
            Review selected nodes ({simulationGraph.nodes.length})
          </summary>
          <ul className="mb-0 mt-3 max-h-48 space-y-1 overflow-auto pl-0 list-none">
            {simulationGraph.nodes.map((node) => (
              <li
                key={node.id}
                className="flex items-center justify-between gap-3 border-b border-border py-2 last:border-0"
              >
                <span>
                  {node.name}{' '}
                  <span className="text-muted">
                    · {node.nodeType}
                    {node.scenarioKind === 'what-if' ? ' · What-if' : ''}
                  </span>
                </span>
                <button
                  className="cursor-pointer rounded px-2 py-1 text-muted hover:bg-hover-bg hover:text-text"
                  aria-label={`Remove ${node.name} from selection`}
                  onClick={() => onSelect(selectionIds.filter((id) => id !== node.id))}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="flex flex-wrap gap-3">
        {simulationModels.map((item) => (
          <button
            key={item.value}
            className={button}
            disabled={!canSimulateSelection(simulationGraph, item.value)}
            onClick={() => onSimulate(item.value)}
          >
            {item.label} ↗
          </button>
        ))}
      </div>
      {!!simulationGraph.nodes.length && !canSimulateSelection(simulationGraph, 'debt') && (
        <p className="m-0 text-xs text-muted">
          Debt payoff needs a selected debt node with an outstanding balance.
        </p>
      )}
    </section>
  );
}

export function WorkspaceForecastModal(props: ComponentProps<typeof SimulationModal>) {
  // Mounted forecasts inside the fullscreen element so the browser's top layer could display them without leaving the graph.
  const target =
    document.fullscreenElement ??
    document.querySelector('[data-canvas-expanded="true"]') ??
    document.body;
  return createPortal(
    <Suspense
      fallback={
        <div className="fixed inset-0 z-100 bg-(--ui-surface-04070dbd) backdrop-blur-md flex items-center justify-center p-[clamp(12px,3vw,40px)]">
          <div className="py-17.5 px-6 text-center text-(--ui-text-8d9fba) text-xs" role="status">
            Opening scenario lab…
          </div>
        </div>
      }
    >
      <SimulationModal {...props} />
    </Suspense>,
    target,
  );
}
