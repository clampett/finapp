import { useCurrency } from '../common/CurrencyContext';
import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import { parseScenarioCsv } from '../workspace/scenario-csv';
import { OverspendingWarning } from '../common/OverspendingWarning';
import { scopeGraph } from '../workspace/graph-workspace';
import { planGraph } from '../workspace/cash-flow-groups';
import { BudgetControls } from '../workspace/BudgetControls';
import { DashboardTab } from './DashboardTab';
import { loadSimulationDefaults, simulationSettingsKey } from '../simulation/simulationPreferences';
import type { UserProfile } from './SettingsTab';
import type { OverviewLayout } from '../common/overview-layout';
import { parseGraph, totals } from '../common/finance';
import type { SimulationType, View } from '../common/finance';
import { useScenarioGraph } from '../workspace/useScenarioGraph';
import { useGraphEditing } from '../workspace/useGraphEditing';
import { useWorkspacePortfolio } from '../workspace/useWorkspacePortfolio';
import { WorkspaceCanvas } from '../workspace/WorkspaceCanvas';
import { WorkspaceAccountTable } from '../workspace/WorkspaceAccountTable';
import { WorkspaceConnections } from '../workspace/WorkspaceConnections';
import { WorkspaceIntro } from '../workspace/WorkspaceIntro';
import { WorkspaceForecastControls, WorkspaceForecastModal } from '../workspace/WorkspaceForecasts';
import { canSimulateSelection } from '../workspace/selection-forecast';
import { SettingsReturnBar } from '../settings/SettingsReturnBar';
import type { SettingsLeaveGuard } from '../settings/settings-return';

const CashFlowTab = lazy(() =>
  import('../cashflow/CashFlowTab').then((m) => ({ default: m.CashFlowTab })),
);
const ScenarioCoach = lazy(() =>
  import('../coach/ScenarioCoach').then((m) => ({ default: m.ScenarioCoach })),
);
const BudgetingTab = lazy(() =>
  import('./BudgetingTab').then((m) => ({ default: m.BudgetingTab })),
);
const Investing = lazy(() => import('./InvestingTab').then((m) => ({ default: m.Investing })));
const SettingsTab = lazy(() => import('./SettingsTab'));
const BalancePreferences = lazy(() =>
  import('../investing/FinancialPreferences').then((m) => ({ default: m.BalancePreferences })),
);
const SimulationPreferences = lazy(() =>
  import('../investing/FinancialPreferences').then((m) => ({ default: m.SimulationPreferences })),
);

