export interface Position {
  symbol: string;
  value: number;
}
export interface Share {
  name: string;
  percent: number;
}
interface Warning {
  level: 'high' | 'medium' | 'info';
  code: string;
  message: string;
}
export interface Result {
  score: number | null;
  rating: string;
  total_value: number;
  by_type: Share[];
  by_sector: Share[];
  warnings: Warning[];
  unclassified: string[];
}
// Combined lots before sending canonical USD values and preserved sub-cent positions.
export function diversificationQuery(positions: Position[]): string {
  const totals = new Map<string, number>();
  for (const { symbol, value } of positions) {
    if (Number.isFinite(value) && value > 0) {
      const key = symbol.trim().toUpperCase();
      totals.set(key, (totals.get(key) ?? 0) + value);
    }
  }
  return [...totals]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([symbol, value]) => `${symbol}:${value}`)
    .join(',');
}
const text = (v: unknown): v is string => typeof v === 'string' && v.length <= 1000;
const shares = (v: unknown): v is Share[] =>
  Array.isArray(v) &&
  v.length <= 50 &&
  v.every(
    (s) => text(s?.name) && Number.isFinite(s?.percent) && s.percent >= 0 && s.percent <= 100,
  );
// Rejected invalid remote shapes before rendering percentage bars or warning text.
export function isResult(value: unknown): value is Result {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<Result>;
  return (
    (r.score === null || (Number.isFinite(r.score) && r.score! >= 0 && r.score! <= 100)) &&
    text(r.rating) &&
    Number.isFinite(r.total_value) &&
    r.total_value! > 0 &&
    shares(r.by_type) &&
    shares(r.by_sector) &&
    Array.isArray(r.warnings) &&
    r.warnings.length <= 100 &&
    r.warnings.every(
      (w) => w && ['high', 'medium', 'info'].includes(w.level) && text(w.code) && text(w.message),
    ) &&
    Array.isArray(r.unclassified) &&
    r.unclassified.length <= 25 &&
    r.unclassified.every(text) &&
    (r.unclassified.length === 0 || r.score === null)
  );
}
