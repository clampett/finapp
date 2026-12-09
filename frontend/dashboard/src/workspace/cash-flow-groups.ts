import type { GraphData } from '../common/finance';
import { flowGroupLayout } from './flow-layout';
export interface CashFlowGroup {
  id: string;
  name: string;
  ids: string[];
  kind: 'plan' | 'what-if';
}
// Traversed both directions once so disconnected families stayed independent, even with cycles.
export function cashFlowGroups(graph: GraphData): CashFlowGroup[] {
  const nodes = graph.nodes.filter((n) => !n.archived && !n.disabled);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const links = new Map(nodes.map((n) => [n.id, [] as string[]]));
  for (const e of graph.edges) {
    if (!byId.has(e.sourceNodeId) || !byId.has(e.targetNodeId)) continue;
    links.get(e.sourceNodeId)!.push(e.targetNodeId);
    links.get(e.targetNodeId)!.push(e.sourceNodeId);
  }
  const seen = new Set<string>(),
    result: CashFlowGroup[] = [];
  for (const node of nodes) {
    if (seen.has(node.id)) continue;
    const ids = [node.id];
    seen.add(node.id);
    for (let i = 0; i < ids.length; i++)
      for (const id of links.get(ids[i])!) {
        if (!seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      }
    const members = ids.map((id) => byId.get(id)!);
    const root =
      members.find((n) => n.layoutCenter) ?? members.find((n) => n.nodeType === 'CHECKING') ?? node;
    // Excluded merged alternatives conservatively until the user explicitly marked the whole group as part of the plan.
    result.push({
      id: root.id,
      name: root.groupLabel ?? root.name,
      ids,
      kind: members.some((n) => n.scenarioKind === 'what-if') ? 'what-if' : 'plan',
    });
  }
  return result;
}
// Retained disabled plan nodes for their on/off controls while excluding complete alternative groups from plan views.
export function planGraph(graph: GraphData): GraphData {
  const ids = new Set(
    cashFlowGroups({ ...graph, nodes: graph.nodes.map((node) => ({ ...node, disabled: false })) })
      .filter((group) => group.kind === 'plan')
      .flatMap((group) => group.ids),
  );
  return {
    ...graph,
    nodes: graph.nodes.filter((node) => ids.has(node.id)),
    edges: graph.edges.filter((edge) => ids.has(edge.sourceNodeId) && ids.has(edge.targetNodeId)),
  };
}
// Laid independent groups into separate lanes with their income and cash centered on outgoing routes.
export function arrangeCashFlowGroups(graph: GraphData): GraphData {
  const positions = new Map<string, { x: number; y: number }>();
  // Staggered independent clusters and packed each lane by its own height, avoiding a spreadsheet-like grid of groups.
  const tops = [0, 150, 65];
  const counts = [0, 0, 0];
  let index = 0;
  // Arranged visible disabled nodes with their saved family, while simulation grouping still excluded them.
  for (const family of cashFlowGroups({
    ...graph,
    nodes: graph.nodes.map((node) => ({ ...node, disabled: false })),
  })) {
    const lane = index++ % 3;
    const layout = flowGroupLayout(
      graph.nodes.filter((n) => family.ids.includes(n.id)),
      { x: lane * 1320 + (counts[lane] % 2) * 70, y: tops[lane] },
    );
    for (const [id, position] of layout.positions) positions.set(id, position);
    // Reserved card clearance between groups without changing their saved balances or routes.
    tops[lane] += layout.height + 125;
    counts[lane]++;
  }
  return {
    ...graph,
    nodes: graph.nodes.map((n) =>
      positions.has(n.id) ? { ...n, position: positions.get(n.id) } : n,
    ),
  };
}
export function duplicateCashFlowGroup(graph: GraphData, ids: string[], name: string): GraphData {
  const source = graph.nodes.filter((n) => ids.includes(n.id) && !n.archived);
  if (!source.length) throw new Error('Choose a cash-flow group first.');
  const center =
    source.find((n) => n.layoutCenter) ??
    source.find((n) => n.nodeType === 'CHECKING') ??
    source[0];
  const map = new Map(source.map((n) => [n.id, crypto.randomUUID()]));
  const right = Math.max(0, ...graph.nodes.map((n) => n.position?.x ?? 0)) + 1100;
  const left = Math.min(...source.map((n) => n.position?.x ?? 0));
  const nodes = source.map((n) => ({
    ...n,
    id: map.get(n.id)!,
    scenarioKind: 'what-if' as const,
    name: n.nodeType === 'CHECKING' ? name.trim() : n.name,
    layoutCenter: n.id === center.id,
    ...(n.id === center.id ? { groupLabel: name.trim() } : {}),
    position: { x: right + (n.position?.x ?? 0) - left, y: n.position?.y ?? 0 },
  }));
  // Replaced copied endpoints so a comparison copy never shared routes with its original.
  const edges = graph.edges
    .filter((e) => map.has(e.sourceNodeId) && map.has(e.targetNodeId))
    .map((e) => ({
      ...e,
      id: crypto.randomUUID(),
      sourceNodeId: map.get(e.sourceNodeId)!,
      targetNodeId: map.get(e.targetNodeId)!,
    }));
  return { ...graph, nodes: [...graph.nodes, ...nodes], edges: [...graph.edges, ...edges] };
}
