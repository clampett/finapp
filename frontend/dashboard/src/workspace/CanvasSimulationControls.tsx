import { useEffect, useRef } from 'react';
import type { GraphData, SimulationType } from '../common/finance';
import { CanvasIcon } from './CanvasIcon';
import { canSimulateSelection, simulationModels } from './selection-forecast';

export function CanvasSimulationControls({
  graph,
  model,
  onSimulate,
}: {
  graph: GraphData;
  model: SimulationType;
  onSimulate: (type: SimulationType) => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const ready = canSimulateSelection(graph, model);
  const current = simulationModels.find((item) => item.value === model)!;
  // Closed the model chooser when focus or pointer interaction left the control.
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target))
        menu.current?.removeAttribute('open');
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  return (
    <div className="flex shrink-0 items-center rounded-[7px] border border-mint/30 bg-mint/10">
      <button
        className="grid h-8.5 w-8.5 place-items-center rounded-l-[6px] text-mint cursor-pointer hover:bg-mint/15 disabled:opacity-30 disabled:cursor-default focus-visible:outline-2 focus-visible:outline-mint max-xs:h-8 max-xs:w-7.25"
        aria-label="Run selected simulation"
        title={
          !graph.nodes.length
            ? 'Select nodes to run a simulation'
            : ready
              ? `Run ${current.label} · ${graph.nodes.length} selected nodes`
              : 'Debt payoff needs a selected debt with an outstanding balance; choose another model'
        }
        disabled={!ready}
        onClick={() => onSimulate(model)}
      >
        <CanvasIcon name="play" />
      </button>
      <details
        ref={menu}
        className="relative max-xs:static"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            event.currentTarget.removeAttribute('open');
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && event.currentTarget.open) {
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.removeAttribute('open');
            event.currentTarget.querySelector('summary')?.focus();
          }
        }}
      >
        <summary
          className="grid h-8.5 w-5 place-items-center rounded-r-[6px] border-l border-mint/20 text-mint cursor-pointer hover:bg-mint/15 list-none [&::-webkit-details-marker]:hidden aria-disabled:opacity-30 aria-disabled:cursor-default max-xs:h-8"
          aria-label="Choose canvas simulation model"
          aria-disabled={!graph.nodes.length}
          title="Choose a simulation model"
          onClick={(event) => {
            if (!graph.nodes.length) event.preventDefault();
          }}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </summary>
        <div
          className="absolute top-[calc(100%+12px)] right-0 w-55 rounded-xl border border-border bg-float p-1.5 shadow-xl z-20 max-xs:left-0 max-xs:right-auto"
          role="group"
          aria-label="Canvas simulation models"
        >
          <p className="m-0 px-3 py-2 text-xs text-muted">{graph.nodes.length} selected nodes</p>
          {simulationModels.map((item) => (
            <button
              key={item.value}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-xs text-text cursor-pointer hover:bg-hover-bg disabled:opacity-40 disabled:cursor-default"
              disabled={!canSimulateSelection(graph, item.value)}
              title={
                item.value === 'debt'
                  ? 'Requires a selected debt with an outstanding balance'
                  : undefined
              }
              onClick={() => {
                menu.current?.removeAttribute('open');
                // Restored focus to a visible trigger after the forecast closed.
                menu.current?.querySelector('summary')?.focus();
                // Reused the shared selection and model action from both existing simulation controls.
                onSimulate(item.value);
              }}
            >
              {item.label}
              {model === item.value && <span aria-label="Current model">✓</span>}
            </button>
          ))}
        </div>
      </details>
    </div>
  );
}
