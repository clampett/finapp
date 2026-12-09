import { downloadCsv } from '../common/csv-export';
import { scenarioCsv } from './scenario-csv';
import { AccountEditor } from './AccountEditor';
import { Canvas } from './Canvas';
import { CanvasToolbar } from './CanvasToolbar';
import { RemovedNodesPanel } from './RemovedNodesPanel';
import { restoreNodes } from './graph-workspace';
import { ConnectionEditor } from './ConnectionEditor';
import { lazy, Suspense, useState } from 'react';
import { useSearchTarget, useSearchCommand, revealSearchElement } from '../search/SearchNavigation';
import { CashFlowGroups } from './CashFlowGroups';
import { cashFlowGroups } from './cash-flow-groups';
const CsvImport = lazy(() => import('./import/CsvImport').then((m) => ({ default: m.CsvImport })));
import type { GraphData, SimulationType } from '../common/finance';
import type { useGraphEditing } from './useGraphEditing';
import type { useScenarioGraph } from './useScenarioGraph';

export function WorkspaceCanvas({
  scenario,
  editor,
  search,
  simulationGraph,
  model,
  onModelChange,
  userId,
  onSimulate,
}: {
  scenario: ReturnType<typeof useScenarioGraph>;
  editor: ReturnType<typeof useGraphEditing>;
  search: string;
  simulationGraph: GraphData;
  model: SimulationType;
  onModelChange: (type: SimulationType) => void;
  userId: number;
  onSimulate: (type: SimulationType) => void;
}) {
  const [csvOpen, setCsvOpen] = useState(false);
  const [focusRevision, setFocusRevision] = useState(0);
  const [importNotice, setImportNotice] = useState('');
  const target = useSearchTarget('graph');
  const { graph, live, original, history, error, update } = scenario;
  const {
    editingEdge,
    setEditingEdge,
    showArchive,
    setShowArchive,
    tool,
    setTool,
    connecting,
    selectionIds,
    setSelectionIds,
    edgeSelectionIds,
    setEdgeSelectionIds,
    pendingEdge,
    setPendingEdge,
    compact,
    setCompact,
    reportCenter,
    selected,
    setSelected,
    importRef,
    travel,
    selectAccount,
    selectEdge,
    toggleSelection,
    selectGroup,
    add,
    reset,
    arrange,
    connectNodes,
    activeEdge,
  } = editor;
  useSearchCommand(target, true, (target) => {
    if (target.kind === 'node') {
      const node = graph.nodes.find((n) => n.id === target.id);
      if (!node) {
        setImportNotice(
          'That node is no longer available. Search again for the current workspace.',
        );
        return;
      }
      if (node.archived) {
        setSelected(null);
        setShowArchive(true);
        setImportNotice(`Opened recently removed nodes for ${node.name}.`);
      } else {
        setTool('select');
        selectAccount(node);
        setFocusRevision((n) => n + 1);
        setImportNotice(`Opened ${node.name} from workspace search.`);
      }
    } else if (target.kind === 'edge') {
      const edge = live.edges.find((e) => e.id === target.id);
      if (!edge) {
        setImportNotice(
          'That connection is no longer available. Search again for the current workspace.',
        );
        return;
      }
      selectEdge(edge.id);
      setSelectionIds([edge.sourceNodeId, edge.targetNodeId]);
      setTool('select');
      setFocusRevision((n) => n + 1);
      setImportNotice('Opened the matching connection and framed its two accounts.');
    } else if (target.kind === 'group') {
      const group = cashFlowGroups(graph).find((g) => g.id === target.id);
      if (!group) {
        setImportNotice('That cash-flow group has changed. Search again for the current group.');
        return;
      }
      selectGroup(group.ids);
      setTool('select');
      setFocusRevision((n) => n + 1);
      setImportNotice(`Selected ${group.name} · ${group.ids.length} nodes.`);
    } else if (target.kind === 'section') {
      if (target.section === 'import') setCsvOpen(true);
      else if (target.section === 'removed') setShowArchive(true);
      else if (['monte_carlo', 'markov', 'debt'].includes(target.section ?? '')) {
        onModelChange(target.section as SimulationType);
        setImportNotice(
          'Choose the nodes you want to simulate, then use Run simulation in the canvas toolbar.',
        );
      }
    }
    requestAnimationFrame(() =>
      revealSearchElement(document.querySelector<HTMLElement>('.canvas-host')),
    );
  });
  // Kept the editing toolbar and inspectors with the canvas that renders them.
  const toolbar = (
    <CanvasToolbar
      canvasAvailable
      simulationGraph={simulationGraph}
      model={model}
      onSimulate={onSimulate}
      canUndo={!!history.past.length}
      canRedo={!!history.future.length}
      compact={compact}
      connecting={connecting}
      tool={tool}
      onToolChange={(value) => {
        setTool(value);
        setSelected(null);
        setEditingEdge(null);
        setPendingEdge(null);
        setShowArchive(false);
      }}
      removed={graph.nodes.filter((node) => node.archived).length}
      canReset={!!original}
      onUndo={() => travel('undo')}
      onRedo={() => travel('redo')}
      onDensity={() => setCompact(!compact)}
      onConnect={() => {
        setTool(connecting ? 'select' : 'connect');
        setSelected(null);
        setEditingEdge(null);
        setPendingEdge(null);
        setShowArchive(false);
      }}
      onSelectAll={() => {
        selectGroup(live.nodes.filter((node) => !node.disabled).map((node) => node.id));
        setTool('select');
      }}
      onArrange={() => {
        arrange();
        setFocusRevision((value) => value + 1);
      }}
      onRestore={() => {
        setSelectionIds([]);
        setEdgeSelectionIds([]);
        setShowArchive(!showArchive);
        setSelected(null);
        setEditingEdge(null);
        setPendingEdge(null);
      }}
      onImport={() => importRef.current?.click()}
      onExport={() => downloadCsv(scenarioCsv(graph), `finapp-scenario-${userId}.csv`)}
      onReset={reset}
      onAdd={() => {
        setSelectionIds([]);
        setEdgeSelectionIds([]);
        setTool('select');
        setShowArchive(false);
        setEditingEdge(null);
        setPendingEdge(null);
        add();
      }}
    />
  );
  const archivePanel = showArchive ? (
    <RemovedNodesPanel
      nodes={graph.nodes}
      onRestore={(ids) => update(restoreNodes(graph, ids))}
      onClose={() => setShowArchive(false)}
    />
  ) : null;
  const inspector = (
    <>
      {selected && (
        <AccountEditor
          key={selected.id}
          node={selected}
          graph={live}
          onClose={() => setSelected(null)}
          onEditRoute={selectEdge}
          onSave={(n) => {
            // Preserved the local draft when validation rejected a save, including a full workspace.
            const saved = update({
              ...graph,
              nodes: graph.nodes.some((a) => a.id === n.id)
                ? graph.nodes.map((a) => (a.id === n.id ? n : a))
                : [...graph.nodes, n],
            });
            if (saved) setSelected(null);
          }}
          onDelete={() => {
            update({
              ...graph,
              nodes: graph.nodes.map((node) =>
                node.id === selected.id ? { ...node, archived: true } : node,
              ),
            });
            setSelected(null);
            setSelectionIds([]);
            setEdgeSelectionIds([]);
          }}
        />
      )}
      {activeEdge && (
        <ConnectionEditor
          key={activeEdge.id}
          graph={live}
          edge={activeEdge}
          isNew={!!pendingEdge}
          onClose={() => {
            setEditingEdge(null);
            setPendingEdge(null);
          }}
          onSave={(edge) => {
            // Retained an invalid route draft so the user could correct it without re-entering its details.
            const saved = update({
              ...graph,
              edges: graph.edges.some((item) => item.id === edge.id)
                ? graph.edges.map((item) => (item.id === edge.id ? edge : item))
                : [...graph.edges, edge],
            });
            if (saved) {
              setEditingEdge(null);
              setPendingEdge(null);
            }
          }}
          onDelete={() => {
            if (!pendingEdge)
              update({ ...graph, edges: graph.edges.filter((edge) => edge.id !== editingEdge) });
            setEditingEdge(null);
            setEdgeSelectionIds([]);
            setPendingEdge(null);
          }}
        />
      )}
    </>
  );
  return (
    <>
      <CashFlowGroups
        graph={graph}
        selectionIds={selectionIds}
        simulationGraph={simulationGraph}
        model={model}
        onModelChange={onModelChange}
        onUpdate={update}
        onSelect={(ids) => {
          setImportNotice('');
          selectGroup(ids);
          setTool('select');
          // Framed the chosen group immediately rather than leaving a new variation offscreen.
          setFocusRevision((value) => value + 1);
        }}
        onSimulate={onSimulate}
        onImport={() => setCsvOpen(true)}
      />
      {csvOpen && (
        <Suspense fallback={<p role="status">Opening spreadsheet review…</p>}>
          <CsvImport
            graph={graph}
            onCommit={(next) => {
              // Selected and framed all newly created nodes so a successful import was immediately visible.
              const existing = new Set(graph.nodes.map((node) => node.id));
              const added = next.nodes.filter((node) => !existing.has(node.id));
              update(next);
              selectGroup(added.map((node) => node.id));
              setTool('select');
              setFocusRevision((value) => value + 1);
              const groups = cashFlowGroups({ nodes: added, edges: next.edges });
              setImportNotice(
                `Imported ${added.length} nodes in ${groups.length} cash-flow groups. All imported nodes are selected. Pan to explore, choose a group, or use Fit selection to see the full set.`,
              );
            }}
            onClose={() => setCsvOpen(false)}
          />
        </Suspense>
      )}
      {importNotice && (
        <p
          role="status"
          className="mb-3 rounded-lg border border-mint/30 bg-mint/10 p-3 text-sm text-text"
        >
          {importNotice}
        </p>
      )}
      <Canvas
        focusRevision={focusRevision}
        toolbar={toolbar}
        feedback={error}
        panel={showArchive ? archivePanel : selected || activeEdge ? inspector : null}
        connecting={connecting}
        tool={tool}
        selectionIds={selectionIds}
        edgeSelectionIds={edgeSelectionIds}
        onGroupSelect={selectGroup}
        onConnect={connectNodes}
        onViewportCenter={reportCenter}
        graph={live}
        selected={selected?.id}
        search={search}
        onSelect={selectAccount}
        onToggleSelection={toggleSelection}
        onEdgeSelect={selectEdge}
        compact={compact}
        onMove={(positions) => {
          setSelectionIds(Object.keys(positions));
          setEdgeSelectionIds([]);
          setSelected(null);
          setEditingEdge(null);
          update({
            ...graph,
            nodes: graph.nodes.map((node) =>
              positions[node.id] ? { ...node, position: positions[node.id] } : node,
            ),
          });
        }}
      />
    </>
  );
}
