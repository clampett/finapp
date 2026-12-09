import { useCurrency, CurrencyCode } from '../common/CurrencyContext';
import type { SimulationDefaults } from '../simulation/simulationPreferences';
import { useEffect, useRef, useState } from 'react';

import type { GraphData } from '../common/finance';
import {
  coachChecks,
  coachInputs,
  coachModels,
  coachPresets,
  defaultCoachSettings,
  prepareCoachScenario,
  runCoachComparison,
  sampleScenario,
} from './coach-engine';
import type { CoachComparison, CoachModel, CoachPreset, CoachSettings } from './coach-engine';
import { CoachLab } from './CoachLab';
import type { MarketAssumption } from './CoachLab';
import { CoachBriefing } from './CoachBriefing';
import { Comparison } from './CoachComparison';
import { CoachConversation } from './CoachConversation';
import { useCoachChat } from './useCoachChat';
import { CoachNotebook } from './CoachNotebook';
import type { SavedComparison } from './CoachNotebook';
import { CoachBlueprint } from './CoachBlueprint';
import { useSearchTarget, useSearchCommand, revealSearchElement } from '../search/SearchNavigation';

const button =
  'cursor-pointer rounded-lg border border-border px-4 py-2 text-sm text-text hover:bg-hover-bg disabled:opacity-40';
