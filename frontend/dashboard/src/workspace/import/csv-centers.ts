import type { CsvDraft } from './csv-model';

export function resolvedCsvCenter(
  rows: CsvDraft[],
  centers: Record<string, number>,
  group: string,
) {
  const members = rows.filter((row) => row.include && row.group.trim() === group);
  return (
    members.find((row) => Object.hasOwn(centers, group) && row.key === centers[group]) ??
    members.find((row) => row.type === 'CHECKING') ??
    members.find((row) => row.type === 'INCOME') ??
    members[0]
  );
}

// Applied a shared center preference by semantic type/name, never by another group's row index.
export function changeCsvCenters(
  rows: CsvDraft[],
  centers: Record<string, number>,
  group: string,
  key: number | undefined,
  scope: 'all' | 'group',
) {
  const next = new Map(Object.entries(centers));
  const selected = rows.find((row) => row.include && row.group.trim() === group && row.key === key);
  if (scope === 'group') {
    if (selected) next.set(group, selected.key);
    else next.delete(group);
  } else {
    // Retained the preference for excluded groups too, so including them again did not silently lose it.
    for (const name of new Set(rows.map((row) => row.group.trim()))) {
      const candidates = rows.filter(
        (row) => row.group.trim() === name && row.type === selected?.type,
      );
      const members = candidates.some((row) => row.include)
        ? candidates.filter((row) => row.include)
        : candidates;
      const match =
        members.find(
          (row) => row.name.trim().toLowerCase() === selected?.name.trim().toLowerCase(),
        ) ?? members[0];
      if (selected && match) next.set(name, match.key);
      else next.delete(name);
    }
  }
  return Object.fromEntries(next);
}
