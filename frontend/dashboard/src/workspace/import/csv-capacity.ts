import { graphLimits } from '../../common/finance';
import type { GraphData } from '../../common/finance';
import type { CsvDraft } from './csv-model';

export type CsvDestination = 'append' | 'replace';

// Preserved scenario assumptions while preparing an explicitly requested replacement as one undoable graph update.
export function csvDestination(graph: GraphData, destination: CsvDestination): GraphData {
  return destination === 'replace' ? { ...graph, nodes: [], edges: [] } : graph;
}

// Counted the same one-anchor routes produced by the importer before generating IDs or attempting a graph mutation.
export function csvImportCapacity(rows: CsvDraft[], existing: GraphData) {
  const included = rows.filter((row) => row.include);
  const importNodes = included.length;
  const importEdges = importNodes - new Set(included.map((row) => row.group.trim())).size;
  const nodes = existing.nodes.length + importNodes;
  const edges = existing.edges.length + importEdges;
  const issue =
    nodes > graphLimits.nodes || edges > graphLimits.edges
      ? `This import would create ${nodes} nodes and ${edges} connections (${existing.nodes.length} existing + ${importNodes} imported nodes). The workspace limit is ${graphLimits.nodes} nodes and ${graphLimits.edges} connections. Choose fewer groups or select “Replace workspace”.`
      : '';
  return { importNodes, importEdges, nodes, edges, issue };
}
