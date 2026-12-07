import { parseGraph, type GraphData } from '../common/finance';
import { type CsvRows } from '../common/csv-export';
import { readCsv } from './import/csv-reader';

const nodeFields = [
  'id',
  'name',
  'nodeType',
  'amountOrBalance',
  'interestRateApr',
  'frequency',
  'intervalCount',
  'minPayment',
  'groupLabel',
  'scenarioKind',
  'layoutCenter',
  'disabled',
  'archived',
  'date',
  'createdAt',
  'updatedAt',
  'assetGrowthRate',
];
const edgeFields = ['sourceNodeId', 'targetNodeId', 'monthlyFixedFlow', 'percentageFlow'];
const fields = [...nodeFields, 'x', 'y', ...edgeFields, 'setting', 'value'];
const headers = [
  'ID',
  'Name',
  'Type',
  'Amount or balance (USD)',
  'APR (%)',
  'Frequency',
  'Interval count',
  'Minimum payment (USD)',
  'Group',
  'Purpose',
  'Layout center',
  'Disabled',
  'Archived',
  'Date',
  'Created at',
  'Updated at',
  'Asset growth (%)',
  'X',
  'Y',
  'Source node ID',
  'Target node ID',
  'Monthly flow (USD)',
  'Flow (%)',
  'Setting',
  'Value',
];
const numeric = new Set([
  'amountOrBalance',
  'interestRateApr',
  'intervalCount',
  'minPayment',
  'assetGrowthRate',
  'x',
  'y',
  'monthlyFixedFlow',
  'percentageFlow',
]);
const booleans = new Set(['layoutCenter', 'disabled', 'archived']);
const row = (kind: string, value: Record<string, unknown>) => [
  kind,
  ...fields.map((key) => value[key] as string | number | boolean | undefined),
];

const scenarioHeaders = ['Record', ...headers];

// Retained every node, route, layout and assumption in a tabular backup that the scenario importer could restore.
export function scenarioCsv(graph: GraphData): CsvRows {
  return [
    scenarioHeaders,
    row('Format', { value: 'FinApp scenario CSV v1' }),
    ...graph.nodes.map((node) => row('Node', { ...node, ...node.position })),
    ...graph.edges.map((edge) => row('Connection', { ...edge })),
    ...Object.entries(graph.assumptions ?? {}).map(([setting, value]) =>
      row('Assumption', { setting, value }),
    ),
  ];
}

export function isScenarioCsv(headersToCheck: string[]): boolean {
  return (
    headersToCheck.length === scenarioHeaders.length &&
    scenarioHeaders.every((header, index) => headersToCheck[index] === header)
  );
}

export function parseScenarioCsv(text: string): GraphData {
  const table = readCsv(text);
  if (!isScenarioCsv(table.headers))
    throw new Error(
      'Choose a FinApp scenario CSV export. Use Import spreadsheet CSV for other spreadsheets.',
    );
  const graph = {
    nodes: [] as unknown[],
    edges: [] as unknown[],
    assumptions: {} as Record<string, unknown>,
  };
  let version = false;
  for (const cells of table.rows) {
    const value: Record<string, unknown> = {};
    fields.forEach((key, index) => {
      let cell = cells[index + 1] ?? '';
      if (cell.startsWith("'") && /^[\s]*[=+\-@'\t\r\n]/.test(cell.slice(1))) cell = cell.slice(1);
      if (booleans.has(key) && cell && !['true', 'false'].includes(cell))
        throw new Error(`Invalid boolean value for ${key}.`);
      if (cell !== '')
        value[key] = numeric.has(key) ? Number(cell) : booleans.has(key) ? cell === 'true' : cell;
    });
    if (cells[0] === 'Format') version = value.value === 'FinApp scenario CSV v1';
    else if (cells[0] === 'Node') {
      const node = Object.fromEntries(
        nodeFields.filter((key) => key in value).map((key) => [key, value[key]]),
      );
      if ('x' in value && 'y' in value) node.position = { x: value.x, y: value.y };
      graph.nodes.push(node);
    } else if (cells[0] === 'Connection')
      graph.edges.push({
        id: value.id,
        ...Object.fromEntries(edgeFields.map((key) => [key, value[key] ?? null])),
      });
    else if (cells[0] === 'Assumption') {
      if (
        typeof value.setting !== 'string' ||
        ['__proto__', 'constructor', 'prototype'].includes(value.setting)
      )
        throw new Error('Invalid scenario setting.');
      graph.assumptions[value.setting] =
        value.setting === 'incomeBasis' ? value.value : Number(value.value);
    } else throw new Error('Invalid scenario CSV record.');
  }
  if (!version) throw new Error('Unsupported scenario CSV version.');
  return parseGraph(graph);
}
