import { localBudgetDate } from '../budgeting/budget-validation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchTarget, useSearchCommand, revealSearchElement } from '../search/SearchNavigation';
import {
  getScenarioSalary,
  getScenarioDebts,
  getScenarioBudgetComparison,
} from '../budgeting/budgeting-bridge';
import {
  DEMO_BUDGET_ENC_PREFIX,
  toB64,
  fromB64,
  getDemoStorageSecret,
  deriveDemoCryptoKey,
  encryptForDemoStorage,
  decryptFromDemoStorage,
} from '../budgeting/budget-crypto';
import type {
  TransactionKind,
  StockTxnType,
  RecurrenceFrequency,
  Transaction,
  Stock,
  StockPosition,
  RecurringTransaction,
  AccountOption,
  BudgetingTabProps,
} from '../budgeting/types';
import { PersonalAssets } from '../assets/PersonalAssets';
import { BudgetSummaryCards } from '../budgeting/BudgetSummaryCards';
import { BudgetStrategyCard } from '../budgeting/BudgetStrategyCard';
import {
  DEFAULT_BUDGET_STRATEGY,
  evaluateBudgetStrategy,
  loadSavedBudgetStrategy,
  saveBudgetStrategy,
} from '../budgeting/budget-strategy';
import type { BudgetStrategyConfig } from '../budgeting/budget-strategy';
import { TransactionSection } from '../budgeting/TransactionSection';
import { StockSection } from '../budgeting/StockSection';
import { RecurringSection } from '../budgeting/RecurringSection';
import { SearchFilterBar } from '../budgeting/SearchFilterBar';
import {
  filterPersonalAssets,
  filterRecurringTransactions,
  filterStocks,
  filterTransactions,
  normalizeSearchQuery,
} from '../budgeting/budgeting-filters';
import { useBudgetData } from '../budgeting/useBudgetData';
import { useBudgetActions } from '../budgeting/useBudgetActions';

// Re-export for compatibility with tests & external consumers
export {
  DEMO_BUDGET_ENC_PREFIX,
  toB64,
  fromB64,
  getDemoStorageSecret,
  deriveDemoCryptoKey,
  encryptForDemoStorage,
  decryptFromDemoStorage,
};
export type {
  TransactionKind,
  StockTxnType,
  RecurrenceFrequency,
  Transaction,
  Stock,
  StockPosition,
  RecurringTransaction,
  AccountOption,
  BudgetingTabProps,
};

function formatTabCount(filtered: number, total: number, isFiltered: boolean): string {
  return isFiltered ? `${filtered}/${total}` : `${total}`;
}

