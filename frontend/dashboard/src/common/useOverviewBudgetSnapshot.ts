import { useEffect, useState } from 'react';
import { API_BASE, type GraphData } from './finance';
import { sessionHeaders } from './session';
import { decryptFromDemoStorage } from '../budgeting/budget-crypto';
import { resolveDemoTransactions } from '../budgeting/demo-budget';
import { syncGraphNodesToRecurring } from '../budgeting/budgeting-bridge';
import type { RecurringTransaction, Transaction } from '../budgeting/types';

export interface OverviewBudgetSnapshot {
  transactions: Transaction[];
  recurring: RecurringTransaction[];
  loaded: boolean;
  error: boolean;
  transactionsError: boolean;
  recurringError: boolean;
}

interface ScopedOverviewBudgetSnapshot extends OverviewBudgetSnapshot {
  scope: string;
}

const EMPTY_SNAPSHOT: OverviewBudgetSnapshot = {
  transactions: [],
  recurring: [],
  loaded: false,
  error: false,
  transactionsError: false,
  recurringError: false,
};

// Loaded recorded transactions and recurring schedules on demand for the Budgeting Focus overview display.
export function useOverviewBudgetSnapshot(
  userId: number,
  demo: boolean,
  graph: GraphData,
  enabled: boolean,
): OverviewBudgetSnapshot {
  const scope = `${demo ? 'demo' : 'user'}:${demo ? userId || 1 : userId}`;
  const demoGraph = demo ? graph : null;
  const [snapshot, setSnapshot] = useState<ScopedOverviewBudgetSnapshot>({
    ...EMPTY_SNAPSHOT,
    scope,
  });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const controller = new AbortController();

    async function load() {
      if (demo) {
        const key = `finapp-budget-v1:${scope}`;
        try {
          const raw = localStorage.getItem(key);
          const parsed = await decryptFromDemoStorage<{
            transactions?: Transaction[];
            recurring?: RecurringTransaction[];
          }>(key, raw);
          if (cancelled) return;
          const transactions = resolveDemoTransactions(
            raw ? (Array.isArray(parsed?.transactions) ? parsed.transactions : []) : null,
            demoGraph!,
            !localStorage.getItem(`${key}:sample-ledger-v2`),
          );
          const recurring = syncGraphNodesToRecurring(
            demoGraph!,
            Array.isArray(parsed?.recurring) ? parsed.recurring : [],
          ).updatedRecurring;
          const corrupt = Boolean(raw && !parsed);
          setSnapshot({
            scope,
            transactions,
            recurring,
            loaded: true,
            error: corrupt,
            transactionsError: corrupt,
            recurringError: corrupt,
          });
        } catch {
          if (!cancelled) {
            setSnapshot({
              scope,
              transactions: [],
              recurring: [],
              loaded: true,
              error: true,
              transactionsError: true,
              recurringError: true,
            });
          }
        }
        return;
      }

      if (!userId) {
        setSnapshot({
          scope,
          transactions: [],
          recurring: [],
          loaded: true,
          error: false,
          transactionsError: false,
          recurringError: false,
        });
        return;
      }

      try {
        const request = (path: string) =>
          fetch(`${API_BASE}/${path}`, {
            headers: sessionHeaders(),
            credentials: 'include',
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
          }).then(async (res) => {
            if (!res.ok) throw new Error('Unavailable');
            return res.json();
          });

        const [txRes, recRes] = await Promise.allSettled([
          request('transactions'),
          request('recurring-transactions'),
        ]);
        if (cancelled) return;
        const transactionsError =
          txRes.status === 'rejected' ||
          (txRes.status === 'fulfilled' && !Array.isArray(txRes.value?.data));
        const recurringError =
          recRes.status === 'rejected' ||
          (recRes.status === 'fulfilled' && !Array.isArray(recRes.value?.data));
        const transactions =
          !transactionsError && txRes.status === 'fulfilled' ? txRes.value.data : [];
        const recurring = !recurringError && recRes.status === 'fulfilled' ? recRes.value.data : [];
        setSnapshot({
          scope,
          transactions,
          recurring,
          loaded: true,
          error: transactionsError || recurringError,
          transactionsError,
          recurringError,
        });
      } catch {
        if (!cancelled) {
          setSnapshot({
            scope,
            transactions: [],
            recurring: [],
            loaded: true,
            error: true,
            transactionsError: true,
            recurringError: true,
          });
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [enabled, demo, userId, scope, demoGraph]);

  return snapshot.scope === scope ? snapshot : EMPTY_SNAPSHOT;
}
