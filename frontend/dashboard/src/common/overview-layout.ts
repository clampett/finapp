export type OverviewLayout = 'default' | 'budgeting' | 'investing';

export interface OverviewLayoutOption {
  id: OverviewLayout;
  title: string;
  badge?: string;
  description: string;
  highlights: readonly string[];
}

export const DEFAULT_OVERVIEW_LAYOUT: OverviewLayout = 'default';

export const OVERVIEW_LAYOUT_OPTIONS: readonly OverviewLayoutOption[] = [
  {
    id: 'default',
    title: 'Balanced Overview',
    badge: 'Default',
    description:
      'Net worth, monthly commitments, liquid reserves, financial breakdown, and goals in one balanced view.',
    highlights: ['Net worth orbit', 'Balance bridge & compass', 'Financial breakdown & goals'],
  },
  {
    id: 'budgeting',
    title: 'Budgeting Focus',
    description:
      'Centers on monthly cash flow, recorded income & spending, upcoming recurring bills, and budget strategy.',
    highlights: ['Cash movement & categories', 'Upcoming bills & strategy', 'Breakdown & goals'],
  },
  {
    id: 'investing',
    title: 'Portfolio Focus',
    description:
      'Centers on tracked stock holdings, interactive price history, projected dividends, and net worth growth.',
    highlights: ['Interactive stock chart', 'Top holdings & dividends', 'Breakdown & goals'],
  },
];

export function parseOverviewLayout(value: unknown): OverviewLayout {
  if (typeof value !== 'string') return DEFAULT_OVERVIEW_LAYOUT;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'budgeting' || normalized === 'investing' || normalized === 'default') {
    return normalized;
  }
  return DEFAULT_OVERVIEW_LAYOUT;
}

export function overviewLayoutStorageKey(scope: string): string {
  return `finapp-overview-layout-v1:${scope}`;
}

export function readSavedOverviewLayout(scope: string): OverviewLayout {
  if (typeof localStorage === 'undefined') return DEFAULT_OVERVIEW_LAYOUT;
  try {
    return parseOverviewLayout(localStorage.getItem(overviewLayoutStorageKey(scope)));
  } catch {
    return DEFAULT_OVERVIEW_LAYOUT;
  }
}

export function saveOverviewLayoutLocally(scope: string, layout: OverviewLayout): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    localStorage.setItem(overviewLayoutStorageKey(scope), parseOverviewLayout(layout));
    return true;
  } catch {
    return false;
  }
}
