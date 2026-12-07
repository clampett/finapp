export interface CsvTable {
  headers: string[];
  rows: string[][];
}
export const CSV_BYTES = 1024 * 1024;
// Parsed quoted fields, escaped quotes, CRLF, and embedded newlines without evaluating spreadsheet formulas.
export function readCsv(text: string): CsvTable {
  if (text.length > CSV_BYTES)
    throw new Error('Use a text CSV smaller than 1 MB. Binary files are not supported.');
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13)
      throw new Error('Binary control characters are not supported in CSV files.');
  }
  text = text.replace(/^\uFEFF/, '');
  // Counted delimiters only outside quoted header cells.
  const counts = new Map([
    [',', 0],
    [';', 0],
    ['\t', 0],
  ]);
  let inQuote = false;
  for (const ch of text) {
    if (ch === '"') inQuote = !inQuote;
    if (!inQuote && (ch === '\n' || ch === '\r')) break;
    if (!inQuote && counts.has(ch)) counts.set(ch, counts.get(ch)! + 1);
  }
  const separator = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false;
  const field = () => {
    if (cell.length > 512) throw new Error('A CSV cell exceeds 512 characters.');
    row.push(cell.trim());
    cell = '';
    closed = false;
    if (row.length > 40) throw new Error('Use at most 40 columns.');
  };
  const line = () => {
    field();
    if (row.some(Boolean)) rows.push(row);
    row = [];
    if (rows.length > 5001) throw new Error('Use at most 5,000 data rows.');
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else cell += ch;
    } else if (ch === '"') {
      if (cell.trim() || closed)
        throw new Error('A CSV quote is misplaced. Export the sheet as CSV again.');
      cell = '';
      quoted = true;
    } else if (ch === separator) field();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      line();
    } else {
      if (closed && ch.trim()) throw new Error('Unexpected text after a quoted CSV cell.');
      cell += ch;
    }
  }
  if (quoted) throw new Error('The CSV has an unfinished quoted cell.');
  if (cell || row.length || closed) line();
  const headers = rows.shift();
  if (!headers || headers.length < 2 || !rows.length)
    throw new Error('Include a header row and at least one data row.');
  if (
    headers.some((h) => !h || h.length > 100) ||
    new Set(headers.map((h) => h.toLowerCase())).size !== headers.length
  )
    throw new Error('Column names must be unique, nonempty, and at most 100 characters.');
  if (rows.some((r) => r.length !== headers.length))
    throw new Error(
      'Some rows have a different number of columns. Check quoted commas and missing cells.',
    );
  return { headers, rows };
}
// Accepted explicit decimal money, not expressions, dates, non-finite values, or mixed currency formats.
export function csvNumber(raw: string): number | null {
  let text = raw.trim().replace(/%$/, '');
  const hadOuterDollar = /^\$\s*/.test(text);
  if (hadOuterDollar) text = text.replace(/^\$\s*/, '');
  if (/^\(.*\)$/.test(text)) {
    let inner = text.slice(1, -1).trim();
    if (!hadOuterDollar) inner = inner.replace(/^\$\s*/, '');
    if (!inner || /^-/.test(inner)) return null;
    text = '-' + inner;
  } else if (!hadOuterDollar) {
    text = text.replace(/^-\s*\$\s*/, '-');
  }
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) text = text.replace(/,/g, '');
  if (!/^-?\d+(\.\d{1,4})?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) && Math.abs(value) <= 1e12 ? value : null;
}
