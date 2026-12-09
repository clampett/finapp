import { parseGraph, recurringToMonthlyAmount } from '../../common/finance';
import type { GraphData, GraphNode, NodeType, RecurrenceFrequency } from '../../common/finance';
import type { CsvTable } from './csv-reader';
import { csvNumber } from './csv-reader';
import { arrangeCashFlowGroups } from '../cash-flow-groups';
import { csvImportCapacity } from './csv-capacity';
export const importTypes: NodeType[] = [
  'INCOME',
  'EXPENSE',
  'CHECKING',
  'SAVINGS',
  'INVESTMENT',
  'DEBT',
];
export const frequencies: RecurrenceFrequency[] = [
  'monthly',
  'weekly',
  'biweekly',
  'quarterly',
  'yearly',
  'daily',
];
export type CsvMapping = Record<
  | 'name'
  | 'amount'
  | 'type'
  | 'group'
  | 'frequency'
  | 'apr'
  | 'payment'
  | 'date'
  | 'purpose'
  | 'transfer'
  | 'transferPercent',
  number
>;
export interface CsvDraft {
  key: number;
  name: string;
  amount: string;
  type: NodeType;
  group: string;
  frequency: RecurrenceFrequency;
  apr: string;
  payment: string;
  note: string;
  include: boolean;
  kind?: 'plan' | 'what-if';
  transfer?: string;
  transferPercent?: string;
}
const aliases = {
  name: ['name', 'description', 'category', 'account', 'merchant'],
  amount: ['amount', 'balance', 'amountorbalance', 'value'],
  type: ['type', 'nodetype', 'kind'],
  group: ['group', 'cashflowgroup', 'scenario', 'household', 'family'],
  frequency: ['frequency', 'recurrence'],
  apr: ['apr', 'interestrateapr', 'interestrate'],
  payment: ['minpayment', 'minimumpayment', 'monthlypayment'],
  date: ['date', 'transactiondate', 'posteddate'],
  purpose: ['purpose', 'grouppurpose', 'scenariopurpose'],
  transfer: ['monthlytransfer', 'scheduledtransfer'],
  transferPercent: ['transferpercent', 'scheduledpercent'],
};
// Matched recognizable column names while leaving ambiguous mappings visible for correction.
export function mapCsv(headers: string[]): CsvMapping {
  return Object.fromEntries(
    Object.entries(aliases).map(([key, words]) => [
      key,
      headers.findIndex((h) => words.includes(h.toLowerCase().replace(/[^a-z0-9]/g, ''))),
    ]),
  ) as CsvMapping;
}
function classify(value: string): NodeType | undefined {
  const text = value.toLowerCase().trim();
  return (
    importTypes.find((t) => t.toLowerCase() === text) ??
    (
      {
        salary: 'INCOME',
        payroll: 'INCOME',
        income: 'INCOME',
        spending: 'EXPENSE',
        bill: 'EXPENSE',
        loan: 'DEBT',
        mortgage: 'DEBT',
        creditcard: 'DEBT',
        cash: 'CHECKING',
        checkingaccount: 'CHECKING',
        retirement: 'INVESTMENT',
        investment: 'INVESTMENT',
        saving: 'SAVINGS',
      } as Record<string, NodeType>
    )[text.replace(/[\s_-]/g, '')]
  );
}
function month(raw: string): number | null {
  const match =
    raw.match(/^(\d{4})-(\d{2})-(\d{2})$/) ?? raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const iso = match[1].length === 4,
    y = Number(match[iso ? 1 : 3]),
    m = Number(match[iso ? 2 : 1]),
    d = Number(match[iso ? 3 : 2]);
  const date = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 &&
    y <= 2200 &&
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
    ? y * 12 + m - 1
    : null;
}
// Proposed familiar spreadsheet categories locally; kept every guess labeled and editable.
function inferLabel(name: string): NodeType | undefined {
  const rules: [RegExp, NodeType][] = [
    [/\b(payment|repayment|interest charge)\b/i, 'EXPENSE'],
    [/\b(salary|payroll|wages|income|pension)\b/i, 'INCOME'],
    [/\b(rent|groceries|utilities|expense|bill|insurance|subscription|food)\b/i, 'EXPENSE'],
    [/\b(loan|mortgage|credit card|debt)\b/i, 'DEBT'],
    [/\b(savings|emergency fund)\b/i, 'SAVINGS'],
    [/\b(investments?|brokerage|401k|ira|retirement)\b/i, 'INVESTMENT'],
  ];
  return rules.find(([pattern]) => pattern.test(name))?.[1];
}
export function interpretCsv(
  table: CsvTable,
  mapping: CsvMapping,
  transactions: boolean,
): CsvDraft[] {
  if (mapping.name < 0 || mapping.amount < 0)
    throw new Error('Choose a name/description column and an amount/balance column.');
  const get = (r: string[], k: keyof CsvMapping) => r[mapping[k]] ?? '';
  const rows = table.rows.map((r, key) => {
    const amount = csvNumber(get(r, 'amount')),
      explicit = classify(get(r, 'type'));
    const guessed = inferLabel(get(r, 'name'));
    const frequency = get(r, 'frequency').toLowerCase().trim();
    const freq =
      (
        { annual: 'yearly', 'bi-weekly': 'biweekly', fortnightly: 'biweekly' } as Record<
          string,
          string
        >
      )[frequency] ?? frequency;
    return {
      key,
      name: get(r, 'name'),
      amount: amount == null ? get(r, 'amount') : String(transactions ? Math.abs(amount) : amount),
      type: transactions
        ? amount != null && amount >= 0
          ? 'INCOME'
          : 'EXPENSE'
        : (explicit ?? guessed ?? (amount != null && amount < 0 ? 'EXPENSE' : 'CHECKING')),
      group: get(r, 'group') || 'Imported cash-flow group',
      kind: /^what[\s-]?if$/i.test(get(r, 'purpose').trim())
        ? ('what-if' as const)
        : ('plan' as const),
      frequency: (freq || 'monthly') as RecurrenceFrequency,
      apr: get(r, 'apr') || '0',
      payment: get(r, 'payment'),
      transfer: transactions ? '' : get(r, 'transfer'),
      transferPercent: transactions ? '' : get(r, 'transferPercent'),
      include: !/^transfer$/i.test(get(r, 'type')),
      note: transactions
        ? 'Transaction classification: verify transfers, refunds, and payments.'
        : explicit
          ? ''
          : 'Guessed type — please review.',
    };
  });
  if (!transactions) return rows;
  if (mapping.date < 0)
    throw new Error('Transaction imports need a date column to calculate monthly averages.');
  // Averaged over the full calendar-month span within each cash-flow group, including gaps with no entries.
  const dates = table.rows.map((r) => month(get(r, 'date')));
  if (dates.some((v) => v == null))
    throw new Error('Use real dates formatted YYYY-MM-DD or M/D/YYYY.');
  const spans = new Map<string, number[]>();
  rows.forEach((r, i) => {
    if (r.include) spans.set(r.group, [...(spans.get(r.group) ?? []), dates[i]!]);
  });
  const totals = new Map<string, CsvDraft>();
  for (const row of rows.filter((r) => r.include)) {
    const key = JSON.stringify([row.group, row.name, row.type]);
    if (csvNumber(row.amount) == null)
      throw new Error(`Row ${row.key + 2} has an invalid transaction amount.`);
    const previous = totals.get(key);
    if (previous) previous.amount = String(Number(previous.amount) + Number(row.amount));
    else totals.set(key, { ...row, frequency: 'monthly', apr: '0', payment: '' });
  }
  return [...totals.values()].map((r) => {
    const span = spans.get(r.group)!,
      months = Math.max(...span) - Math.min(...span) + 1;
    return {
      ...r,
      amount: (Number(r.amount) / months).toFixed(2),
      note: `Monthly average over ${months} calendar month(s); partial months were not extrapolated. Verify transfers/refunds.`,
    };
  });
}
export function draftError(row: CsvDraft): string {
  if (!row.include) return '';
  const fixed = row.transfer?.trim(),
    percent = row.transferPercent?.trim();
  if (fixed || percent) {
    if (!['SAVINGS', 'INVESTMENT'].includes(row.type))
      return 'Scheduled transfers require a savings or investment node.';
    if (fixed && percent) return 'Choose a fixed transfer or a percentage, not both.';
    const value = csvNumber(fixed || percent || '');
    if (value == null || value < 0 || value > (percent ? 100 : 1e9))
      return 'Enter a valid scheduled transfer amount or percentage (0–100).';
  }
  if (!row.name.trim() || row.name.length > 80 || !row.group.trim() || row.group.length > 80)
    return 'Use names and group labels of 1–80 characters.';
  if (/^[=+@]/.test(row.name.trim()) || /^[=+@]/.test(row.group.trim()))
    return 'Spreadsheet formulas are not supported as labels.';
  const amount = csvNumber(row.amount),
    apr = csvNumber(row.apr),
    payment = row.payment.trim() ? csvNumber(row.payment) : undefined;
  if (amount == null || (!['CHECKING', 'SAVINGS'].includes(row.type) && amount < 0))
    return 'Enter a valid USD amount; only cash accounts can be negative.';
  if (!importTypes.includes(row.type) || !frequencies.includes(row.frequency))
    return 'Choose a supported type and frequency.';
  if (apr == null || apr < 0 || apr > 100) return 'APR must be between 0% and 100%.';
  if (payment !== undefined && (payment == null || payment < 0 || payment > 1e9))
    return 'Enter a nonnegative monthly minimum payment.';
  return '';
}
export function buildCsvGraph(
  rows: CsvDraft[],
  existing: GraphData,
  centers: Record<string, number> = {},
  purposes: Record<string, 'plan' | 'what-if'> = {},
): GraphData {
  const included = rows.filter((r) => r.include);
  if (!included.length || included.some((r) => draftError(r)))
    throw new Error('Correct the highlighted rows before importing.');
  const capacity = csvImportCapacity(rows, existing);
  if (capacity.issue) throw new Error(capacity.issue);
  const nodes: GraphNode[] = [],
    edges: GraphData['edges'] = [];
  const groups = [...new Set(included.map((r) => r.group.trim()))];
  const left =
    Math.max(0, ...existing.nodes.map((n) => n.position?.x ?? 0)) +
    (existing.nodes.length ? 1100 : 0);
  for (const group of groups) {
    const members = included.filter((r) => r.group.trim() === group);
    const kind =
      (Object.hasOwn(purposes, group) ? purposes[group] : undefined) ??
      (members.some((r) => r.kind === 'what-if') ? 'what-if' : 'plan');
    const family = members.map((r) => {
      const node: GraphNode = {
        id: crypto.randomUUID(),
        name: r.type === 'CHECKING' ? `${group} · ${r.name}`.slice(0, 100) : r.name.trim(),
        nodeType: r.type,
        amountOrBalance: Number(csvNumber(r.amount)),
        interestRateApr: Number(csvNumber(r.apr)),
        frequency: r.frequency,
        scenarioKind: kind,
      };
      if (r.type === 'DEBT')
        node.minPayment = r.payment.trim()
          ? Number(csvNumber(r.payment))
          : node.amountOrBalance * 0.02;
      return node;
    });
    // Retained only imported accounts; chose visual centers independently of the financial routing anchor.
    const hub =
      family.find((n) => n.nodeType === 'CHECKING') ??
      family.find((n) => n.nodeType === 'INCOME') ??
      family[0];
    const chosen = members.findIndex(
      (r) => Object.hasOwn(centers, group) && r.key === centers[group],
    );
    const center = chosen >= 0 ? family[chosen] : hub;
    const hubDraft = members[family.indexOf(hub)];
    if (hubDraft.transfer?.trim() || hubDraft.transferPercent?.trim())
      throw new Error('A scheduled transfer needs another income or checking node to fund it.');
    center.layoutCenter = true;
    center.groupLabel = group;
    // Preserved explicit recurring costs and debt minimums; zero balance links never invented contributions.
    for (const node of family.filter((n) => n !== hub)) {
      const draft = members[family.indexOf(node)];
      const percent = draft.transferPercent?.trim();
      // Preserved explicit scheduled transfers instead of silently importing every balance link as zero.
      edges.push({
        id: crypto.randomUUID(),
        sourceNodeId: node.nodeType === 'INCOME' ? node.id : hub.id,
        targetNodeId: node.nodeType === 'INCOME' ? hub.id : node.id,
        percentageFlow: percent ? Number(csvNumber(percent)) : null,
        monthlyFixedFlow: percent
          ? null
          : draft.transfer?.trim()
            ? Number(csvNumber(draft.transfer))
            : node.nodeType === 'EXPENSE' ||
                (node.nodeType === 'INCOME' && hub.nodeType === 'CHECKING')
              ? recurringToMonthlyAmount(node.amountOrBalance, node.frequency)
              : node.nodeType === 'DEBT'
                ? node.minPayment!
                : 0,
      });
    }
    nodes.push(...family);
  }
  // Reused the application validator and appended one undoable snapshot, never partially replacing a scenario.
  return parseGraph({
    ...existing,
    // Applied the same balanced layout used by Auto arrange while preserving existing node positions.
    nodes: [
      ...existing.nodes,
      ...arrangeCashFlowGroups({ nodes, edges }).nodes.map((node) => ({
        ...node,
        position: { x: left + node.position!.x, y: node.position!.y },
      })),
    ],
    edges: [...existing.edges, ...edges],
  });
}