export function GraphWorkspace({
  userId,
  demo,
  view,
  search,
  userProfile,
  profileStatus,
  onRetryProfile,
  onUpdateProfile,
  activeTheme,
  onSelectTheme,
  overviewLayout,
  onSelectOverviewLayout,
  onNavigate,
  settingsReturnLabel,
  onCloseSettings,
  registerSettingsGuard,
}: {
  userId: number;
  demo: boolean;
  view: View;
  search: string;
  userProfile: UserProfile;
  profileStatus: 'loading' | 'ready' | 'error';
  onRetryProfile: () => void;
  onUpdateProfile: (updated: UserProfile) => void;
  activeTheme: 'light' | 'dark';
  onSelectTheme: (theme: 'light' | 'dark' | 'system') => void;
  overviewLayout: OverviewLayout;
  onSelectOverviewLayout: (layout: OverviewLayout) => Promise<void> | void;
  onNavigate: (view: View) => void;
  settingsReturnLabel: string;
  onCloseSettings: () => void;
  registerSettingsGuard: (guard: SettingsLeaveGuard | null) => void;
}) {
  const { money } = useCurrency();
  // Composed the graph state, portfolio snapshot, and editor while keeping the active view here.
  const { portfolioValue, dividendFlows, holdings } = useWorkspacePortfolio(userId, demo);
  const scenario = useScenarioGraph(userId, demo);
  const {
    storageKey,
    graph,
    live,
    loaded,
    setLoaded,
    error,
    setError,
    storageStatus,
    setReload,
    update,
  } = scenario;
  const [connections, setConnections] = useState(false);
  const [simType, setSimType] = useState<SimulationType | null>(null);
  const editor = useGraphEditing(scenario, view, simType);
  const { importRef, setSelected, selectionIds, selectEdge } = editor;
  const [model, setModel] = useState<SimulationType>(
    () => loadSimulationDefaults(userId, demo).model,
  );
  // Used the canvas selection as the only forecast scope, without expanding connected families or adding account-wide data.
  const simulationGraph = useMemo(
    () => scopeGraph(graph, 'selected', selectionIds),
    [graph, selectionIds],
  );
  function runSimulation(type: SimulationType) {
    if (!canSimulateSelection(simulationGraph, type)) return;
    // Refreshed persisted defaults at launch, including changes saved in another tab.
    setSimulationDefaults(loadSimulationDefaults(userId, demo));
    setModel(type);
    setSimType(type);
  }
  // Loaded profile-scoped defaults for both demo and signed-in simulations.
  const [simulationDefaults, setSimulationDefaults] = useState(() =>
    loadSimulationDefaults(userId, demo),
  );
  // Excluded what-if alternatives from the real plan while leaving them available in Node Graph.
  const plan = useMemo(() => planGraph(graph), [graph]);
  const t = totals(plan, portfolioValue);
  const filtered = (view === 'graph' ? live : plan).nodes.filter(
    (n) =>
      n.name.toLowerCase().includes(search.toLowerCase()) &&
      (view !== 'investing' || ['INVESTMENT', 'SAVINGS'].includes(n.nodeType)) &&
      (view !== 'cashflow' || ['INCOME', 'EXPENSE', 'DEBT'].includes(n.nodeType)),
  );
  // Kept the close callback stable while budget assumptions changed, preventing
  // the modal's focus trap from resetting the active tax input on every keystroke.
  const closeSimulation = useCallback(() => setSimType(null), []);
  return (
    <div
      className={`workspace-tab-content px-8 pb-4.5 max-[1100px]:px-5.5 max-[1100px]:pb-4.5 max-[760px]:px-4 max-[760px]:pb-4 2xl:px-11 fullscreen:bg-[var(--ui-surface-0c1018)] fullscreen:w-full fullscreen:h-full fullscreen:overflow-auto fullscreen:p-6 max-[650px]:fullscreen:p-3 ${view === 'settings' ? 'mx-auto w-full max-w-6xl' : ''}`}
    >
      {/* Used the coach’s own interactive heading instead of duplicating the tab introduction. */}
      {view === 'settings' && (
        <SettingsReturnBar label={settingsReturnLabel} onClose={onCloseSettings} />
      )}
      {view !== 'ai' &&
        view !== 'cashflow' &&
        view !== 'budgeting' &&
        view !== 'overview' &&
        view !== 'investing' && (
          <WorkspaceIntro view={view} live={live} t={t} demo={demo} storageStatus={storageStatus} />
        )}
      {/* Mount only for a real shortfall. Recovery ends the dismissed episode,
          allowing a later shortfall to warn again without reopening on every edit. */}
      {view !== 'cashflow' &&
        view !== 'overview' &&
        view !== 'ai' &&
        loaded &&
        !error &&
        Math.round(-t.surplus * 100) > 0 && (
          <OverspendingWarning
            key={storageKey}
            income={t.takeHome}
            expenses={t.expenses + t.payments}
            onReviewBudget={() => onNavigate('budgeting')}
          />
        )}
      {/* Kept scenario imports with the graph editor. */}
      {view === 'graph' && (
        <input
          ref={importRef}
          type="file"
          className="sr-only"
          accept=".csv,text/csv,.json,application/json"
          aria-label="Import scenario file"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
              if (file.size > 2000000) throw new Error('Choose a scenario file smaller than 2 MB.');
              const text = await file.text();
              update(
                file.name.toLowerCase().endsWith('.csv')
                  ? parseScenarioCsv(text)
                  : parseGraph(JSON.parse(text)),
              );
              setSelected(null);
            } catch (err) {
              setError((err as Error).message);
            }
            e.target.value = '';
          }}
        />
      )}
      {view !== 'ai' && error && (
        <div
          className="p-[12px_16px] text-xs rounded-lg mb-3.5 flex gap-3.5 items-center justify-between leading-[1.6] bg-(--ui-surface-331d2b) text-(--ui-text-fda4af) border border-(--ui-border-743247)"
          role="alert"
        >
          {error}
          <button
            className="inline-flex items-center justify-center gap-1.75 whitespace-nowrap rounded-[7px] px-3.5 py-1.75 text-[11px] font-medium cursor-pointer bg-(--ui-surface-20293a) text-text border border-(--ui-border-37445c) hover:bg-(--ui-surface-hover-28354c) transition-colors"
            onClick={() => {
              setLoaded(false);
              setError('');
              setReload((n) => n + 1);
            }}
          >
            Retry loading
          </button>
        </div>
      )}
      {loaded && view === 'graph' && (
        <BudgetControls
          graph={plan}
          onChange={(assumptions) => update({ ...graph, assumptions })}
          compact
        />
      )}
      {view === 'graph' && t.surplus < 0 && (
        <div className="p-[12px_16px] text-xs rounded-lg mb-3.5 flex gap-3.5 items-center justify-between leading-[1.6] bg-(--ui-surface-2b251b) border border-(--ui-border-614b2c) text-(--ui-text-e2c384)">
          Your monthly shortfall is {money(-t.surplus)}. Forecasts draw from reserves and
          investments before adding new borrowing.
        </div>
      )}
      {/* Mounted the sample coach and chat independently of account-graph availability. */}
      {view === 'ai' ? (
        <Suspense
          fallback={
            <div className="py-17.5 px-6 text-center text-(--ui-text-8d9fba) text-xs" role="status">
              Loading AI Coach…
            </div>
          }
        >
          <ScenarioCoach
            defaults={simulationDefaults}
            graph={loaded && !error ? plan : undefined}
            onOpenGraph={() => onNavigate('graph')}
          />
        </Suspense>
      ) : !loaded ? (
        <div className="py-17.5 px-6 text-center text-(--ui-text-8d9fba) text-xs" role="status">
          Loading your workspace…
        </div>
      ) : (
        <>
          <div className="flex gap-4 items-stretch max-[1100px]:flex-col">
            <div className="min-w-0 flex-1">
              <Suspense
                fallback={
                  <div
                    className="py-17.5 px-6 text-center text-(--ui-text-8d9fba) text-xs"
                    role="status"
                  >
                    Loading view…
                  </div>
                }
              >
                {view === 'investing' && (
                  <Investing
                    key={`${demo}:${userId}`}
                    storageKey={`finapp-holdings-v1:${demo ? 'demo' : 'user'}:${userId}`}
                    userId={userId}
                    demo={demo}
                  />
                )}
                {view === 'overview' ? (
                  <DashboardTab
                    graph={plan}
                    portfolioValue={portfolioValue}
                    goalsStorageKey={`${storageKey}:goals`}
                    holdings={holdings}
                    dividendFlows={dividendFlows}
                    userId={userId}
                    demo={demo}
                    layout={overviewLayout}
                    onNavigate={onNavigate}
                  />
                ) : view === 'cashflow' ? (
                  <CashFlowTab
                    graph={graph}
                    onUpdate={update}
                    onNavigate={onNavigate}
                    search={search}
                  />
                ) : view === 'budgeting' ? (
                  <BudgetingTab
                    graph={plan}
                    rawGraph={graph}
                    userId={userId}
                    demo={demo}
                    portfolioValue={portfolioValue}
                    onUpdateGraph={update}
                  />
                ) : view === 'settings' ? (
                  <SettingsTab
                    userId={userId}
                    demo={demo}
                    profile={userProfile}
                    profileStatus={profileStatus}
                    onRetryProfile={onRetryProfile}
                    onUpdateProfile={onUpdateProfile}
                    activeTheme={activeTheme}
                    onSelectTheme={onSelectTheme}
                    overviewLayout={overviewLayout}
                    onSelectOverviewLayout={onSelectOverviewLayout}
                    registerLeaveGuard={registerSettingsGuard}
                    simulationSettings={
                      <SimulationPreferences
                        defaults={simulationDefaults}
                        onSave={(value) => {
                          localStorage.setItem(
                            simulationSettingsKey(userId, demo),
                            JSON.stringify(value),
                          );
                          setSimulationDefaults(value);
                          setModel(value.model);
                        }}
                        graph={graph}
                        onUpdate={update}
                        ready={loaded && !error}
                      />
                    }
                    financialSettings={
                      loaded && !error ? (
                        <BalancePreferences
                          graph={graph}
                          onUpdate={update}
                          userId={userId}
                          storageStatus={storageStatus}
                        />
                      ) : (
                        <p role="status" className="text-sm text-muted">
                          Scenario balances are currently unavailable.
                        </p>
                      )
                    }
                  />
                ) : view === 'graph' ? (
                  <WorkspaceCanvas
                    onSimulate={runSimulation}
                    simulationGraph={simulationGraph}
                    model={model}
                    onModelChange={setModel}
                    scenario={scenario}
                    editor={editor}
                    search={search}
                    userId={userId}
                  />
                ) : (
                  <WorkspaceAccountTable
                    view={view}
                    filtered={filtered}
                    graph={graph}
                    live={plan}
                    update={update}
                  />
                )}
              </Suspense>
              {view === 'graph' && (
                <WorkspaceForecastControls
                  live={live}
                  simulationGraph={simulationGraph}
                  selectionIds={selectionIds}
                  onSelect={editor.selectGroup}
                  onSimulate={runSimulation}
                />
              )}
            </div>
          </div>
          {view === 'graph' && (
            <WorkspaceConnections
              graph={graph}
              live={live}
              update={update}
              selectEdge={selectEdge}
              connections={connections}
              onToggle={() => setConnections((open) => !open)}
            />
          )}
        </>
      )}
      <footer className="flex justify-between gap-3 text-(--ui-text-5f728c) text-[9px] mt-6">
        <span>
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-(--ui-surface-73d9af) mr-1 align-middle" />{' '}
          Scenario workspace
        </span>
        <span>Educational modeling · Base amounts and form inputs: USD</span>
      </footer>
      {view === 'graph' && simType && (
        <WorkspaceForecastModal
          onAssumptionsChange={(assumptions) => update({ ...graph, assumptions })}
          onDebtMinimumChange={(id, amount) =>
            update({
              ...graph,
              nodes: graph.nodes.map((node) =>
                node.id === id ? { ...node, minPayment: amount } : node,
              ),
            })
          }
          graphData={simulationGraph}
          scope="selected"
          scopeLabel={`Canvas selection · ${simulationGraph.nodes.length} nodes · ${simulationGraph.edges.length} internal connections`}
          simulationType={simType}
          defaults={simulationDefaults}
          onClose={closeSimulation}
          onOpenCoach={() => {
            closeSimulation();
            onNavigate('ai');
          }}
          onOpenHistory={() => {
            closeSimulation();
            onNavigate('history');
          }}
          portfolioValue={portfolioValue}
          dividendFlows={dividendFlows}
          userId={userId}
          demo={demo}
        />
      )}
    </div>
  );
}
