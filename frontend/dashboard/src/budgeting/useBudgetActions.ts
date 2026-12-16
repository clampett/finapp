import { useRef, useState, type FormEvent } from 'react';
import {
  transactionError,
  recurringError,
  validBudgetAmount,
  localBudgetDate,
} from './budget-validation';
import { budgetRequest } from './budget-request';
import { reconcileBudgetGraph } from './budget-graph-update';
import { generateDemoOccurrences } from './budget-occurrences';
import { API_BASE, dollars, parseGraph } from '../common/finance';
import { sessionHeaders } from '../common/session';
import {
  notifyPortfolioUpdated,
  addStockUnified,
  removeStockUnified,
  updateSharesUnified,
} from '../investing/portfolio';
import {
  createSalaryRecurringTemplates,
  createDebtRecurringTemplates,
  syncScenarioTransactionToGraph,
  syncRecurringToGraphNode,
  syncRecurringDeletionToGraph,
} from './budgeting-bridge';
import { decryptFromDemoStorage, encryptForDemoStorage } from './budget-crypto';
import type {
  Transaction,
  Stock,
  StockPosition,
  RecurringTransaction,
  BudgetingTabProps,
  TransactionKind,
} from './types';
import { initialTransaction, initialStock, initialRecurring } from './types';
import type { useBudgetData } from './useBudgetData';