export function BudgetingTab(props: BudgetingTabProps) {
  const { graph } = props;
  const assetSourceGraph = props.rawGraph ?? graph;
  const budgetData = useBudgetData(props);
  const actions = useBudgetActions(props, budgetData);

  const [searchQuery, setSearchQuery] = useState('');
  const searchTarget = useSearchTarget('budgeting');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [today] = useState(localBudgetDate);
  const [paused, setPaused] = useState(false);
  const ledgerRef = useRef<HTMLElement>(null);
  // Revealed the destination after React committed a shortcut's selected record type and form.
  function revealRecords() {
    requestAnimationFrame(() => {
      ledgerRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
      ledgerRef.current?.focus({ preventScroll: true });
    });
  }

  const {
    userId,
    isDemo,
    activeSubTab,
    setActiveSubTab,
    transactions,
    stocks,
    positions,
    recurringList,
    dbAccounts,
    initialLoaded,
    refreshing,
    generating,
    statusMessage,
    setStatusMessage,
    activeLoad,
    transDraft,
    setTransDraft,
    showTransForm,
    setShowTransForm,
    editingTransId,
    setEditingTransId,
    stockDraft,
    setStockDraft,
    showStockForm,
    setShowStockForm,
    editingStockId,
    setEditingStockId,
    currentPrices,
    quotePrice,
    fetchingQuote,
    detectedDividend,
    tradeModal,
    setTradeModal,
    recurDraft,
    setRecurDraft,
    showRecurForm,
    setShowRecurForm,
    editingRecurId,
    setEditingRecurId,
    availableAccounts,
    totalPurchasedValue,
    totalPortfolioValue,
    currentTotals,
    currentNetWorth,
    loadData,
  } = budgetData;

  const {
    handleOpenAddTransaction,
    handleEditTransaction,
    handleSaveTransaction,
    handleDeleteTransaction,
    handleOpenAddStock,
    handleEditStock,
    handleSaveStock,
    handleDeleteStock,
    handleOpenTrade,
    handleExecuteTrade,
    handleOpenAddRecurring,
    handleSaveRecurring,
    handleDeleteRecurring,
    handleGenerateDueOccurrences,
    handleImportScenarioSalary,
    handleImportScenarioDebts,
  } = actions;

  useSearchCommand(
    searchTarget,
    !refreshing &&
      (searchTarget?.kind === 'section' || searchTarget?.kind === 'page' || initialLoaded),
    (searchTarget) => {
      if (searchTarget.kind === 'page') return;
      if (searchTarget.kind !== 'section' && activeLoad.current) return false;
      setSearchQuery('');
      setStartDate('');
      setEndDate('');
      setShowTransForm(false);
      setShowRecurForm(false);
      setShowStockForm(false);
      if (
        searchTarget.kind === 'section' &&
        ['transactions', 'recurring', 'stocks', 'assets'].includes(searchTarget.section ?? '')
      ) {
        setActiveSubTab(searchTarget.section as 'transactions' | 'recurring' | 'stocks' | 'assets');
      } else if (searchTarget.kind === 'transaction') {
        setActiveSubTab('transactions');
        const record = transactions.find((t) => String(t.id) === searchTarget.id);
        if (record) handleEditTransaction(record);
        else
          setStatusMessage({
            type: 'info',
            text: 'That transaction is no longer available. Search again for current records.',
          });
      } else if (searchTarget.kind === 'recurring') {
        setActiveSubTab('recurring');
        const record = recurringList.find((t) => String(t.id) === searchTarget.id);
        if (record) {
          setEditingRecurId(record.id ?? null);
          setRecurDraft(record);
          setShowRecurForm(true);
        } else
          setStatusMessage({
            type: 'info',
            text: 'That recurring record is no longer available. Search again for current records.',
          });
      } else if (searchTarget.kind === 'stock') {
        setActiveSubTab('stocks');
        const record = stocks.find((t) => String(t.id) === searchTarget.id);
        if (record) handleEditStock(record);
      }
      revealRecords();
      if (searchTarget.kind === 'transaction' || searchTarget.kind === 'recurring')
        requestAnimationFrame(() => {
          const field = [
            ...(ledgerRef.current?.querySelectorAll<HTMLInputElement>('input') ?? []),
          ].find((input) => input.value === searchTarget.label);
          if (field) revealSearchElement(field);
        });
    },
  );

  const normalizedQuery = normalizeSearchQuery(searchQuery);
  const hasDateFilters = Boolean(startDate || endDate);
  const hasActiveFilters = Boolean(normalizedQuery || hasDateFilters);
  const hasStockFilters = Boolean(normalizedQuery);

  const filteredTransactions = useMemo(
    () => filterTransactions(transactions, searchQuery, startDate, endDate),
    [transactions, searchQuery, startDate, endDate],
  );

  const filteredRecurring = useMemo(
    () => filterRecurringTransactions(recurringList, searchQuery, startDate, endDate),
    [recurringList, searchQuery, startDate, endDate],
  );

  const filteredStocks = useMemo(() => filterStocks(stocks, searchQuery), [stocks, searchQuery]);

  const totalAssetsCount = useMemo(
    () => assetSourceGraph.nodes.filter((n) => n.nodeType === 'ASSET' && !n.archived).length,
    [assetSourceGraph.nodes],
  );

  const filteredAssetsCount = useMemo(
    () =>
      filterPersonalAssets(assetSourceGraph.nodes, searchQuery, startDate, endDate).filter(
        (node) => !node.archived,
      ).length,
    [assetSourceGraph.nodes, searchQuery, startDate, endDate],
  );

  // Aligned recorded charts, totals, exports and the ledger to the same explicit filters.
  const reportingTransactions = filteredTransactions;
  const totalIncome = reportingTransactions
    .filter((t) => t.kind === 'income')
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);

  const totalExpense = reportingTransactions
    .filter((t) => t.kind === 'expense')
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);

  const scenarioSalary = getScenarioSalary(graph);
  const scenarioDebts = getScenarioDebts(graph);
  const budgetComparison = getScenarioBudgetComparison(graph, totalIncome, totalExpense);

  const strategyScope = `${isDemo ? 'demo' : 'user'}:${userId || 1}`;
  const [strategyState, setStrategyState] = useState<{
    scope: string;
    savedConfig: BudgetStrategyConfig | null;
    draftConfig: BudgetStrategyConfig;
    isSelecting: boolean;
  }>(() => {
    const saved = loadSavedBudgetStrategy(userId, isDemo);
    return {
      scope: strategyScope,
      savedConfig: saved,
      draftConfig: saved ?? { ...DEFAULT_BUDGET_STRATEGY },
      isSelecting: saved === null,
    };
  });
  useEffect(() => {
    if (strategyState.scope !== strategyScope) {
      const saved = loadSavedBudgetStrategy(userId, isDemo);
      setStrategyState({
        scope: strategyScope,
        savedConfig: saved,
        draftConfig: saved ?? { ...DEFAULT_BUDGET_STRATEGY },
        isSelecting: saved === null,
      });
    }
  }, [strategyScope, strategyState.scope, userId, isDemo]);

  const savedStrategyConfig =
    strategyState.scope === strategyScope
      ? strategyState.savedConfig
      : loadSavedBudgetStrategy(userId, isDemo);
  const draftStrategyConfig =
    strategyState.scope === strategyScope
      ? strategyState.draftConfig
      : (savedStrategyConfig ?? { ...DEFAULT_BUDGET_STRATEGY });
  const isSelectingStrategy =
    strategyState.scope === strategyScope
      ? strategyState.isSelecting
      : savedStrategyConfig === null;

  const handleChangeStrategyDraft = (next: BudgetStrategyConfig) => {
    setStrategyState((prev) => ({
      scope: strategyScope,
      savedConfig: prev.scope === strategyScope ? prev.savedConfig : savedStrategyConfig,
      draftConfig: next,
      isSelecting: true,
    }));
  };

  const handleSaveStrategy = (next: BudgetStrategyConfig) => {
    saveBudgetStrategy(userId, isDemo, next);
    setStrategyState({
      scope: strategyScope,
      savedConfig: next,
      draftConfig: next,
      isSelecting: false,
    });
  };

  const handleStartChangeStrategy = () => {
    setStrategyState({
      scope: strategyScope,
      savedConfig: savedStrategyConfig,
      draftConfig: savedStrategyConfig ?? { ...DEFAULT_BUDGET_STRATEGY },
      isSelecting: true,
    });
  };

  const handleCancelChangeStrategy = () => {
    if (!savedStrategyConfig) return;
    setStrategyState({
      scope: strategyScope,
      savedConfig: savedStrategyConfig,
      draftConfig: savedStrategyConfig,
      isSelecting: false,
    });
  };

  const handleResetStrategyDraft = () => {
    handleChangeStrategyDraft({ ...DEFAULT_BUDGET_STRATEGY });
  };

  const activeStrategyConfig = savedStrategyConfig ?? draftStrategyConfig;

  const strategyEvaluation = useMemo(
    () =>
      evaluateBudgetStrategy({
        transactions: reportingTransactions,
        recurring: recurringList,
        totalPortfolioValue,
        graphNodes: assetSourceGraph.nodes,
        config: activeStrategyConfig,
      }),
    [
      reportingTransactions,
      recurringList,
      totalPortfolioValue,
      assetSourceGraph.nodes,
      activeStrategyConfig,
    ],
  );

  const matchedDebtNode = graph?.nodes?.find(
    (n) =>
      n.nodeType === 'DEBT' &&
      !n.archived &&
      !n.disabled &&
      (n.name.trim().toLowerCase() === (transDraft.accountName || '').trim().toLowerCase() ||
        (transDraft.description || '').trim().toLowerCase().includes(n.name.trim().toLowerCase())),
  );

  const matchedRecurDebtNode = graph?.nodes?.find(
    (n) =>
      n.nodeType === 'DEBT' &&
      !n.archived &&
      !n.disabled &&
      (n.name.trim().toLowerCase() === (recurDraft.accountName || '').trim().toLowerCase() ||
        (recurDraft.description || '').trim().toLowerCase().includes(n.name.trim().toLowerCase())),
  );

  return (
    <div className={`budget-workspace bd-workspace w-full mx-auto ${paused ? 'bd-paused' : ''}`}>
      {/* Serialized changes while keeping current records and save progress visible. */}
      <p role="status" className="bd-save-status">
        {actions.saving
          ? 'Saving your changes…'
          : statusMessage?.type === 'error'
            ? statusMessage.text
            : 'Charts and recorded totals follow your ledger filters. Monthly plans and current balances stay separate.'}
      </p>
      <fieldset disabled={actions.saving} className="min-w-0 w-full m-0 border-0 p-0">
        {/* KPI Cards & Scenario Alignment */}
        <BudgetSummaryCards
          currentNetWorth={currentNetWorth}
          currentTotals={currentTotals}
          totalPortfolioValue={totalPortfolioValue}
          scenarioSalary={scenarioSalary}
          scenarioDebts={scenarioDebts}
          budgetComparison={budgetComparison}
          transactions={reportingTransactions}
          recurring={recurringList}
          today={today}
          startDate={startDate}
          endDate={endDate}
          search={searchQuery}
          paused={paused}
          onPause={() => setPaused(!paused)}
          onDates={(start, end) => {
            setStartDate(start);
            setEndDate(end);
          }}
          onAddTransaction={() => {
            setActiveSubTab('transactions');
            handleOpenAddTransaction();
            revealRecords();
          }}
          onNavigateAssets={() => {
            setActiveSubTab('assets');
            revealRecords();
          }}
          onNavigateRecords={() => {
            setActiveSubTab('transactions');
            revealRecords();
          }}
          onNavigateRecurring={() => {
            setActiveSubTab('recurring');
            revealRecords();
          }}
          onImportScenarioSalary={async () => {
            await handleImportScenarioSalary();
            setActiveSubTab('recurring');
            revealRecords();
          }}
          onImportScenarioDebts={async () => {
            await handleImportScenarioDebts();
            setActiveSubTab('recurring');
            revealRecords();
          }}
        />

        <BudgetStrategyCard
          savedConfig={savedStrategyConfig}
          draftConfig={draftStrategyConfig}
          evaluation={strategyEvaluation}
          isSelecting={isSelectingStrategy}
          onChangeDraft={handleChangeStrategyDraft}
          onSaveStrategy={handleSaveStrategy}
          onStartChangeStrategy={handleStartChangeStrategy}
          onCancelChangeStrategy={handleCancelChangeStrategy}
          onResetDraftDefault={handleResetStrategyDraft}
        />

        {/* Framed the original ledger workflows beneath the recorded activity dashboard. */}
        <section ref={ledgerRef} tabIndex={-1} className="bd-ledger" aria-label="Budget records">
          <div className="bd-ledger-heading">
            <div>
              <p className="bd-eyebrow">RECORDS</p>
              <h3>Transactions and assets</h3>
              <p>Manage transactions, recurring schedules, stock holdings and personal assets.</p>
            </div>
          </div>
          {/* Summarized recorded activity for the selected reporting period. */}
          {statusMessage && (
            <div
              role="status"
              style={{
                padding: '10px 14px',
                borderRadius: '6px',
                marginBottom: '1rem',
                background:
                  statusMessage.type === 'error'
                    ? 'var(--ui-paint-3d1b1b)'
                    : statusMessage.type === 'success'
                      ? 'var(--ui-paint-143825)'
                      : 'var(--ui-paint-1e2838)',
                color:
                  statusMessage.type === 'error'
                    ? 'var(--ui-paint-fca5a5)'
                    : statusMessage.type === 'success'
                      ? 'var(--ui-paint-86efac)'
                      : 'var(--ui-paint-93c5fd)',
                border: `1px solid ${statusMessage.type === 'error' ? 'var(--ui-paint-7f1d1d)' : statusMessage.type === 'success' ? 'var(--ui-paint-166534)' : 'var(--ui-paint-2563eb)'}`,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>{statusMessage.text}</span>
              <button
                type="button"
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'inherit',
                  cursor: 'pointer',
                  fontWeight: 'bold',
                }}
                onClick={() => setStatusMessage(null)}
              >
                ✕
              </button>
            </div>
          )}

          <SearchFilterBar
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            startDate={startDate}
            onStartDateChange={setStartDate}
            endDate={endDate}
            onEndDateChange={setEndDate}
            hasActiveFilters={activeSubTab === 'stocks' ? hasStockFilters : hasActiveFilters}
            showDateFilters={activeSubTab !== 'stocks'}
            searchPlaceholder={
              activeSubTab === 'stocks'
                ? 'Search stocks by ticker, company, or exchange...'
                : 'Search by name, category, or account...'
            }
            onClear={() => {
              setSearchQuery('');
              setStartDate('');
              setEndDate('');
            }}
          />

          {/* Navigation Sub-Tabs */}
          <div className="bd-navigation" role="group" aria-label="Budget record type">
            <button
              type="button"
              onClick={() => setActiveSubTab('transactions')}
              aria-pressed={activeSubTab === 'transactions'}
              className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] font-medium cursor-pointer transition-colors ${activeSubTab === 'transactions' ? 'bg-primary text-primary-fg' : 'bg-transparent text-(--ui-text-97a7c2) hover:bg-(--ui-surface-hover-1a2536) hover:text-text'}`}
              style={{ padding: '6px 16px', fontSize: '14px' }}
            >
              Transactions (
              {formatTabCount(filteredTransactions.length, transactions.length, hasActiveFilters)})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('recurring')}
              aria-pressed={activeSubTab === 'recurring'}
              className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] font-medium cursor-pointer transition-colors ${activeSubTab === 'recurring' ? 'bg-primary text-primary-fg' : 'bg-transparent text-(--ui-text-97a7c2) hover:bg-(--ui-surface-hover-1a2536) hover:text-text'}`}
              style={{ padding: '6px 16px', fontSize: '14px' }}
            >
              Recurring Transactions (
              {formatTabCount(filteredRecurring.length, recurringList.length, hasActiveFilters)})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('stocks')}
              aria-pressed={activeSubTab === 'stocks'}
              className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] font-medium cursor-pointer transition-colors ${activeSubTab === 'stocks' ? 'bg-primary text-primary-fg' : 'bg-transparent text-(--ui-text-97a7c2) hover:bg-(--ui-surface-hover-1a2536) hover:text-text'}`}
              style={{ padding: '6px 16px', fontSize: '14px' }}
            >
              Trade ledger ({formatTabCount(filteredStocks.length, stocks.length, hasStockFilters)})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('assets')}
              aria-pressed={activeSubTab === 'assets'}
              className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] font-medium cursor-pointer transition-colors ${activeSubTab === 'assets' ? 'bg-primary text-primary-fg' : 'bg-transparent text-(--ui-text-97a7c2) hover:bg-(--ui-surface-hover-1a2536) hover:text-text'}`}
              style={{ padding: '6px 16px', fontSize: '14px' }}
            >
              Assets ({formatTabCount(filteredAssetsCount, totalAssetsCount, hasActiveFilters)})
            </button>
            <button
              type="button"
              onClick={() => {
                if (!activeLoad.current) void loadData(true, true);
              }}
              disabled={!userId}
              aria-busy={refreshing}
              aria-disabled={refreshing || !userId}
              className="inline-flex items-center justify-center gap-2 min-w-30 aria-busy:cursor-progress whitespace-nowrap rounded-[7px] font-medium cursor-pointer bg-transparent text-(--ui-text-97a7c2) hover:bg-(--ui-surface-hover-1a2536) hover:text-text transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
              style={{ marginLeft: 'auto', padding: '6px 12px', fontSize: '12px' }}
            >
              {refreshing ? (
                <>
                  <span className="stock-loading-spinner" aria-hidden="true" /> Refreshing…
                </>
              ) : (
                '↻ Refresh'
              )}
            </button>
          </div>
          <div
            className="min-h-[1.4em] flex items-center gap-2 text-(--ui-text-91a3bd) text-[13px]"
            role="status"
            aria-live="polite"
          >
            {generating
              ? 'Generating due occurrences. You can keep browsing.'
              : refreshing
                ? 'Refreshing in the background. Your current data stays visible.'
                : ''}
          </div>

          {/* Connected owned property to the canonical scenario instead of the income ledger. */}
          {activeSubTab === 'assets' && (
            <PersonalAssets
              graph={assetSourceGraph}
              onUpdate={props.onUpdateGraph}
              searchQuery={searchQuery}
              startDate={startDate}
              endDate={endDate}
            />
          )}
          {/* SECTION 1: TRANSACTIONS */}
          {activeSubTab === 'transactions' && (
            <TransactionSection
              transactions={filteredTransactions}
              userId={userId}
              isDemo={isDemo}
              hasActiveFilters={hasActiveFilters}
              onOpenAdd={handleOpenAddTransaction}
              onOpenAiAsset={() => setActiveSubTab('assets')}
              onEdit={handleEditTransaction}
              onDelete={handleDeleteTransaction}
              showTransForm={showTransForm}
              editingTransId={editingTransId}
              transDraft={transDraft}
              setTransDraft={setTransDraft}
              availableAccounts={availableAccounts}
              dbAccounts={dbAccounts}
              matchedDebtNode={matchedDebtNode}
              graph={graph}
              onSaveTrans={handleSaveTransaction}
              onCancelTrans={() => {
                setShowTransForm(false);
                setEditingTransId(null);
              }}
            />
          )}

          {/* SECTION 2: STOCKS & POSITIONS */}
          {activeSubTab === 'stocks' && (
            <StockSection
              stocks={filteredStocks}
              positions={positions}
              currentPrices={currentPrices}
              totalPurchasedValue={totalPurchasedValue}
              totalPortfolioValue={totalPortfolioValue}
              userId={userId}
              hasActiveFilters={hasStockFilters}
              onOpenAddStock={handleOpenAddStock}
              onEditStock={handleEditStock}
              onDeleteStock={handleDeleteStock}
              onOpenTrade={handleOpenTrade}
              showStockForm={showStockForm}
              editingStockId={editingStockId}
              stockDraft={stockDraft}
              setStockDraft={setStockDraft}
              fetchingQuote={fetchingQuote}
              quotePrice={quotePrice}
              detectedDividend={detectedDividend}
              onSaveStock={handleSaveStock}
              onCancelStock={() => {
                setShowStockForm(false);
                setEditingStockId(null);
              }}
              tradeModal={tradeModal}
              setTradeModal={setTradeModal}
              availableAccounts={availableAccounts}
              onExecuteTrade={handleExecuteTrade}
              onCancelTrade={() => setTradeModal((prev) => ({ ...prev, open: false }))}
            />
          )}

          {/* SECTION 3: RECURRING TRANSACTIONS */}
          {activeSubTab === 'recurring' && (
            <RecurringSection
              recurringList={filteredRecurring}
              userId={userId}
              isDemo={isDemo}
              hasActiveFilters={hasActiveFilters}
              generating={generating}
              scenarioSalary={scenarioSalary}
              scenarioDebts={scenarioDebts}
              onGenerateDueOccurrences={handleGenerateDueOccurrences}
              onImportScenarioSalary={handleImportScenarioSalary}
              onImportScenarioDebts={handleImportScenarioDebts}
              onOpenAddRecurring={handleOpenAddRecurring}
              onEditRecurring={(r) => {
                setEditingRecurId(r.id ?? null);
                setRecurDraft(r);
                setShowRecurForm(true);
              }}
              onDeleteRecurring={handleDeleteRecurring}
              showRecurForm={showRecurForm}
              editingRecurId={editingRecurId}
              recurDraft={recurDraft}
              setRecurDraft={setRecurDraft}
              matchedRecurDebtNode={matchedRecurDebtNode}
              graph={graph}
              onSaveRecur={handleSaveRecurring}
              onCancelRecur={() => {
                setShowRecurForm(false);
                setEditingRecurId(null);
              }}
            />
          )}
        </section>
      </fieldset>
    </div>
  );
}
