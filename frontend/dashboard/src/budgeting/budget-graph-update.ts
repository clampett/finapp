import { parseGraph, type GraphData } from '../common/finance';

// Rebased changed fields onto the latest graph without replacing unrelated edits made during a save.
export function reconcileBudgetGraph(
  base: GraphData,
  next: GraphData,
  current: GraphData,
  balances = false,
): GraphData {
  if (base === current) return parseGraph(next);
  const nodes = [...current.nodes];
  for (const changed of next.nodes) {
    const previous = base.nodes.find((n) => n.id === changed.id);
    if (previous && JSON.stringify(previous) === JSON.stringify(changed)) continue;
    const index = nodes.findIndex((n) => n.id === changed.id);
    if (previous && index < 0)
      throw new Error(
        'The ledger was saved, but its scenario account was removed during the request. Refresh and reconcile the account before recording it again.',
      );
    if (!previous) {
      nodes.push(changed);
      continue;
    }
    const merged = { ...nodes[index] };
    for (const key of Object.keys(changed) as (keyof typeof changed)[]) {
      if (JSON.stringify(changed[key]) === JSON.stringify(previous[key])) continue;
      Object.assign(merged, {
        [key]:
          balances && key === 'amountOrBalance'
            ? merged.amountOrBalance + changed.amountOrBalance - previous.amountOrBalance
            : changed[key],
      });
    }
    nodes[index] = merged;
  }
  const edges = [...current.edges];
  for (const edge of next.edges) {
    if (JSON.stringify(base.edges.find((e) => e.id === edge.id)) === JSON.stringify(edge)) continue;
    const index = edges.findIndex((e) => e.id === edge.id);
    if (index < 0) edges.push(edge);
    else edges[index] = edge;
  }
  return parseGraph({ ...current, nodes, edges });
}
