import type { GraphData, SimulationType } from '../common/finance';
import { canSimulateSelection, simulationModels } from './selection-forecast';

export function GroupSimulationControls({
  graph,
  model,
  onModelChange,
  onSimulate,
}: {
  graph: GraphData;
  model: SimulationType;
  onModelChange: (type: SimulationType) => void;
  onSimulate: (type: SimulationType) => void;
}) {
  const ready = canSimulateSelection(graph, model);
  return (
    <div className="space-y-2 rounded-lg border border-border bg-raised p-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex flex-wrap items-center gap-2 text-[12px] font-medium">
          Simulation model
          <select
            aria-label="Simulation model"
            value={model}
            onChange={(event) => onModelChange(event.target.value as SimulationType)}
            className="scenario-workspace-input rounded-lg border p-2 text-[12px]"
          >
            {simulationModels.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <button
          className="scenario-workspace-button scenario-workspace-action cursor-pointer rounded-lg px-3 py-2 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-40"
          disabled={!ready}
          onClick={() => onSimulate(model)}
        >
          Simulate selection
        </button>
        <span className="text-[12px] scenario-workspace-description" role="status">
          {graph.nodes.length} active nodes · {graph.edges.length} internal connections
        </span>
      </div>
      <p className="m-0 text-[12px] leading-relaxed scenario-workspace-description">
        {!graph.nodes.length
          ? 'Select nodes on the canvas or choose a group to begin.'
          : !ready
            ? 'Select a debt node with an outstanding balance to use Debt payoff.'
            : 'Uses exactly the highlighted active nodes. Unselected accounts and connections stay outside the run.'}
      </p>
      {graph.nodes.some((node) => node.scenarioKind === 'what-if') && (
        <p className="m-0 text-[12px] text-coral">
          Your selection includes what-if nodes. They will be included as selected; combining
          alternative versions can count the same money twice.
        </p>
      )}
    </div>
  );
}
