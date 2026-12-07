export type CsvCell = string | number | boolean | null | undefined;
export type CsvRows = CsvCell[][];

// Escaped delimiters and neutralized spreadsheet formulas while retaining numeric cells as numbers.
export function csvText(rows: CsvRows): string {
  const width = Math.max(0, ...rows.map((row) => row.length));
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        Array.from({ length: width }, (_, i) => {
          const value = row[i];
          let text = value == null ? '' : String(value);
          if (typeof value === 'string' && /^[\s]*[=+\-@'\t\r\n]/.test(text)) text = "'" + text;
          return '"' + text.replace(/"/g, '""') + '"';
        }).join(','),
      )
      .join('\r\n') +
    '\r\n'
  );
}

export function downloadCsv(rows: CsvRows, filename: string) {
  const url = URL.createObjectURL(new Blob([csvText(rows)], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.replace(/\.[^.]+$/, '') + '.csv';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const label = (name: string) =>
  name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());

// Flattened report context into readable labels instead of exposing nested JSON in spreadsheet cells.
export function detailRows(value: unknown, prefix = ''): CsvRows {
  if (value == null || typeof value !== 'object') return [[prefix, value as CsvCell]];
  return Object.entries(value).flatMap(([key, item]) =>
    detailRows(item, prefix ? `${prefix} / ${label(key)}` : label(key)),
  );
}

export function tableRows(
  title: string,
  records: Record<string, unknown>[],
  names: Record<string, string> = {},
): CsvRows {
  if (!records.length) return [];
  const keys = [...new Set(records.flatMap(Object.keys))];
  return [
    [],
    [title],
    keys.map((key) => names[key] ?? label(key)),
    ...records.map((row) => keys.map((key) => row[key] as CsvCell)),
  ];
}

export function simulationCsv(
  result: Record<string, unknown>,
  context: Record<string, unknown> = {},
): CsvRows {
  const inputs = (result.inputs ?? context.inputs ?? {}) as Record<string, unknown>;
  const { nodes, edges, recurring_transactions, ...parameters } = inputs;
  const real = !result.debt && Number(inputs.inflation_rate) > 0;
  const basis = real ? "Today's USD (inflation adjusted)" : 'Future USD (nominal)';
  const rows: CsvRows = [
    ['FinApp simulation results'],
    ['Exported at', new Date().toISOString()],
    ['Forecast dollar basis', basis],
    ['Cash flows and debt schedules', 'Nominal USD'],
    ['Probabilities and rates', 'Decimal fractions: 0.07 = 7%'],
    ...detailRows(context),
    [],
    ['Starting budget and balances (USD unless labeled otherwise)'],
    ...detailRows(result.metrics),
    [],
    ['Outcome summary'],
    ...detailRows(result.summary),
  ];
  for (const mode of ['monte_carlo', 'markov']) {
    const points = result[mode] as Record<string, unknown>[] | undefined;
    if (points)
      rows.push(
        ...tableRows(`${label(mode)} forecast — ${basis}`, points, {
          p10: 'Lower outcome P10 (USD)',
          p50: 'Median P50 (USD)',
          p90: 'Upper outcome P90 (USD)',
          reference: 'No-growth reference (USD)',
        }),
      );
  }
  const debt = result.debt as Record<string, Record<string, unknown>[]> | undefined;
  const debtNames = result.debt_labels as Record<string, string> | undefined;
  if (debt)
    for (const [strategy, schedule] of Object.entries(debt))
      rows.push(
        ...tableRows(
          `${label(strategy)} debt schedule — nominal USD`,
          schedule,
          Object.fromEntries(
            Object.entries(debtNames ?? {}).map(([id, name]) => [
              id,
              `${name} (${id}) — balance USD`,
            ]),
          ),
        ),
      );
  rows.push(
    [],
    ['Debt payoff summaries'],
    ...detailRows(result.debt_summary),
    ...tableRows(
      'Annual cash flow — nominal USD',
      (result.yearly_cashflow ?? []) as Record<string, unknown>[],
    ),
    ...tableRows(
      'Ending distribution — forecast dollar basis',
      (result.ending_distribution ?? []) as Record<string, unknown>[],
    ),
    [],
    ['Model assumptions'],
    ...detailRows(result.assumptions),
    [],
    ['Warnings'],
    ...detailRows(result.warnings),
    [],
    ['Market data and calibration'],
    ...detailRows(result.market_data),
    [],
    ['Simulation inputs — rates are decimal fractions'],
    ...detailRows(parameters),
    ...tableRows(
      'Selected nodes — amounts and balances in USD, APR in percent',
      (nodes ?? []) as Record<string, unknown>[],
    ),
    ...tableRows(
      'Internal connections — fixed flows in USD per month',
      (edges ?? []) as Record<string, unknown>[],
    ),
    ...tableRows(
      'Recurring transactions',
      (recurring_transactions ?? []) as Record<string, unknown>[],
    ),
  );
  return rows;
}
