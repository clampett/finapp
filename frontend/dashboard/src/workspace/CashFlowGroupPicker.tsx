import type { CashFlowGroup } from './cash-flow-groups';

export function CashFlowGroupPicker({
  groups,
  group,
  selectionCount,
  onSelect,
  onPurpose,
}: {
  groups: CashFlowGroup[];
  group: CashFlowGroup | undefined;
  selectionCount: number;
  onSelect: (ids: string[]) => void;
  onPurpose: (group: CashFlowGroup, kind: 'plan' | 'what-if') => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex min-w-0 flex-wrap items-center gap-2 text-[12px] font-medium">
        Cash-flow group
        <select
          className="scenario-workspace-input min-w-0 max-w-full rounded-lg border p-2 text-[12px] sm:max-w-72"
          aria-label="Choose cash-flow group"
          value={group?.id ?? ''}
          onChange={(event) => {
            const next = groups.find((item) => item.id === event.target.value);
            if (next) onSelect(next.ids);
          }}
        >
          <option value="" disabled>
            {selectionCount
              ? `Custom selection · ${selectionCount} nodes`
              : groups.length
                ? 'Choose a group'
                : 'No groups yet'}
          </option>
          {groups.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} · {item.kind === 'what-if' ? 'What-if' : 'Plan'} · {item.ids.length} nodes
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-wrap items-center gap-2 text-[12px] font-medium">
        Purpose
        <select
          aria-label="Group purpose"
          disabled={!group}
          value={group?.kind ?? ''}
          className="scenario-workspace-input rounded-lg border p-2 text-[12px] disabled:opacity-50"
          onChange={(event) => group && onPurpose(group, event.target.value as 'plan' | 'what-if')}
        >
          <option value="" disabled>
            Choose a complete group
          </option>
          <option value="plan">Part of my plan</option>
          <option value="what-if">What-if alternative</option>
        </select>
      </label>
    </div>
  );
}
