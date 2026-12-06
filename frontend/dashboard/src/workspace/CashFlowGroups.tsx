import { useEffect, useMemo, useRef, useState } from 'react';
import type { GraphData, SimulationType } from '../common/finance';
import { parseGraph } from '../common/finance';
import { duplicateCashFlowGroup, cashFlowGroups } from './cash-flow-groups';
import { buildCsvGraph } from './import/csv-model';
import './scenario-workspace.css';
import { CashFlowGroupPicker } from './CashFlowGroupPicker';
import { GroupSimulationControls } from './GroupSimulationControls';
// Separated neutral controls from the forecast action so accent colors never obscured their labels.
const button =
  'scenario-workspace-button rounded-lg px-3 py-2 text-[12px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';
export function CashFlowGroups({
  graph,
  onUpdate,
  onSelect,
  onSimulate,
  onImport,
  selectionIds,
  simulationGraph,
  model,
  onModelChange,
}: {
  graph: GraphData;
  onUpdate: (g: GraphData) => void;
  onSelect: (ids: string[]) => void;
  onSimulate: (type: SimulationType) => void;
  selectionIds: string[];
  simulationGraph: GraphData;
  model: SimulationType;
  onModelChange: (type: SimulationType) => void;
  onImport: () => void;
}) {
  const groups = useMemo(() => cashFlowGroups(graph), [graph]);
  const [includeAlternatives, setIncludeAlternatives] = useState(false);
  const combined = groups.filter((item) => includeAlternatives || item.kind === 'plan');
  const [name, setName] = useState(''),
    [error, setError] = useState('');
  const [creation, setCreation] = useState<'new' | 'duplicate' | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const duplicateIds = useRef<string[]>([]);
  useEffect(() => {
    if (creation) nameInput.current?.focus();
  }, [creation]);
  // Discarded unfinished names and validation errors without touching the graph.
  function cancel() {
    setCreation(null);
    setName('');
    setError('');
    if (creation) trigger.current?.focus();
  }
  function begin(kind: 'new' | 'duplicate', source: HTMLButtonElement) {
    trigger.current = source;
    setCreation(kind);
    setError('');
    setName(kind === 'duplicate' && group ? `${group.name.slice(0, 74)} copy` : '');
    duplicateIds.current = kind === 'duplicate' ? (group?.ids.slice() ?? []) : [];
  }
  // Derived the picker from the actual canvas selection instead of retaining a stale independently selected family.
  const ids = new Set(selectionIds);
  const group = groups.find(
    (item) => item.ids.length === ids.size && item.ids.every((id) => ids.has(id)),
  );
  function create(duplicate: boolean) {
    try {
      const label = name.trim();
      if (!label || label.length > 80)
        throw new Error('Enter a cash-flow group name of 1–80 characters.');
      if (
        duplicate &&
        (!group ||
          group.ids.length !== duplicateIds.current.length ||
          !group.ids.every((id) => duplicateIds.current.includes(id)))
      )
        throw new Error('The selected group changed. Cancel and choose Duplicate group again.');
      // Reused validated import construction for a zero-value starter instead of inventing financial balances.
      const next =
        duplicate && group
          ? duplicateCashFlowGroup(graph, group.ids, label)
          : buildCsvGraph(
              ['INCOME', 'CHECKING', 'EXPENSE', 'INVESTMENT'].map((type, key) => ({
                key,
                name: {
                  INCOME: 'Income',
                  CHECKING: 'Checking',
                  EXPENSE: 'Living costs',
                  INVESTMENT: 'Investments',
                }[type]!,
                amount: '0',
                type: type as 'INCOME' | 'CHECKING' | 'EXPENSE' | 'INVESTMENT',
                group: label,
                frequency: 'monthly',
                apr: '0',
                payment: '',
                note: '',
                include: true,
              })),
              graph,
            );
      const valid = parseGraph(next);
      onUpdate(valid);
      const added = valid.nodes.filter((n) => !graph.nodes.some((old) => old.id === n.id));
      onSelect(added.map((n) => n.id));
      cancel();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create cash-flow group.');
    }
  }
  return (
    <section
      className="scenario-workspace mb-4 space-y-3 rounded-xl border p-4"
      aria-label="Cash-flow groups"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="m-0 text-[14px] font-semibold">Your scenario workspace</h3>
          <p className="scenario-workspace-description mb-0 mt-1 text-[12px] leading-relaxed">
            {groups.length} connected cash-flow group{groups.length === 1 ? '' : 's'} · Select a
            group to bring it into view or run its own forecast.
          </p>
        </div>
        <button className={button} onClick={onImport}>
          Import spreadsheet CSV
        </button>
      </div>
      <CashFlowGroupPicker
        groups={groups}
        group={group}
        selectionCount={selectionIds.length}
        onSelect={(next) => {
          cancel();
          onSelect(next);
        }}
        onPurpose={(current, kind) => {
          // Applied purpose to a complete selected group, never to an unrelated or partial family.
          onUpdate({
            ...graph,
            nodes: graph.nodes.map((node) =>
              current.ids.includes(node.id) ? { ...node, scenarioKind: kind } : node,
            ),
          });
        }}
      />
      <GroupSimulationControls
        graph={simulationGraph}
        model={model}
        onModelChange={onModelChange}
        onSimulate={onSimulate}
      />
      <div className="flex flex-wrap gap-2">
        <button
          className={button}
          aria-expanded={creation === 'new'}
          onClick={(event) => begin('new', event.currentTarget)}
        >
          New cash-flow group
        </button>
        <button
          className={button}
          disabled={!group}
          aria-expanded={creation === 'duplicate'}
          onClick={(event) => begin('duplicate', event.currentTarget)}
        >
          Duplicate group
        </button>
        <button
          className={button}
          disabled={!combined.length}
          onClick={() => onSelect(combined.flatMap((item) => item.ids))}
        >
          {includeAlternatives ? 'Select all groups' : 'Select plan groups'}
        </button>
        <button
          className={`${button} scenario-workspace-danger sm:ml-auto`}
          disabled={!graph.nodes.length}
          onClick={() => {
            // Cleared all nodes and routes in one undoable edit only after the explicit destructive action was confirmed.
            if (
              window.confirm(
                'Clear every node and connection from this workspace? You can use Undo to restore them.',
              )
            ) {
              onUpdate({ ...graph, nodes: [], edges: [] });
              onSelect([]);
              cancel();
            }
          }}
        >
          Clear workspace
        </button>
      </div>
      <label className="flex items-center gap-2 text-[12px] scenario-workspace-description">
        <input
          type="checkbox"
          checked={includeAlternatives}
          onChange={(event) => setIncludeAlternatives(event.target.checked)}
        />
        Include what-if groups when selecting all
      </label>
      {creation && (
        <form
          className="scenario-workspace-draft flex flex-wrap items-end gap-2 rounded-lg border p-3"
          onSubmit={(event) => {
            event.preventDefault();
            create(creation === 'duplicate');
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              cancel();
            }
          }}
        >
          <label className="flex min-w-0 flex-col gap-2 text-[12px] font-medium">
            {creation === 'duplicate' ? 'Name this variation' : 'Name your new group'}
            <input
              ref={nameInput}
              aria-label="New cash-flow group name"
              className="scenario-workspace-input min-w-0 w-full rounded-lg border p-2 text-[12px] sm:w-64"
              placeholder="e.g. Earlier retirement"
              maxLength={80}
              value={name}
              aria-invalid={!!error}
              aria-describedby={error ? 'group-name-error' : undefined}
              onChange={(event) => {
                setName(event.target.value);
                setError('');
              }}
            />
          </label>
          <button type="submit" className={`${button} scenario-workspace-action`}>
            {creation === 'duplicate' ? 'Create variation' : 'Create group'}
          </button>
          <button type="button" className={button} onClick={cancel}>
            Cancel
          </button>
          {error && (
            <p id="group-name-error" role="alert" className="m-0 w-full text-[12px] text-coral">
              {error}
            </p>
          )}
        </form>
      )}
      <p className="scenario-workspace-description m-0 text-[12px] leading-relaxed">
        Scroll to zoom · Hold the wheel to pan · Box-select, then drag selected nodes with the
        cursor or hand. Every simulation button follows the current canvas selection, including any
        what-if nodes you select.
      </p>
    </section>
  );
}