export function useBudgetActions(props: BudgetingTabProps, data: ReturnType<typeof useBudgetData>) {
  const { graph, rawGraph, onUpdateGraph } = props;
  const {
    userId,
    isDemo,
    transactions,
    setTransactions,
    stocks,
    positions,
    recurringList,
    setRecurringList,
    currentPrices,
    setCurrentPrices,
    quotePrice,
    setQuotePrice,
    transDraft,
    setTransDraft,
    setShowTransForm,
    setShowAiAssetForm,
    editingTransId,
    setEditingTransId,
    stockDraft,
    setStockDraft,
    setShowStockForm,
    editingStockId,
    setEditingStockId,
    tradeModal,
    setTradeModal,
    recurDraft,
    setRecurDraft,
    setShowRecurForm,
    editingRecurId,
    setEditingRecurId,
    setDetectedDividend,
    setGenerating,
    setStatusMessage,
    activeGeneration,
    availableAccounts,
    loadData,
    refreshCurrentPrices,
    rawGraphRef,
    graphRef,
  } = data;

  // --- Transaction Handlers ---
  const handleOpenAddTransaction = () => {
    setEditingTransId(null);
    setTransDraft(initialTransaction());
    setShowAiAssetForm(false);
    setShowTransForm(true);
  };

  // Opened a standalone estimate without modifying or recording the transaction draft.
  const handleOpenAiAsset = () => {
    setShowTransForm(false);
    setShowAiAssetForm(true);
  };

  const handleEditTransaction = (t: Transaction) => {
    setEditingTransId(t.id ?? null);
    setTransDraft({
      ...t,
      accountName:
        t.accountName && t.accountName.trim().toLowerCase() === 'checking account'
          ? 'Checking'
          : t.accountName,
      transactionDate: t.transactionDate || t.date || localBudgetDate(),
    });
    setShowAiAssetForm(false);
    setShowTransForm(true);
  };

  // Validated the transaction draft before saving and synchronizing its scenario changes.
  const handleSaveTransaction = async (e?: FormEvent): Promise<void> => {
    if (e) e.preventDefault();
    // Rejected invalid money and dates before writing either the ledger or graph.
    const validation = transactionError(transDraft);
    if (validation) {
      setStatusMessage({ type: 'error', text: validation });
      return;
    }

    let syncResult: ReturnType<typeof syncScenarioTransactionToGraph> | null = null;
    let syncStatusMsg = '';
    const baseInitial = rawGraph || graph;
    // Kept illustrative demo history separate from the scenario's current opening balances.
    const illustrativeSample =
      isDemo &&
      editingTransId != null &&
      transactions.find((t) => t.id === editingTransId)?.balanceApplied === false;
    if (onUpdateGraph && baseInitial && !illustrativeSample) {
      const prevTxn = editingTransId ? transactions.find((t) => t.id === editingTransId) : null;
      let baseGraph = baseInitial;
      if (prevTxn) {
        const reverseTxn = {
          kind:
            prevTxn.kind === 'income'
              ? ('expense' as TransactionKind)
              : ('income' as TransactionKind),
          accountName: prevTxn.accountName || 'Checking',
          description: prevTxn.description,
          amount: prevTxn.amount,
          categoryName: prevTxn.categoryName,
          isReversal: true,
        };
        const reverseResult = syncScenarioTransactionToGraph(baseGraph, reverseTxn);
        if (reverseResult) {
          baseGraph = reverseResult.updatedGraph;
        }
      }

      syncResult = syncScenarioTransactionToGraph(baseGraph, transDraft);
      if (syncResult) {
        if (syncResult.isNew) {
          syncStatusMsg = ` Created ${syncResult.matchedNode.name} node with balance ${dollars(syncResult.newBalance)} (Net Worth updated).`;
        } else if (syncResult.matchedNode.nodeType === 'DEBT') {
          syncStatusMsg = ` Paid down ${syncResult.matchedNode.name} to ${dollars(syncResult.newBalance)}.`;
        } else if (transDraft.kind === 'income') {
          syncStatusMsg = ` Added ${dollars(transDraft.amount)} to ${syncResult.matchedNode.name} balance (Net Worth +${dollars(transDraft.amount)}).`;
        } else {
          syncStatusMsg = ` Deducted ${dollars(transDraft.amount)} from ${syncResult.matchedNode.name} balance (Net Worth -${dollars(transDraft.amount)}).`;
        }
        if (syncResult.insufficientFunds) {
          syncStatusMsg += ` (Account overdraft: ${dollars(syncResult.newBalance)}).`;
        }
      }
    }

    // Rejected overpayments whose clamped principal could not be reversed accurately later.
    if (
      syncResult?.matchedNode.nodeType === 'DEBT' &&
      transDraft.kind === 'expense' &&
      transDraft.amount > syncResult.matchedNode.amountOrBalance
    ) {
      throw new Error(
        'Payment exceeds the recorded loan balance. Record interest or fees separately as expenses.',
      );
    }
    // Checked graph capacity and amount bounds before committing the matching ledger write.
    if (syncResult) parseGraph(syncResult.updatedGraph);
    if (isDemo) {
      const budgetStorageKey = `finapp-budget-v1:demo:${userId || 1}`;
      let updated: Transaction[];
      if (editingTransId) {
        updated = transactions.map((t) =>
          t.id === editingTransId
            ? {
                ...transDraft,
                id: editingTransId,
                transactionDate: transDraft.transactionDate || transDraft.date,
              }
            : t,
        );
      } else {
        const newId = Math.max(0, ...transactions.map((t) => t.id || 0)) + 1;
        updated = [
          {
            ...transDraft,
            id: newId,
            transactionDate: transDraft.transactionDate || transDraft.date,
          },
          ...transactions,
        ];
      }
      try {
        const saved =
          (await decryptFromDemoStorage<Record<string, unknown>>(
            budgetStorageKey,
            localStorage.getItem(budgetStorageKey),
          )) || {};
        saved.transactions = updated;
        localStorage.setItem(
          budgetStorageKey,
          await encryptForDemoStorage(budgetStorageKey, saved),
        );
      } catch (err) {
        setStatusMessage({ type: 'error', text: (err as Error).message });
        return;
      }
      setTransactions(updated);
      if (syncResult && onUpdateGraph) {
        onUpdateGraph(
          reconcileBudgetGraph(
            baseInitial,
            syncResult.updatedGraph,
            rawGraphRef.current ?? graphRef.current,
            true,
          ),
        );
      }
      setStatusMessage({
        type: 'success',
        text:
          (editingTransId ? 'Transaction updated successfully.' : 'Transaction recorded.') +
          syncStatusMsg,
      });
      setShowTransForm(false);
      setShowAiAssetForm(false);
      setEditingTransId(null);
      setTransDraft(initialTransaction());
      return;
    }

    try {
      const endpoint = editingTransId
        ? `${API_BASE}/transactions/${editingTransId}`
        : `${API_BASE}/transactions`;
      const payload = {
        ...transDraft,
        transactionDate: transDraft.transactionDate || transDraft.date,
        userId,
      };

      const res = await budgetRequest(endpoint, {
        method: editingTransId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.message || 'Failed to save transaction');
      }

      if (syncResult && onUpdateGraph) {
        onUpdateGraph(
          reconcileBudgetGraph(
            baseInitial,
            syncResult.updatedGraph,
            rawGraphRef.current ?? graphRef.current,
            true,
          ),
        );
      }

      setStatusMessage({
        type: 'success',
        text:
          (editingTransId ? 'Transaction updated successfully.' : 'Transaction recorded.') +
          syncStatusMsg,
      });
      setShowTransForm(false);
      setShowAiAssetForm(false);
      setEditingTransId(null);
      setTransDraft(initialTransaction());
      loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error saving transaction';
      setStatusMessage({ type: 'error', text: msg });
    }
  };

  const handleDeleteTransaction = async (id: number): Promise<void> => {
    if (!window.confirm('Delete this transaction?')) return;
    const transToDelete = transactions.find((t) => t.id === id);
    let reverseSync: ReturnType<typeof syncScenarioTransactionToGraph> | null = null;
    const baseGraph = rawGraph || graph;
    if (
      transToDelete &&
      onUpdateGraph &&
      baseGraph &&
      !(isDemo && transToDelete.balanceApplied === false)
    ) {
      const reverseTxn = {
        kind:
          transToDelete.kind === 'income'
            ? ('expense' as TransactionKind)
            : ('income' as TransactionKind),
        accountName: transToDelete.accountName || 'Checking',
        description: transToDelete.description,
        amount: transToDelete.amount,
        categoryName: transToDelete.categoryName,
        isReversal: true,
      };
      reverseSync = syncScenarioTransactionToGraph(baseGraph, reverseTxn);
    }

    if (isDemo) {
      const budgetStorageKey = `finapp-budget-v1:demo:${userId || 1}`;
      const updated = transactions.filter((t) => t.id !== id);
      try {
        const saved =
          (await decryptFromDemoStorage<Record<string, unknown>>(
            budgetStorageKey,
            localStorage.getItem(budgetStorageKey),
          )) || {};
        saved.transactions = updated;
        localStorage.setItem(
          budgetStorageKey,
          await encryptForDemoStorage(budgetStorageKey, saved),
        );
      } catch (err) {
        setStatusMessage({ type: 'error', text: (err as Error).message });
        return;
      }
      setTransactions(updated);
      if (reverseSync && onUpdateGraph) {
        onUpdateGraph(
          reconcileBudgetGraph(
            baseGraph,
            reverseSync.updatedGraph,
            rawGraphRef.current ?? graphRef.current,
            true,
          ),
        );
      }
      setStatusMessage({ type: 'success', text: 'Transaction deleted.' });
      if (editingTransId === id) {
        setShowTransForm(false);
        setShowAiAssetForm(false);
        setEditingTransId(null);
      }
      return;
    }

    try {
      const res = await budgetRequest(`${API_BASE}/transactions/${id}`, {
        method: 'DELETE',
        headers: sessionHeaders(),
        credentials: 'include',
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.message || 'Failed to delete transaction');
      }
      if (reverseSync && onUpdateGraph) {
        onUpdateGraph(
          reconcileBudgetGraph(
            baseGraph,
            reverseSync.updatedGraph,
            rawGraphRef.current ?? graphRef.current,
            true,
          ),
        );
      }
      setStatusMessage({ type: 'success', text: 'Transaction deleted.' });
      if (editingTransId === id) {
        setShowTransForm(false);
        setShowAiAssetForm(false);
        setEditingTransId(null);
      }
      loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error deleting transaction';
      setStatusMessage({ type: 'error', text: msg });
    }
  };

  // --- Stock Handlers ---
  const handleOpenAddStock = () => {
    setEditingStockId(null);
    setStockDraft(initialStock);
    setQuotePrice(null);
    setDetectedDividend(null);
    setShowStockForm(true);
    if (stocks.length > 0) {
      void refreshCurrentPrices(stocks, undefined, true);
    }
  };

  const handleEditStock = (s: Stock) => {
    const pos = positions.find((p) => p.stockId === s.id);
    const sym = s.ticker?.toUpperCase() || '';
    const livePrice = currentPrices[sym] ?? pos?.lastPrice ?? s.lastPrice;
    const purchasePrice =
      pos?.avgCostPerShare != null && Number(pos.avgCostPerShare) > 0
        ? Number(pos.avgCostPerShare)
        : Number(s.purchasePrice ?? s.lastPrice ?? 0);

    setEditingStockId(s.id ?? null);
    setStockDraft({
      ...s,
      purchasePrice,
      sharesOwned: pos ? pos.sharesOwned : (s.sharesOwned ?? 0),
    });
    setQuotePrice(livePrice);
    setDetectedDividend(
      s.paysDividend
        ? {
            pays: true,
            perShare: Number(s.dividendPerShare || 0),
            frequency: s.dividendFrequency || 'quarterly',
            yieldPct: null,
            rate: null,
          }
        : null,
    );
    setShowStockForm(true);
  };

  // Routed stock edits through the shared portfolio so both investing views stayed consistent.
  const handleSaveStock = async (e?: FormEvent): Promise<void> => {
    if (e) e.preventDefault();
    const ticker = stockDraft.ticker.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9.^=-]{0,19}$/.test(ticker)) {
      setStatusMessage({ type: 'error', text: 'Ticker symbol is required.' });
      return;
    }

    if (
      !Number.isFinite(stockDraft.sharesOwned) ||
      Number(stockDraft.sharesOwned) < 0 ||
      Number(stockDraft.sharesOwned) > 1e9 ||
      !validBudgetAmount(Number(stockDraft.purchasePrice ?? stockDraft.lastPrice), true)
    ) {
      setStatusMessage({
        type: 'error',
        text: 'Enter valid shares and a nonnegative purchase price.',
      });
      return;
    }
    if (isDemo) {
      const storageKey = `finapp-holdings-v1:demo:${userId || 1}`;
      let currentPrice: number | null = quotePrice;
      let companyName = stockDraft.companyName?.trim() || null;
      let paysDividend = Boolean(stockDraft.paysDividend);
      let dividendFrequency = stockDraft.dividendFrequency || 'quarterly';
      let dividendPerShare =
        stockDraft.dividendPerShare != null ? Number(stockDraft.dividendPerShare) : null;

      if (currentPrice == null) {
        try {
          const res = await budgetRequest(
            `${API_BASE}/market/stocks/${encodeURIComponent(ticker)}`,
          );
          if (res.ok) {
            const data = await res.json();
            if (data && typeof data.latest_price === 'number') {
              currentPrice = data.latest_price;
              if (!companyName && data.name) companyName = data.name;
              if (data.pays_dividend && !paysDividend) {
                paysDividend = true;
                dividendFrequency = data.dividend_frequency || 'quarterly';
                dividendPerShare = data.dividend_per_share ?? 0;
              }
            }
          }
        } catch {}
      }

      const finalPrice = currentPrice ?? Number(stockDraft.purchasePrice ?? stockDraft.lastPrice);
      const shares = Number(stockDraft.sharesOwned ?? 0);
      const purchasePrice = Number(stockDraft.purchasePrice ?? stockDraft.lastPrice ?? finalPrice);

      await addStockUnified({
        storageKey,
        userId: userId || 1,
        demo: true,
        symbol: ticker,
        companyName,
        price: finalPrice,
        purchasePrice,
        shares,
        paysDividend,
        dividendFrequency: paysDividend ? dividendFrequency : null,
        dividendPerShare: paysDividend ? dividendPerShare : null,
        stockId: editingStockId ?? undefined,
      });

      setStatusMessage({
        type: 'success',
        text: editingStockId
          ? `Stock ${ticker} updated. Current price: ${dollars(finalPrice)}.`
          : `Stock ${ticker} added. Current price: ${dollars(finalPrice)}.`,
      });
      setShowStockForm(false);
      setEditingStockId(null);
      setStockDraft(initialStock);
      setDetectedDividend(null);
      setQuotePrice(null);
      void loadData();
      return;
    }

    try {
      let currentPrice: number | null = quotePrice;
      let companyName = stockDraft.companyName?.trim() || null;
      let paysDividend = Boolean(stockDraft.paysDividend);
      let dividendFrequency = stockDraft.dividendFrequency || 'quarterly';
      let dividendPerShare =
        stockDraft.dividendPerShare != null ? Number(stockDraft.dividendPerShare) : null;

      if (currentPrice == null) {
        try {
          const res = await budgetRequest(
            `${API_BASE}/market/stocks/${encodeURIComponent(ticker)}`,
            {
              headers: sessionHeaders(),
              credentials: 'include',
            },
          );
          if (res.ok) {
            const data = await res.json();
            if (data && typeof data.latest_price === 'number') {
              currentPrice = data.latest_price;
              if (!companyName && data.name) {
                companyName = data.name;
              }
              if (data.pays_dividend && !paysDividend) {
                paysDividend = true;
                dividendFrequency = data.dividend_frequency || 'quarterly';
                dividendPerShare = data.dividend_per_share ?? 0;
              }
            }
          }
        } catch {}
      }

      const purchasePrice = Number(stockDraft.purchasePrice ?? stockDraft.lastPrice) || 0;
      const finalLastPrice =
        currentPrice != null && currentPrice > 0 ? currentPrice : purchasePrice;
      const shares = Number(stockDraft.sharesOwned) || 0;

      const endpoint = editingStockId
        ? `${API_BASE}/stocks/${editingStockId}`
        : `${API_BASE}/stocks`;
      const payload = {
        userId,
        ticker,
        companyName,
        exchange: stockDraft.exchange?.trim() || null,
        ...(!editingStockId ? { purchasePrice, sharesOwned: shares } : {}),
        lastPrice: finalLastPrice,
        paysDividend,
        dividendFrequency: paysDividend ? dividendFrequency : null,
        dividendPerShare: paysDividend ? dividendPerShare : null,
      };

      const res = await budgetRequest(endpoint, {
        method: editingStockId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.message || 'Failed to save stock');
      }

      if (finalLastPrice > 0) {
        setCurrentPrices((prev) => ({
          ...prev,
          [ticker]: finalLastPrice,
        }));
      }

      if (editingStockId) {
        const originalPos = positions.find((p) => p.stockId === editingStockId);
        const originalShares = originalPos ? Number(originalPos.sharesOwned) : 0;
        const delta = shares - originalShares;
        if (delta !== 0) {
          try {
            await budgetRequest(`${API_BASE}/stock-transactions`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...sessionHeaders(),
              },
              credentials: 'include',
              body: JSON.stringify({
                userId,
                stockId: editingStockId,
                type: delta > 0 ? 'buy' : 'sell',
                quantity: Math.abs(delta),
                pricePerShare: purchasePrice > 0 ? purchasePrice : finalLastPrice,
                accountName: availableAccounts[0] || 'Brokerage',
                transactionDate: localBudgetDate(),
                notes: 'Position adjusted via edit',
              }),
            });
          } catch (e) {
            console.error('Failed to adjust stock transaction position:', e);
          }
        }
      }

      setStatusMessage({
        type: 'success',
        text: editingStockId
          ? `Stock ${ticker} updated. Current price: ${dollars(finalLastPrice)}.`
          : `Stock ${ticker} added. Current price: ${dollars(finalLastPrice)}.`,
      });
      setShowStockForm(false);
      setEditingStockId(null);
      setStockDraft(initialStock);
      setDetectedDividend(null);
      setQuotePrice(null);
      notifyPortfolioUpdated();
      loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error saving stock';
      setStatusMessage({ type: 'error', text: msg });
    }
  };

  const handleDeleteStock = async (id: number): Promise<void> => {
    if (!window.confirm('Delete this stock and associated history?')) return;
    if (isDemo) {
      const storageKey = `finapp-holdings-v1:demo:${userId || 1}`;
      const stock = stocks.find((s) => s.id === id);
      if (stock) {
        await removeStockUnified({
          storageKey,
          userId: userId || 1,
          demo: true,
          symbol: stock.ticker,
          stockId: id,
        });
      }
      setStatusMessage({ type: 'success', text: 'Stock deleted.' });
      if (editingStockId === id) {
        setShowStockForm(false);
        setEditingStockId(null);
      }
      void loadData();
      return;
    }

    try {
      const res = await budgetRequest(`${API_BASE}/stocks/${id}`, {
        method: 'DELETE',
        headers: sessionHeaders(),
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Failed to delete stock');
      setStatusMessage({ type: 'success', text: 'Stock deleted.' });
      if (editingStockId === id) {
        setShowStockForm(false);
        setEditingStockId(null);
      }
      notifyPortfolioUpdated();
      loadData();
    } catch (err) {
      console.error('Delete failed:', err);
      setStatusMessage({ type: 'error', text: 'Failed to delete stock.' });
    }
  };

  // Trade Modal
  const handleOpenTrade = (s: Stock | StockPosition, type: 'buy' | 'sell') => {
    const sId = 'stockId' in s ? s.stockId : s.id!;
    const sym = s.ticker?.toUpperCase() || '';
    const livePrice = currentPrices[sym] ?? s.lastPrice ?? 0;
    setTradeModal({
      open: true,
      stockId: sId,
      ticker: s.ticker,
      type,
      quantity: 1,
      price: livePrice,
      accountName: availableAccounts[0] || 'Brokerage',
      notes: '',
    });
  };

  // Kept demo trades in browser storage and submitted signed-in trades to the transaction API.
  const handleExecuteTrade = async (e: FormEvent) => {
    e.preventDefault();
    if (
      !tradeModal.stockId ||
      !Number.isFinite(tradeModal.quantity) ||
      tradeModal.quantity <= 0 ||
      tradeModal.quantity > 1e9 ||
      !validBudgetAmount(tradeModal.price) ||
      !validBudgetAmount(tradeModal.price * tradeModal.quantity)
    ) {
      setStatusMessage({
        type: 'error',
        text: 'Enter a valid positive quantity and price; trade value cannot exceed $1 billion.',
      });
      return;
    }

    // Funded actual trades from plan cash while keeping investment transfers out of living expenses.
    const tradeBase = rawGraphRef.current ?? graphRef.current;
    const transfer = syncScenarioTransactionToGraph(tradeBase, {
      kind: tradeModal.type === 'buy' ? 'expense' : 'income',
      description: `${tradeModal.type} ${tradeModal.ticker} shares`,
      categoryName: 'Investment transfer',
      accountName: tradeModal.accountName,
      amount: tradeModal.quantity * tradeModal.price,
    });
    if (
      onUpdateGraph &&
      (!transfer ||
        !['CHECKING', 'SAVINGS'].includes(transfer.matchedNode.nodeType) ||
        transfer.isNew)
    ) {
      throw new Error('Choose an existing checking or savings account to fund this trade.');
    }
    if (transfer) parseGraph(transfer.updatedGraph);
    const applyTradeCash = () => {
      if (transfer && onUpdateGraph)
        onUpdateGraph(
          reconcileBudgetGraph(
            tradeBase,
            transfer.updatedGraph,
            rawGraphRef.current ?? graphRef.current,
            true,
          ),
        );
    };
    if (isDemo) {
      const storageKey = `finapp-holdings-v1:demo:${userId || 1}`;
      const stock = stocks.find((s) => s.id === tradeModal.stockId);
      const sym = stock?.ticker || tradeModal.ticker;
      const currentPos = positions.find((p) => p.stockId === tradeModal.stockId);
      const currentShares = currentPos?.sharesOwned ?? stock?.sharesOwned ?? 0;
      // Rejected overselling instead of silently clamping the resulting holding to zero.
      if (tradeModal.type === 'sell' && tradeModal.quantity > currentShares)
        throw new Error('You cannot sell more shares than you own.');
      const delta = tradeModal.type === 'buy' ? tradeModal.quantity : -tradeModal.quantity;
      const newShares = Math.max(0, currentShares + delta);
      await updateSharesUnified({
        storageKey,
        userId: userId || 1,
        demo: true,
        symbol: sym,
        currentShares,
        newShares,
        price: tradeModal.price,
        stockId: tradeModal.stockId,
      });
      applyTradeCash();
      setStatusMessage({
        type: 'success',
        text: `Executed ${tradeModal.type.toUpperCase()} for ${tradeModal.quantity} shares of ${sym}.`,
      });
      setTradeModal((prev) => ({ ...prev, open: false }));
      void loadData();
      return;
    }

    try {
      const payload = {
        userId,
        stockId: tradeModal.stockId,
        type: tradeModal.type,
        quantity: tradeModal.quantity,
        pricePerShare: tradeModal.price,
        accountName: tradeModal.accountName,
        transactionDate: localBudgetDate(),
        notes: tradeModal.notes,
      };

      const res = await budgetRequest(`${API_BASE}/stock-transactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.message || 'Trade execution failed');
      }

      applyTradeCash();
      setStatusMessage({
        type: 'success',
        text: `Executed ${tradeModal.type.toUpperCase()} for ${tradeModal.quantity} shares of ${tradeModal.ticker}.`,
      });
      setTradeModal((prev) => ({ ...prev, open: false }));
      notifyPortfolioUpdated();
      loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error executing trade';
      setStatusMessage({ type: 'error', text: msg });
    }
  };

  // --- Recurring Handlers ---
  const handleOpenAddRecurring = () => {
    setEditingRecurId(null);
    setRecurDraft(initialRecurring());
    setShowRecurForm(true);
  };

  const handleSaveRecurring = async (e?: FormEvent): Promise<void> => {
    if (e) e.preventDefault();
    const validation = recurringError(recurDraft);
    if (validation) {
      setStatusMessage({ type: 'error', text: validation });
      return;
    }

    let activeRecurDraft = { ...recurDraft };
    // Prepared the linked graph update and retained the node identifier in the recurring rule.
    let graphSync: ReturnType<typeof syncRecurringToGraphNode> | null = null;
    const baseGraph = rawGraph || graph;
    if (onUpdateGraph && baseGraph) {
      graphSync = syncRecurringToGraphNode(baseGraph, activeRecurDraft);
      if (
        graphSync.affectedNode &&
        !activeRecurDraft.notes?.includes(`[node-id:${graphSync.affectedNode.id}]`)
      ) {
        activeRecurDraft.notes =
          `${activeRecurDraft.notes || ''} [node-id:${graphSync.affectedNode.id}]`.trim();
      }
    }

    if (graphSync) parseGraph(graphSync.updatedGraph);
    if (isDemo) {
      const budgetStorageKey = `finapp-budget-v1:demo:${userId || 1}`;
      let updated: RecurringTransaction[];
      if (editingRecurId) {
        updated = recurringList.map((r) =>
          r.id === editingRecurId ? { ...activeRecurDraft, id: editingRecurId } : r,
        );
      } else {
        const newId = Math.max(0, ...recurringList.map((r) => r.id || 0)) + 1;
        updated = [{ ...activeRecurDraft, id: newId }, ...recurringList];
      }
      try {
        const saved =
          (await decryptFromDemoStorage<Record<string, unknown>>(
            budgetStorageKey,
            localStorage.getItem(budgetStorageKey),
          )) || {};
        saved.recurring = updated;
        localStorage.setItem(
          budgetStorageKey,
          await encryptForDemoStorage(budgetStorageKey, saved),
        );
      } catch (err) {
        setStatusMessage({ type: 'error', text: (err as Error).message });
        return;
      }
      setRecurringList(updated);
      if (graphSync && onUpdateGraph) {
        onUpdateGraph(
          reconcileBudgetGraph(
            baseGraph,
            graphSync.updatedGraph,
            rawGraphRef.current ?? graphRef.current,
          ),
        );
      }
      setStatusMessage({
        type: 'success',
        text: editingRecurId ? 'Recurring rule updated.' : 'Recurring rule created.',
      });
      setShowRecurForm(false);
      setEditingRecurId(null);
      setRecurDraft(initialRecurring());
      return;
    }

    try {
      const endpoint = editingRecurId
        ? `${API_BASE}/recurring-transactions/${editingRecurId}`
        : `${API_BASE}/recurring-transactions`;

      const res = await budgetRequest(endpoint, {
        method: editingRecurId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
        credentials: 'include',
        body: JSON.stringify({ ...activeRecurDraft, userId }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.message || 'Failed to save recurring template');
      }

      if (graphSync && onUpdateGraph) {
        onUpdateGraph(
          reconcileBudgetGraph(
            baseGraph,
            graphSync.updatedGraph,
            rawGraphRef.current ?? graphRef.current,
          ),
        );
      }

      setStatusMessage({
        type: 'success',
        text: editingRecurId ? 'Recurring rule updated.' : 'Recurring rule created.',
      });
      setShowRecurForm(false);
      setEditingRecurId(null);
      setRecurDraft(initialRecurring());
      loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error saving recurring transaction';
      setStatusMessage({ type: 'error', text: msg });
    }
  };

  const handleDeleteRecurring = async (id: number): Promise<void> => {
    if (!window.confirm('Delete this recurring rule?')) return;
    const itemToDelete = recurringList.find((r) => r.id === id);
    let graphSync: ReturnType<typeof syncRecurringDeletionToGraph> | null = null;
    const baseGraph = rawGraph || graph;
    if (itemToDelete && onUpdateGraph && baseGraph) {
      graphSync = syncRecurringDeletionToGraph(baseGraph, itemToDelete);
    }

    if (isDemo) {
      const budgetStorageKey = `finapp-budget-v1:demo:${userId || 1}`;
      const updated = recurringList.filter((r) => r.id !== id);
      try {
        const saved =
          (await decryptFromDemoStorage<Record<string, unknown>>(
            budgetStorageKey,
            localStorage.getItem(budgetStorageKey),
          )) || {};
        saved.recurring = updated;
        localStorage.setItem(
          budgetStorageKey,
          await encryptForDemoStorage(budgetStorageKey, saved),
        );
      } catch (err) {
        setStatusMessage({ type: 'error', text: (err as Error).message });
        return;
      }
      setRecurringList(updated);
      if (graphSync && onUpdateGraph) {
        onUpdateGraph(
          reconcileBudgetGraph(
            baseGraph,
            graphSync.updatedGraph,
            rawGraphRef.current ?? graphRef.current,
          ),
        );
      }
      setStatusMessage({ type: 'success', text: 'Recurring rule deleted.' });
      return;
    }

    try {
      const res = await budgetRequest(`${API_BASE}/recurring-transactions/${id}`, {
        method: 'DELETE',
        headers: sessionHeaders(),
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Delete failed');
      if (graphSync && onUpdateGraph) {
        onUpdateGraph(
          reconcileBudgetGraph(
            baseGraph,
            graphSync.updatedGraph,
            rawGraphRef.current ?? graphRef.current,
          ),
        );
      }
      setStatusMessage({ type: 'success', text: 'Recurring rule deleted.' });
      loadData();
    } catch (err) {
      console.error('Delete recurring failed:', err);
      setStatusMessage({
        type: 'error',
        text: 'Failed to delete recurring rule.',
      });
    }
  };

  const handleGenerateDueOccurrences = async (): Promise<void> => {
    // Blocked overlapping generation requests while one batch was still being processed.
    if (!userId || activeGeneration.current) return;
    const controller = new AbortController();
    activeGeneration.current = controller;
    setGenerating(true);
    try {
      if (!(await loadData()) || controller.signal.aborted)
        throw new Error('Could not synchronize recurring rules before generating.');
      if (isDemo) {
        // Persisted demo occurrences and schedule advances together, with no signed-in API writes.
        const key = `finapp-budget-v1:demo:${userId || 1}`;
        const saved = await decryptFromDemoStorage<{
          transactions?: Transaction[];
          recurring?: RecurringTransaction[];
        }>(key, localStorage.getItem(key));
        if (controller.signal.aborted) return;
        const batch = generateDemoOccurrences(
          saved?.recurring ?? recurringList,
          saved?.transactions ?? transactions,
        );
        const current = rawGraphRef.current ?? graphRef.current;
        const next = parseGraph(
          batch.added.reduce(
            (g, t) => syncScenarioTransactionToGraph(g, t)?.updatedGraph ?? g,
            current,
          ),
        );
        const encrypted = await encryptForDemoStorage(key, {
          ...saved,
          transactions: batch.transactions,
          recurring: batch.recurring,
        });
        if (controller.signal.aborted) return;
        localStorage.setItem(key, encrypted);
        setTransactions(batch.transactions);
        setRecurringList(batch.recurring);
        if (batch.added.length) onUpdateGraph?.(next);
        setStatusMessage({
          type: 'success',
          text: `Generated ${batch.added.length} due occurrence(s). Repeating this action will not duplicate them.`,
        });
        return;
      }
      const res = await budgetRequest(`${API_BASE}/recurring-transactions/generate`, {
        signal: controller.signal,
        method: 'POST',
        headers: sessionHeaders(),
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Generation failed');
      const json = await res.json();
      const occurrences: Transaction[] = Array.isArray(json.data) ? json.data : [];
      const count = occurrences.length;
      const currentGraph = rawGraphRef.current ?? graphRef.current;
      // Applied generated occurrences to the latest graph before reloading the budget records.
      const nextGraph = occurrences.reduce(
        (next, transaction) =>
          syncScenarioTransactionToGraph(next, transaction)?.updatedGraph ?? next,
        currentGraph,
      );
      if (nextGraph !== currentGraph) onUpdateGraph?.(nextGraph);
      const updated = await loadData();
      if (controller.signal.aborted) return;
      setStatusMessage({
        type: 'success',
        text: `Generated ${count} due transaction occurrence(s).${updated ? '' : ' Refresh to reload the latest data.'}`,
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error(err);
      setStatusMessage({
        type: 'error',
        text: 'Failed to generate recurring transactions.',
      });
    } finally {
      // Released the busy state only for the request that still owned the generation slot.
      if (activeGeneration.current === controller) {
        activeGeneration.current = null;
        setGenerating(false);
      }
    }
  };

  const handleImportScenarioSalary = async (): Promise<void> => {
    const newTemplates = createSalaryRecurringTemplates(graph, recurringList);
    if (newTemplates.length === 0) {
      setStatusMessage({
        type: 'info',
        text: 'All scenario income sources are already in your recurring templates.',
      });
      return;
    }

    if (isDemo) {
      const budgetStorageKey = `finapp-budget-v1:demo:${userId || 1}`;
      let nextId = Math.max(0, ...recurringList.map((r) => r.id || 0)) + 1;
      const created = newTemplates.map((t) => ({ ...t, id: nextId++ }) as RecurringTransaction);
      const updated = [...created, ...recurringList];
      try {
        const saved =
          (await decryptFromDemoStorage<Record<string, unknown>>(
            budgetStorageKey,
            localStorage.getItem(budgetStorageKey),
          )) || {};
        saved.recurring = updated;
        localStorage.setItem(
          budgetStorageKey,
          await encryptForDemoStorage(budgetStorageKey, saved),
        );
      } catch (err) {
        setStatusMessage({ type: 'error', text: (err as Error).message });
        return;
      }
      setRecurringList(updated);
      setStatusMessage({
        type: 'success',
        text: `Imported ${created.length} salary template(s) into recurring transactions.`,
      });
      return;
    }

    let count = 0;
    try {
      for (const t of newTemplates) {
        const res = await budgetRequest(`${API_BASE}/recurring-transactions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
          credentials: 'include',
          body: JSON.stringify({ ...t, userId }),
        });
        if (res.ok) count++;
      }
      setStatusMessage({
        type: 'success',
        text: `Imported ${count} salary template(s) into recurring transactions.`,
      });
      loadData();
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Failed to import scenario salary.',
      });
    }
  };

  const handleImportScenarioDebts = async (): Promise<void> => {
    const newTemplates = createDebtRecurringTemplates(graph, recurringList);
    if (newTemplates.length === 0) {
      setStatusMessage({
        type: 'info',
        text: 'All scenario debt obligations are already in your recurring templates or have $0 payments.',
      });
      return;
    }

    if (isDemo) {
      const budgetStorageKey = `finapp-budget-v1:demo:${userId || 1}`;
      let nextId = Math.max(0, ...recurringList.map((r) => r.id || 0)) + 1;
      const created = newTemplates.map((t) => ({ ...t, id: nextId++ }) as RecurringTransaction);
      const updated = [...created, ...recurringList];
      try {
        const saved =
          (await decryptFromDemoStorage<Record<string, unknown>>(
            budgetStorageKey,
            localStorage.getItem(budgetStorageKey),
          )) || {};
        saved.recurring = updated;
        localStorage.setItem(
          budgetStorageKey,
          await encryptForDemoStorage(budgetStorageKey, saved),
        );
      } catch (err) {
        setStatusMessage({ type: 'error', text: (err as Error).message });
        return;
      }
      setRecurringList(updated);
      setStatusMessage({
        type: 'success',
        text: `Imported ${created.length} debt payment template(s) into recurring transactions.`,
      });
      return;
    }

    let count = 0;
    try {
      for (const t of newTemplates) {
        const res = await budgetRequest(`${API_BASE}/recurring-transactions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
          credentials: 'include',
          body: JSON.stringify({ ...t, userId }),
        });
        if (res.ok) count++;
      }
      setStatusMessage({
        type: 'success',
        text: `Imported ${count} debt obligation template(s) into recurring transactions.`,
      });
      loadData();
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Failed to import scenario debt payments.',
      });
    }
  };

  const mutation = useRef(false);
  const [saving, setSaving] = useState(false);
  // Serialized user mutations in event handlers without accessing lock state during render.
  async function exclusive(action: () => Promise<void>) {
    // Blocked writes until the saved demo could be read or the recovery reset was confirmed.
    if (data.demoRecovery) return;
    if (!data.initialLoaded) {
      setStatusMessage({
        type: 'info',
        text: 'Budget records are still loading. Please try again.',
      });
      return;
    }
    if (mutation.current) return;
    mutation.current = true;
    setSaving(true);
    try {
      await action();
    } catch (error) {
      setStatusMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not complete the change.',
      });
    } finally {
      mutation.current = false;
      setSaving(false);
    }
  }
  return {
    saving,
    handleOpenAddTransaction,
    handleOpenAiAsset,
    handleEditTransaction,
    handleSaveTransaction: (event?: FormEvent) => {
      event?.preventDefault();
      return exclusive(() => handleSaveTransaction(event));
    },
    handleDeleteTransaction: (id: number) => exclusive(() => handleDeleteTransaction(id)),
    handleOpenAddStock,
    handleEditStock,
    handleSaveStock: (event?: FormEvent) => {
      event?.preventDefault();
      return exclusive(() => handleSaveStock(event));
    },
    handleDeleteStock: (id: number) => exclusive(() => handleDeleteStock(id)),
    handleOpenTrade,
    handleExecuteTrade: (event: FormEvent) => {
      event.preventDefault();
      return exclusive(() => handleExecuteTrade(event));
    },
    handleOpenAddRecurring,
    handleSaveRecurring: (event?: FormEvent) => {
      event?.preventDefault();
      return exclusive(() => handleSaveRecurring(event));
    },
    handleDeleteRecurring: (id: number) => exclusive(() => handleDeleteRecurring(id)),
    handleGenerateDueOccurrences: () => exclusive(handleGenerateDueOccurrences),
    handleImportScenarioSalary: () => exclusive(handleImportScenarioSalary),
    handleImportScenarioDebts: () => exclusive(handleImportScenarioDebts),
  };
}
