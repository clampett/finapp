import { useCurrency } from '../common/CurrencyContext';
import { useEffect, useRef } from 'react';
import { recurringToMonthlyAmount, typeLabel, type GraphNode } from '../common/finance';
import { CanvasIcon } from './CanvasIcon';

export function RemovedNodesPanel({
  nodes,
  onRestore,
  onClose,
}: {
  nodes: GraphNode[];
  onRestore: (ids: string[]) => void;
  onClose: () => void;
}) {
  const { money } = useCurrency();
  const close = useRef<HTMLButtonElement>(null);
  const removed = nodes.filter((node) => node.archived);
  useEffect(() => {
    close.current?.focus();
  }, []);
  return (
    <section
      aria-label="Recently removed nodes"
      className="p-5 text-text"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="m-0 text-base font-semibold text-text">Recently removed nodes</h3>
          <p className="mb-0 mt-1 text-xs text-muted" role="status">
            {removed.length} {removed.length === 1 ? 'node' : 'nodes'} available to restore
          </p>
        </div>
        <button
          ref={close}
          type="button"
          className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg border border-border bg-raised text-text hover:bg-hover-bg focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
          aria-label="Close restore panel"
          title="Close"
          onClick={onClose}
        >
          <CanvasIcon name="close" />
        </button>
      </div>
      <p className="my-4 text-xs leading-relaxed text-muted">
        Restore saved values and positions. Saved connections return when both nodes are restored
        and enabled. Nodes that were disabled stay disabled. Undo can reverse a restore.
      </p>
      {removed.length ? (
        <>
          <button
            type="button"
            className="mb-3 w-full cursor-pointer rounded-lg border border-border bg-raised px-3 py-2 text-sm font-medium text-text hover:bg-hover-bg focus-visible:outline-2 focus-visible:outline-accent"
            onClick={() => onRestore(removed.map((node) => node.id))}
          >
            Restore all {removed.length} {removed.length === 1 ? 'node' : 'nodes'}
          </button>
          <ul className="m-0 list-none divide-y divide-border p-0">
            {removed.map((node) => (
              <li key={node.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1 basis-36">
                  <p className="m-0 break-words text-sm font-medium text-text">{node.name}</p>
                  <p className="mb-0 mt-1 text-xs text-muted">
                    {typeLabel(node.nodeType)} ·{' '}
                    {money(
                      ['INCOME', 'EXPENSE'].includes(node.nodeType)
                        ? recurringToMonthlyAmount(
                            node.amountOrBalance,
                            node.frequency,
                            node.intervalCount,
                          )
                        : node.amountOrBalance,
                    )}
                    {['INCOME', 'EXPENSE'].includes(node.nodeType) ? ' / month' : ''}
                    {node.disabled ? ' · Disabled' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Restore ${node.name}`}
                  className="shrink-0 cursor-pointer rounded-lg border border-border bg-raised px-3 py-2 text-xs font-medium text-text hover:bg-hover-bg focus-visible:outline-2 focus-visible:outline-accent"
                  onClick={() => onRestore([node.id])}
                >
                  Restore
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="rounded-lg border border-border bg-raised p-4">
          <p className="m-0 text-sm font-medium text-text">No removed nodes</p>
          <p className="mb-0 mt-2 text-xs leading-relaxed text-muted">
            Nodes you remove from the canvas appear here. Undo also restores recent edits, deleted
            connections, or a cleared workspace.
          </p>
        </div>
      )}
    </section>
  );
}
