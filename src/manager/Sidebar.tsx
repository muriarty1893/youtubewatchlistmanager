import { Badge, Button, Checkbox, Chip, NavLink, NumberInput, ScrollArea, SegmentedControl, Switch, Text, TextInput } from '@mantine/core';
import { IconClock, IconHome, IconSearch } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import type { AppState, Controller } from '../app/controller';
import { NO_FILTERS, channelCounts, filterCount, isFiltered, normalizeText, tagCounts, type DurationPreset, type ViewQuery } from '../view/query';
import { fmt } from './format';
import { ArchiveItem } from './ArchiveItem';
import { ListsSection } from './ListsSection';
import classes from './Sidebar.module.css';

const LENGTHS: Array<[DurationPreset, string]> = [
  ['shorts', 'Shorts'],
  ['under20', 'Under 20 min'],
  ['20to60', '20–60 min'],
  ['over1h', 'Over 1 h'],
  ['over2h', 'Over 2 h'],
];
const TOP_CHANNELS = 5;
const channelLabel = (c: string) => c || 'No channel';

export function Sidebar({ controller, state }: { controller: Controller; state: AppState }) {
  const q = state.query;
  const set = (patch: Partial<ViewQuery>) => controller.setQuery(patch);
  const src = state.source;
  // filters work on whatever is open
  const entries = src.kind === 'list' ? state.listData[src.id]?.entries : src.kind === 'draft' ? undefined : state.list?.entries;
  const counts = useMemo(() => channelCounts(entries ?? []), [entries]);
  const [find, setFind] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [page, setPage] = useState<'lists' | 'filters'>('lists');
  const active = filterCount(q);
  const tags = useMemo(() => tagCounts(state.notes), [state.notes]);

  const needle = normalizeText(find);
  const matching = needle ? counts.filter((c) => normalizeText(channelLabel(c.channel)).includes(needle)) : counts;
  // the top channels, plus any checked one that isn't among them
  const shown = showAll ? matching : [...matching.slice(0, TOP_CHANNELS), ...matching.slice(TOP_CHANNELS).filter((c) => q.channels.includes(c.channel))];
  const toggleChannel = (channel: string) =>
    set({ channels: q.channels.includes(channel) ? q.channels.filter((c) => c !== channel) : [...q.channels, channel] });

  const custom = q.duration !== null && typeof q.duration === 'object' ? q.duration : null;
  const setCustom = (patch: Partial<{ minSec: number; maxSec: number }>) => set({ duration: { minSec: 0, maxSec: 3600, ...custom, ...patch } });

  return (
    <div className={classes.sidebar}>
      <SegmentedControl
        fullWidth
        size="xs"
        aria-label="Side panel page"
        value={page}
        onChange={(v) => setPage(v as 'lists' | 'filters')}
        data={[
          { value: 'lists', label: 'Lists' },
          {
            value: 'filters',
            label: (
              <span className={classes.pageLabel}>
                Filters
                {active > 0 && (
                  <Badge size="xs" circle variant="filled" aria-label={`${active} on`}>
                    {active}
                  </Badge>
                )}
              </span>
            ),
          },
        ]}
      />
      {page === 'lists' ? (
        <>
          <NavLink
            component="button"
            active={src.kind === 'home'}
            label="Home"
            leftSection={<IconHome size={16} />}
            style={{ borderRadius: 8 }}
            onClick={() => void controller.openSource({ kind: 'home' })}
          />
          <NavLink
            component="button"
            active={src.kind === 'wl'}
            label="Watch Later"
            leftSection={<IconClock size={16} />}
            rightSection={<Text size="xs">{fmt(state.list?.totalCount ?? 0)}</Text>}
            style={{ borderRadius: 8 }}
            onClick={() => void controller.openSource({ kind: 'wl' })}
          />

          {state.listsEnabled && <ListsSection controller={controller} state={state} />}
          {state.listsEnabled && <ArchiveItem controller={controller} state={state} />}
        </>
      ) : (
        <>
          <div>
            <div className={classes.heading}>
              <span>Filters</span>
              {isFiltered(q) && (
                <Button variant="subtle" size="compact-xs" onClick={() => set(NO_FILTERS)}>
                  Clear
                </Button>
              )}
            </div>
            <div className={classes.group}>
              <TextInput
                size="xs"
                placeholder="Find a channel"
                aria-label="Find a channel"
                leftSection={<IconSearch size={14} />}
                value={find}
                onChange={(e) => setFind(e.currentTarget.value)}
              />
              <ScrollArea.Autosize mah={showAll ? 320 : undefined} type="scroll" scrollbarSize={6}>
                {shown.map(({ channel, count }) => (
                  <div key={channel || '(none)'} className={classes.channel} data-checked={String(q.channels.includes(channel))}>
                    <Checkbox size="xs" label={channelLabel(channel)} checked={q.channels.includes(channel)} onChange={() => toggleChannel(channel)} />
                    <span className={classes.count}>{fmt(count)}</span>
                  </div>
                ))}
              </ScrollArea.Autosize>
              {matching.length > TOP_CHANNELS && (
                <Button variant="subtle" size="compact-xs" color="gray" onClick={() => setShowAll((s) => !s)} style={{ alignSelf: 'flex-start' }}>
                  {showAll ? 'Show fewer' : `Show all ${fmt(matching.length)} channels`}
                </Button>
              )}
            </div>
          </div>

          <div className={classes.group}>
            <div className={classes.heading} style={{ marginBottom: 0 }}>
              <span>Length</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {LENGTHS.map(([key, label]) => (
                <Chip key={key} size="xs" checked={q.duration === key} onChange={(on) => set({ duration: on ? key : null })}>
                  {label}
                </Chip>
              ))}
              <Chip size="xs" checked={custom !== null} onChange={(on) => set({ duration: on ? { minSec: 0, maxSec: 3600 } : null })}>
                Custom
              </Chip>
            </div>
            {custom !== null && (
              <div className={classes.range}>
                <NumberInput
                  size="xs"
                  label="Minimum minutes"
                  min={0}
                  value={Math.round(custom.minSec / 60)}
                  onChange={(v) => setCustom({ minSec: Number(v || 0) * 60 })}
                />
                <NumberInput
                  size="xs"
                  label="Maximum minutes"
                  min={0}
                  value={Math.round(custom.maxSec / 60)}
                  onChange={(v) => setCustom({ maxSec: Number(v || 0) * 60 })}
                />
              </div>
            )}
          </div>

          <div className={classes.group}>
            {src.kind === 'wl' && (
              <NumberInput
                size="xs"
                label="Only the oldest"
                description="in YouTube order"
                placeholder="All"
                min={1}
                value={q.oldestN ?? ''}
                onChange={(v) => set({ oldestN: v === '' ? null : Math.max(1, Number(v)) })}
              />
            )}
            <Switch size="sm" label="Only unavailable videos" checked={q.unavailableOnly} onChange={(e) => set({ unavailableOnly: e.currentTarget.checked })} />
          </div>

          {tags.length > 0 && (
            <div className={classes.group}>
              <div className={classes.heading} style={{ marginBottom: 0 }}>
                <span>Tags</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {tags.map(({ tag, count }) => (
                  <Chip
                    key={tag}
                    size="xs"
                    checked={q.tags.includes(tag)}
                    onChange={(on) => set({ tags: on ? [...q.tags, tag] : q.tags.filter((t) => t !== tag) })}
                  >
                    {`#${tag} ${fmt(count)}`}
                  </Chip>
                ))}
              </div>
            </div>
          )}

          <div className={classes.group}>
            <div className={classes.heading} style={{ marginBottom: 0 }}>
              <span>Watched</span>
            </div>
            <SegmentedControl
              size="xs"
              aria-label="Watched videos"
              value={q.watched}
              onChange={(v) => set({ watched: v as ViewQuery['watched'] })}
              data={[
                { value: 'all', label: 'All' },
                { value: 'hide', label: 'Unwatched' },
                { value: 'only', label: 'Watched' },
              ]}
            />
          </div>
        </>
      )}
    </div>
  );
}