export function ScenarioCoach({
  graph,
  onOpenGraph,
  defaults,
}: {
  graph?: GraphData;
  onOpenGraph: () => void;
  defaults?: SimulationDefaults;
}) {
  const { money } = useCurrency();
  const [copy, setCopy] = useState<GraphData | null>(null);
  const [preset, setPreset] = useState<CoachPreset>('expenses');
  const [model, setModel] = useState<CoachModel>(
    defaults?.model === 'markov' ? 'markov' : 'monte_carlo',
  );
  const [years, setYears] = useState(defaults?.years ?? 20);
  // Initialized paired comparisons from saved numerical defaults while retaining their manual-return model.
  const [settings, setSettings] = useState<CoachSettings>(() => ({
    ...defaultCoachSettings,
    ...(defaults
      ? {
          annualReturn: defaults.annualReturn / 100,
          inflation: defaults.inflation / 100,
          fee: defaults.fee / 100,
          target: defaults.target,
          investmentRate: defaults.contribution,
        }
      : {}),
  }));
  const [market, setMarket] = useState<MarketAssumption | null>(null);
  const [result, setResult] = useState<CoachComparison | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [view, setView] = useState<'lab' | 'markets' | 'saved'>('lab');
  const [saved, setSaved] = useState<SavedComparison[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const request = useRef<AbortController | null>(null);
  const selected = saved.find((entry) => entry.id === selectedId) ?? saved[0];
  // Grounded notebook questions in the displayed saved run rather than the latest lab result.
  const activeResult = view === 'saved' ? (selected?.result ?? null) : result;
  const chat = useCoachChat(
    activeResult,
    activeResult?.preset ?? preset,
    activeResult?.years ?? years,
  );
  const scenario = copy ?? sampleScenario;
  // Kept both runs on the same snapshot, seed, horizon and baseline assumptions.
  const inputs = coachInputs(
    scenario,
    model,
    years,
    preset,
    market?.volatility ?? (defaults?.volatility ?? 15) / 100,
    settings,
  );
  const checks = coachChecks(scenario);
  useEffect(
    () => () => {
      const pending = request.current;
      request.current = null;
      pending?.abort();
    },
    [],
  );
  // Cancelled pending replies before switching the result context shown beside the conversation.
  function changeView(next: typeof view) {
    if (next !== view) chat.stop();
    setView(next);
  }
  const searchTarget = useSearchTarget('ai');
  useSearchCommand(searchTarget, true, (searchTarget) => {
    if (searchTarget.kind !== 'section') return;
    if (!['lab', 'markets', 'saved', 'chat'].includes(searchTarget.section ?? '')) return;
    changeView(searchTarget.section === 'chat' ? 'lab' : (searchTarget.section as typeof view));
    requestAnimationFrame(() =>
      revealSearchElement(
        document.querySelector<HTMLElement>(
          searchTarget.section === 'chat'
            ? '[aria-label="Ask FinApp a question"]'
            : '[aria-label="Coach workspace"]',
        ),
      ),
    );
  });
  function cancelComparison() {
    const pending = request.current;
    request.current = null;
    pending?.abort();
    setBusy(false);
    setError('Comparison stopped. You can adjust the setup and run again.');
  }
  function clearResult() {
    chat.stop();
    setResult(null);
    setError('');
  }
  function chooseScenario(useCopy: boolean) {
    // Cleared the conversation and results when the user changed data sources.
    setCopy(useCopy && graph ? prepareCoachScenario(graph) : null);
    clearResult();
    chat.resetChat();
  }
  function change(next: {
    model?: CoachModel;
    years?: number;
    preset?: CoachPreset;
    settings?: CoachSettings;
  }) {
    // Invalidated older results before showing controls for a different experiment.
    clearResult();
    if (next.model) setModel(next.model);
    if (next.years) setYears(next.years);
    if (next.preset) setPreset(next.preset);
    if (next.settings) setSettings(next.settings);
  }
  function chooseMarket(value: MarketAssumption | null) {
    if (request.current) return;
    clearResult();
    setMarket(value);
    setView('lab');
  }
  async function compare() {
    if (request.current || !inputs.changed) return;
    clearResult();
    setBusy(true);
    const controller = new AbortController();
    request.current = controller;
    // Applied the same deadline to the two forecasts so partial comparisons were never shown.
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const next = await runCoachComparison(inputs, coachPresets[preset].title, controller.signal);
      if (!controller.signal.aborted) setResult(next);
    } catch (failure) {
      if (request.current === controller)
        setError(
          controller.signal.aborted
            ? 'The comparison timed out. Try again.'
            : failure instanceof Error
              ? failure.message
              : 'The comparison could not be completed.',
        );
    } finally {
      // Released the request slot and stopped any sibling forecast still in flight.
      clearTimeout(timeout);
      controller.abort();
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  function save() {
    if (!result || saved.some((entry) => entry.result === result)) return;
    // Saved immutable result snapshots in this tab only, with a small memory bound.
    setSaved((entries) =>
      [
        {
          id: Date.now(),
          result,
          assumptions: { ...settings, volatility: inputs.baseline.annual_volatility },
          description: `${copy ? 'Scenario copy' : 'Sample scenario'} · ${coachModels[model]} · ${inputs.before} to ${inputs.after} · Target ${money(settings.target)}`,
        },
        ...entries,
      ].slice(0, 4),
    );
  }
  return (
    <div className={`ac-workspace space-y-5 ${paused ? 'ac-paused' : ''}`}>
      <header className="ac-hero ac-reveal">
        <div>
          <p className="mb-2 mt-0 text-xs font-semibold uppercase tracking-widest text-active-text">
            SCENARIO ANALYSIS
          </p>
          <h1>AI Coach</h1>
          <p className="mb-4 mt-2 text-sm text-muted">
            Compare scenario assumptions and review results with the AI assistant. Changes here do
            not edit your graph.
          </p>
          <div className="ac-actions">
            <button
              type="button"
              className="ac-button ac-primary"
              onClick={() => {
                changeView('lab');
                requestAnimationFrame(() =>
                  document.getElementById('coach-lab')?.scrollIntoView({ block: 'start' }),
                );
              }}
            >
              Set up comparison ↓
            </button>
            <button
              type="button"
              className="ac-button"
              aria-pressed={paused}
              onClick={() => setPaused(!paused)}
            >
              {paused ? 'Resume motion' : 'Pause motion'}
            </button>
            <button type="button" className="ac-button" onClick={onOpenGraph}>
              Open Node Graph ↗
            </button>
          </div>
        </div>
        <CoachBlueprint />
      </header>
      <nav aria-label="Coach workspace" className="ac-navigation">
        {(
          [
            ['lab', 'Scenario comparison'],
            ['markets', 'Markets & news'],
            ['saved', `Saved comparisons (${saved.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            className={`${button} ${view === key ? 'border-active-border bg-active-bg text-active-text' : ''}`}
            aria-current={view === key ? 'page' : undefined}
            onClick={() => changeView(key)}
          >
            {label}
          </button>
        ))}
      </nav>
      {view === 'lab' && (
        <>
          <ol className="ac-workflow" aria-label="Comparison workflow">
            <li>
              <span>01</span>
              <div>
                <strong>Select a scenario</strong>
                <small>{copy ? 'Your graph snapshot' : 'Clearly labeled sample data'}</small>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <strong>Adjust an assumption</strong>
                <small>
                  {coachPresets[preset].title} · {inputs.before} → {inputs.after}
                </small>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <strong>Review results</strong>
                <small>
                  {busy
                    ? 'Calculating both paths…'
                    : result
                      ? 'Calculated results ready'
                      : `${coachModels[model]} · ${years} years`}
                </small>
              </div>
            </li>
          </ol>
          <div className="ac-context-strip">
            <span>
              <i />
              {copy ? 'SCENARIO COPY' : 'SAMPLE DATA'}
            </span>
            <span>
              {scenario.nodes.length} nodes · {scenario.edges.length} routes
            </span>
            <span>Same horizon and seed · one changed input</span>
            {result && (
              <button
                type="button"
                className="ac-text-button"
                onClick={() =>
                  document.querySelector('.ac-comparison')?.scrollIntoView({ block: 'start' })
                }
              >
                View comparison ↓
              </button>
            )}
          </div>
        </>
      )}
      <div className="ac-layout">
        <div className="min-w-0 space-y-5">
          {view === 'lab' && (
            <>
              <CoachLab
                copy={!!copy}
                hasGraph={!!graph}
                chooseScenario={chooseScenario}
                model={model}
                years={years}
                preset={preset}
                settings={settings}
                change={change}
                busy={busy}
                inputs={inputs}
                checks={checks}
                compare={() => void compare()}
                error={error}
                market={market}
                setMarket={chooseMarket}
              />
              {busy && (
                <div className="ac-running" role="status">
                  <div>
                    <strong>Calculating the baseline and what-if…</strong>
                    <p>
                      Both forecasts use the same starting snapshot. No partial comparison is shown.
                    </p>
                  </div>
                  <button type="button" className="ac-button" onClick={cancelComparison}>
                    Cancel comparison
                  </button>
                </div>
              )}
              {result && (
                <section className="ac-results-panel">
                  <p className="m-0 text-xs text-muted">
                    {coachModels[model]} · Target {money(settings.target)} in today’s{' '}
                    <CurrencyCode />
                  </p>
                  <Comparison
                    key={result.label + result.years}
                    result={result}
                    settings={{ ...settings, volatility: inputs.baseline.annual_volatility }}
                    description={`${copy ? 'Scenario copy' : 'Sample scenario'} · ${coachModels[model]}`}
                  />
                  <div className="mt-5 flex flex-wrap gap-2">
                    <button
                      className={button}
                      disabled={saved.some((entry) => entry.result === result)}
                      onClick={save}
                    >
                      Save comparison
                    </button>
                    <button
                      className={button}
                      disabled={chat.asking}
                      onClick={() => {
                        void chat.ask(
                          'Help me understand this comparison and one useful next step.',
                        );
                        document
                          .querySelector('.ac-conversation')
                          ?.scrollIntoView({ block: 'nearest' });
                      }}
                    >
                      Talk through my results
                    </button>
                  </div>
                </section>
              )}
              {!result && !busy && (
                <div className="rounded-xl border border-dashed border-border p-5 text-sm text-muted">
                  Start with one question: how would your plan change if expenses grew faster,
                  markets became more volatile, or you invested less? Run a comparison to see the
                  paths and ending outcomes side by side.
                </div>
              )}
            </>
          )}
          {view === 'markets' && (
            <CoachBriefing onAsk={(question) => void chat.ask(question)} onApply={chooseMarket} />
          )}
          {view === 'saved' && (
            <CoachNotebook
              saved={saved}
              selectedId={selectedId}
              onSelect={(id) => {
                chat.stop();
                setSelectedId(id);
              }}
              onRemove={(id) => {
                chat.stop();
                setSaved((entries) => entries.filter((entry) => entry.id !== id));
              }}
            />
          )}
          <p className="px-1 text-xs leading-relaxed text-muted">
            Educational modeling, not a prediction or a recommendation to trade. Historical prices
            and news provide context; they do not determine future returns.
          </p>
        </div>
        <CoachConversation chat={chat} />
      </div>
    </div>
  );
}
