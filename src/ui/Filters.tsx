import { useMemo, useState, type RefObject } from 'react';
import type { AppState, Controller } from '../app/controller';
import { channelCounts, isFiltered, normalizeText, type DurationPreset, type SortKey, type ViewQuery } from '../view/query';
import { fmt } from '../manager/format';

const DURATIONS: Array<[string, string]> = [
  ['', 'Any length'],
  ['shorts', 'Shorts'],
  ['under20', 'Under 20 min'],
  ['20to60', '20–60 min'],
  ['over1h', 'Over 1 hour'],
  ['over2h', 'Over 2 hours'],
  ['custom', 'Custom…'],
];

const SORTS: Array<[SortKey, string]> = [
  ['youtube', 'YouTube order'],
  ['custom', 'Custom order'],
  ['title', 'Title'],
  ['channel', 'Channel'],
  ['duration', 'Duration'],
  ['published', 'Published'],
];

export function Filters({ controller, state, matching, searchRef }: {
  controller: Controller;
  state: AppState;
  matching: number;
  searchRef: RefObject<HTMLInputElement | null>;
}) {
  const q = state.query;
  const set = (patch: Partial<ViewQuery>) => controller.setQuery(patch);
  const [channelsOpen, setChannelsOpen] = useState(false);
  const [channelSearch, setChannelSearch] = useState('');
  const counts = useMemo(() => channelCounts(state.list?.entries ?? []), [state.list]);
  const shownChannels = useMemo(() => {
    const needle = normalizeText(channelSearch);
    return (needle === '' ? counts : counts.filter((c) => normalizeText(c.channel).includes(needle))).slice(0, 300);
  }, [counts, channelSearch]);
  const custom = q.duration !== null && typeof q.duration === 'object';
  const durationValue = q.duration === null ? '' : custom ? 'custom' : (q.duration as string);

  return (
    <div className="filters" style={{ position: 'relative' }}>
      <input
        ref={searchRef}
        type="search"
        placeholder="Search titles and channels"
        value={q.search}
        onChange={(e) => set({ search: e.target.value })}
      />
      <button type="button" onClick={() => setChannelsOpen((o) => !o)}>
        Channels{q.channels.length > 0 ? ` (${q.channels.length})` : ''}
      </button>
      {channelsOpen && (
        <div className="popover" style={{ top: 48, left: 300 }}>
          <input
            type="search"
            placeholder="Find a channel"
            value={channelSearch}
            onChange={(e) => setChannelSearch(e.target.value)}
            style={{ width: '100%', marginBottom: 6 }}
          />
          {shownChannels.map(({ channel, count }) => {
            const on = q.channels.includes(channel);
            return (
              <label key={channel || '(none)'} className="opt">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => set({ channels: on ? q.channels.filter((c) => c !== channel) : [...q.channels, channel] })}
                />
                <span>{channel || '(no channel)'}</span>
                <span className="n">{fmt(count)}</span>
              </label>
            );
          })}
        </div>
      )}
      <select
        aria-label="Length"
        value={durationValue}
        onChange={(e) => {
          const v = e.target.value;
          if (v === '') set({ duration: null });
          else if (v === 'custom') set({ duration: { minSec: 0, maxSec: 3600 } });
          else set({ duration: v as DurationPreset });
        }}
      >
        {DURATIONS.map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
      {custom && typeof q.duration === 'object' && q.duration !== null && (
        <>
          <input
            type="number"
            aria-label="Minimum minutes"
            min={0}
            value={Math.round(q.duration.minSec / 60)}
            onChange={(e) => set({ duration: { ...(q.duration as { minSec: number; maxSec: number }), minSec: Number(e.target.value) * 60 } })}
          />
          –
          <input
            type="number"
            aria-label="Maximum minutes"
            min={0}
            value={Math.round(q.duration.maxSec / 60)}
            onChange={(e) => set({ duration: { ...(q.duration as { minSec: number; maxSec: number }), maxSec: Number(e.target.value) * 60 } })}
          />
          min
        </>
      )}
      <label>
        Oldest
        <input
          type="number"
          min={1}
          placeholder="N"
          aria-label="Oldest N"
          value={q.oldestN ?? ''}
          onChange={(e) => set({ oldestN: e.target.value === '' ? null : Math.max(1, Number(e.target.value)) })}
        />
      </label>
      <label>
        <input type="checkbox" checked={q.unavailableOnly} onChange={(e) => set({ unavailableOnly: e.target.checked })} />
        Unavailable only
      </label>
      <select aria-label="Sort" value={q.sort} onChange={(e) => set({ sort: e.target.value as SortKey })}>
        {SORTS.map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
      <button type="button" aria-label="Reverse sort" onClick={() => set({ desc: !q.desc })}>
        {q.desc ? '↓' : '↑'}
      </button>
      {isFiltered(q) && (
        <>
          <span className="matching">{fmt(matching)} matching</span>
          <button type="button" className="primary" onClick={() => controller.selectAllMatching()} disabled={matching === 0}>
            Select all {fmt(matching)} matching
          </button>
          <button
            type="button"
            onClick={() => set({ search: '', channels: [], duration: null, oldestN: null, unavailableOnly: false })}
          >
            Clear filters
          </button>
        </>
      )}
    </div>
  );
}
