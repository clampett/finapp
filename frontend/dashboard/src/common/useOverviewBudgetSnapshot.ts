import { useEffect, useState } from 'react';
import { API_BASE, type GraphData } from './finance';
import { sessionHeaders } from './session';
import { decryptFromDemoStorage } from '../budgeting/budget-crypto';
import { initialDemoTransactions } from '../budgeting/demo-budget';
import { syncGraphNodesToRecurring } from '../budgeting/budgeting-bridge';
import type { RecurringTransaction, Transaction } from '../budgeting/types';

export interface OverviewBudgetSnapshot {
  transactions: Transaction[];
  recurring: RecurringTransaction[];
  loaded: boolean;
  error: boolean;
}

const EMPTY_SNAPSHOT: OverviewBudgetSnapshot = {
  transactions: [],
  recurring: [],
  loaded: false,
  error: false,
};

// Loaded recorded transactions and recurring schedules on demand for the Budgeting Focus overview display.
export function useOverviewBudgetSnapshot(
  userId: number,
  demo: boolean,
  graph: GraphData,
  enabled: boolean,
): OverviewBudgetSnapshot {
  const [snapshot, setSnapshot] = useState<OverviewBudgetSnapshot>(EMPTY_SNAPSHOT);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const controller = new AbortController();

    async function load() {
      if (demo) {
        const demoId = userId || 1;
        const key = `finapp-budget-v1:demo:${demoId}`;
        try {
          const raw = localStorage.getItem(key);
          const parsed = await decryptFromDemoStorage<{
            transactions?: Transaction[];
            recurring?: RecurringTransaction[];
          }>(key, raw);
          if (cancelled) return;
          const transactions = raw
            ? Array.isArray(parsed?.transactions)
              ? parsed.transactions
              : []
            : initialDemoTransactions();
          const recurring = syncGraphNodesToRecurring(
            graph,
            Array.isArray(parsed?.recurring) ? parsed.recurring : [],
          ).updatedRecurring;
          setSnapshot({
            transactions,
            recurring,
            loaded: true,
            error: Boolean(raw && !parsed),
          });
        } catch {
          if (!cancelled) {
            setSnapshot({ transactions: [], recurring: [], loaded: true, error: true });
          }
        }
        return;
      }

      if (!userId) {
        setSnapshot({ transactions: [], recurring: [], loaded: true, error: false });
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
        const transactions =
          txRes.status === 'fulfilled' && Array.isArray(txRes.value?.data) ? txRes.value.data : [];
        const recurring =
          recRes.status === 'fulfilled' && Array.isArray(recRes.value?.data)
            ? recRes.value.data
            : [];
        const error =
          txRes.status === 'rejected' ||
          recRes.status === 'rejected' ||
          (txRes.status === 'fulfilled' && !Array.isArray(txRes.value?.data)) ||
          (recRes.status === 'fulfilled' && !Array.isArray(recRes.value?.data));
        setSnapshot({ transactions, recurring, loaded: true, error });
      } catch {
        if (!cancelled) {
          setSnapshot({ transactions: [], recurring: [], loaded: true, error: true });
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [enabled, demo, userId, graph]);

  return snapshot;
}
