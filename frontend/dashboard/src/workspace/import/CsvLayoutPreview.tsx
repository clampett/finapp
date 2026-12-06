import { useState } from 'react';
import { roomyCard } from '../canvas-geometry';
import { colors } from '../../common/finance';
import { buildCsvGraph, draftError, type CsvDraft } from './csv-model';
import { resolvedCsvCenter } from './csv-centers';

export function CsvLayoutPreview({
  rows,
  centers,
  onChange,
  purposes,
  onPurpose,
}: {
  rows: CsvDraft[];
  centers: Record<string, number>;
  purposes: Record<string, 'plan' | 'what-if'>;
  onPurpose: (group: string, kind: 'plan' | 'what-if') => void;
  onChange: (group: string, key: number | undefined, scope: 'all' | 'group') => void;
}) {
  const [selected, setSelected] = useState('');
  const [scope, setScope] = useState<'all' | 'group'>('all');
  const included = rows.filter((row) => row.include);
  const groups = [...new Set(included.map((row) => row.group.trim()))];
  const group = groups.includes(selected) ? selected : groups[0];
  const members = included.filter((row) => row.group.trim() === group);
  const center =
    Object.hasOwn(centers, group) && members.some((row) => row.key === centers[group])
      ? centers[group]
      : '';
  // Previewed the actual import layout locally; invalid rows stayed editable instead of creating partial graphs.
  const preview =
    members.length && !members.some(draftError)
      ? buildCsvGraph(members, { nodes: [], edges: [] }, centers)
      : null;
  if (!groups.length) return null;
  const nodes = preview?.nodes ?? [];
  const height = Math.max(180, ...nodes.map((node) => node.position!.y + 140));
  return (
    <section className="rounded-xl border border-border bg-raised p-4">
      <h3 className="m-0 text-sm font-semibold text-text">Arrange your groups</h3>
      <p className="text-xs leading-relaxed text-muted">
        Choose a visual center and where to apply it. Across groups, the same account type is used,
        matching the node name when possible. Groups without that type use their automatic center.
        Positioning never changes balances or financial connections.
      </p>
      <label className="mb-3 block text-xs text-muted">
        Apply center choice to
        <select
          aria-label="Apply center choice to"
          value={scope}
          onChange={(event) => {
            const next = event.target.value as 'all' | 'group';
            setScope(next);
            onChange(group, center === '' ? undefined : Number(center), next);
          }}
          className="mt-1 block w-full rounded-lg border border-border bg-surface p-2 text-text"
        >
          <option value="all">All groups with this node type</option>
          <option value="group">Only the preview group</option>
        </select>
      </label>
      <div className="flex flex-wrap gap-3">
        <label className="min-w-0 flex-1 text-xs text-muted">
          Preview group
          <select
            aria-label="Preview cash-flow group"
            value={group}
            onChange={(event) => setSelected(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-border bg-surface p-2 text-text"
          >
            {groups.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 flex-1 text-xs text-muted">
          Center node
          <select
            aria-label={`Center node for ${group}`}
            value={center}
            onChange={(event) =>
              onChange(
                group,
                event.target.value === '' ? undefined : Number(event.target.value),
                scope,
              )
            }
            className="mt-1 block w-full rounded-lg border border-border bg-surface p-2 text-text"
          >
            <option value="">Automatic</option>
            {members.map((row) => (
              <option key={row.key} value={row.key}>
                {row.name} · {row.type}
              </option>
            ))}
          </select>
        </label>
      </div>
      <details className="mt-3 rounded-lg border border-border p-3 text-xs text-text">
        <summary className="cursor-pointer">Review centers for all {groups.length} groups</summary>
        <ul className="m-0 mt-3 max-h-56 list-none space-y-2 overflow-auto p-0">
          {groups.map((name) => {
            const resolved = resolvedCsvCenter(rows, centers, name);
            const explicit = Object.hasOwn(centers, name) && resolved?.key === centers[name];
            return (
              <li
                key={name}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2 last:border-0"
              >
                <button
                  type="button"
                  className="cursor-pointer text-left text-text hover:underline"
                  onClick={() => setSelected(name)}
                >
                  {name}
                </button>
                <span className="text-muted">
                  {resolved?.name} · {resolved?.type} · {explicit ? 'Chosen' : 'Automatic fallback'}
                </span>
              </li>
            );
          })}
        </ul>
      </details>
      <label className="mt-3 block text-xs text-muted">
        Group purpose
        <select
          aria-label={`Purpose for ${group}`}
          value={
            (Object.hasOwn(purposes, group) ? purposes[group] : undefined) ??
            (members.some((row) => row.kind === 'what-if') ? 'what-if' : 'plan')
          }
          onChange={(event) => onPurpose(group, event.target.value as 'plan' | 'what-if')}
          className="mt-1 block w-full rounded-lg border border-border bg-surface p-2 text-text"
        >
          <option value="plan">Part of my plan — included in combined plan</option>
          <option value="what-if">What-if alternative — simulated separately by default</option>
        </select>
      </label>
      {preview ? (
        <svg
          className="mt-3 block max-h-72 w-full rounded-lg border border-border bg-surface"
          viewBox={`-30 -30 1200 ${height + 30}`}
          role="img"
          aria-label={`Layout preview for ${group}`}
        >
          {preview.edges.map((edge) => {
            const from = nodes.find((node) => node.id === edge.sourceNodeId)!.position!;
            const to = nodes.find((node) => node.id === edge.targetNodeId)!.position!;
            const bend = Math.max(60, Math.abs(to.x - from.x - roomyCard.width) / 2);
            return (
              <path
                key={edge.id}
                d={`M${from.x + roomyCard.width},${from.y + roomyCard.height / 2} C${from.x + roomyCard.width + bend},${from.y + roomyCard.height / 2} ${to.x - bend},${to.y + roomyCard.height / 2} ${to.x},${to.y + roomyCard.height / 2}`}
                fill="none"
                stroke={colors[nodes.find((node) => node.id === edge.targetNodeId)!.nodeType]}
                strokeWidth="3"
                opacity=".7"
              />
            );
          })}
          {nodes.map((node) => (
            <g key={node.id} transform={`translate(${node.position!.x},${node.position!.y})`}>
              <rect
                width={roomyCard.width}
                height={roomyCard.height}
                rx="12"
                fill="var(--color-surface)"
                stroke={colors[node.nodeType]}
                strokeWidth={node.layoutCenter ? 3 : 1.5}
              />
              <text x="15" y="28" fill={colors[node.nodeType]} fontSize="12">
                {node.nodeType}
                {node.layoutCenter ? ' · CENTER' : ''}
              </text>
              <text x="15" y="56" fill="var(--color-text)" fontSize="15">
                {node.name.length > 24 ? `${node.name.slice(0, 23)}…` : node.name}
              </text>
            </g>
          ))}
        </svg>
      ) : (
        <p className="text-xs text-muted">Correct the highlighted rows to preview this group.</p>
      )}
    </section>
  );
}
