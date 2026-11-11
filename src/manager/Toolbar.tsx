import { ActionIcon, Button, NativeSelect, Pill, SegmentedControl, Tooltip } from '@mantine/core';
import { IconArrowsSort, IconLayersSubtract } from '@tabler/icons-react';
import type { AppState, Controller } from '../app/controller';
import { isFiltered, type DurationPreset, type SortKey, type ViewQuery } from '../view/query';
import { fmt } from './format';
import classes from './Toolbar.module.css';

export type ViewMode = 'grid' | 'list';

const SORTS: Array<[SortKey, string]> = [
  ['youtube', 'YouTube order'],
  ['custom', 'Custom order'],
  ['title', 'Title'],
  ['channel', 'Channel'],
  ['duration', 'Length'],
  ['published', 'Published'],
];
/** In a list, its own order (the playlist's on YouTube) is "List order". */
const LIST_SORTS: Array<[SortKey, string]> = [['custom', 'List order'], ...SORTS.slice(2)];

const LENGTH_LABEL: Record<DurationPreset, string> = {
  shorts: 'Shorts',
  under20: 'Under 20 min',
  '20to60': '20–60 min',
  over1h: 'Over 1 h',
  over2h: 'Over 2 h',
};

function lengthLabel(d: NonNullable<ViewQuery['duration']>): string {
  return typeof d === 'string' ? LENGTH_LABEL[d] : `${Math.round(d.minSec / 60)}–${Math.round(d.maxSec / 60)} min`;
}

export interface ToolbarProps {
  controller: Controller;
  state: AppState;
  matching: number;
  view: ViewMode;
  onView: (v: ViewMode) => void;
  onTriage: () => void;
}

export function Toolbar({ controller, state, matching, view, onView, onTriage }: ToolbarProps) {
  const q = state.query;
  const src = state.source;
  const data = src.kind === 'list' ? state.listData[src.id] : undefined;
  const loaded = src.kind === 'wl' ? state.list !== null : src.kind === 'draft' || data !== undefined;
  const total = src.kind === 'wl' ? (state.list?.entries.length ?? 0) : (data?.entries.length ?? 0);
  const set = (patch: Partial<ViewQuery>) => controller.setQuery(patch);

  const pills: Array<[label: string, clear: () => void]> = [
    ...q.channels.map((ch): [string, () => void] => [ch || 'No channel', () => set({ channels: q.channels.filter((c) => c !== ch) })]),
    ...(q.duration !== null ? [[lengthLabel(q.duration), () => set({ duration: null })] as [string, () => void]] : []),
    ...(q.oldestN !== null && src.kind === 'wl' ? [[`Oldest ${fmt(q.oldestN)}`, () => set({ oldestN: null })] as [string, () => void]] : []),
    ...(q.unavailableOnly ? [['Unavailable', () => set({ unavailableOnly: false })] as [string, () => void]] : []),
  ];

  return (
    <div className={classes.toolbar}>
      <span className={classes.count}>
        {!loaded ? 'Loading your list…' : isFiltered(q) ? `${fmt(matching)} of ${fmt(total)} match` : `${fmt(total)} video${total === 1 ? '' : 's'}`}
      </span>
      {pills.map(([label, clear]) => (
        // Mantine hides the remove button from keyboards and screen readers (it's built for PillsInput): undo that
        <Pill key={label} withRemoveButton onRemove={clear} removeButtonProps={{ 'aria-label': `Remove filter: ${label}`, 'aria-hidden': false, tabIndex: 0 }}>
          {label}
        </Pill>
      ))}
      <div className={classes.spacer} />
      <NativeSelect
        aria-label="Sort"
        size="xs"
        value={q.sort}
        onChange={(e) => set({ sort: e.currentTarget.value as SortKey })}
        data={(src.kind === 'wl' ? SORTS : LIST_SORTS).map(([value, label]) => ({ value, label }))}
      />
      <Tooltip label={q.desc ? 'Sorted descending' : 'Sorted ascending'}>
        <ActionIcon variant={q.desc ? 'light' : 'default'} size="md" aria-label="Reverse sort" aria-pressed={q.desc} onClick={() => set({ desc: !q.desc })}>
          <IconArrowsSort size={16} />
        </ActionIcon>
      </Tooltip>
      <SegmentedControl
        size="xs"
        value={view}
        onChange={(v) => onView(v as ViewMode)}
        data={[
          { value: 'grid', label: 'Grid' },
          { value: 'list', label: 'List' },
        ]}
      />
      <Button size="xs" variant="light" leftSection={<IconLayersSubtract size={15} />} disabled={matching === 0} onClick={onTriage}>
        {!loaded ? 'Triage' : `Triage ${fmt(matching)}`}
      </Button>
    </div>
  );
}
