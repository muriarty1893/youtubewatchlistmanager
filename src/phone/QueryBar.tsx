// Search, filter chips and sort for a video view.

import { Menu, Select, TextInput } from '@mantine/core';
import { IconArrowsSort, IconSearch } from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { channelCounts } from '../view/query';
import type { PhoneVideo } from '../phonelink/protocol';
import type { PhoneQuery } from './views';

const SORTS: Array<[PhoneQuery['sort'], string]> = [
  ['youtube', 'YouTube order'],
  ['title', 'Title'],
  ['channel', 'Channel'],
  ['duration', 'Length'],
  ['published', 'Published'],
];

export function QueryBar({ query, onChange, entries, placeholder, count }: { query: PhoneQuery; onChange(q: PhoneQuery): void; entries: PhoneVideo[]; placeholder: string; count: string }) {
  const [text, setText] = useState(query.search);
  useEffect(() => {
    if (text === query.search) return;
    const t = setTimeout(() => onChange({ ...query, search: text }), 150);
    return () => clearTimeout(t);
  }, [text, query, onChange]);
  const channels = useMemo(() => channelCounts(entries).slice(0, 50).filter((c) => c.channel !== '').map((c) => ({ value: c.channel, label: `${c.channel} (${c.count})` })), [entries]);
  const chip = (label: string, on: boolean, toggle: () => void) => (
    <button type="button" className={'p-chip' + (on ? ' p-on' : '')} aria-pressed={on} onClick={toggle}>
      {label}
    </button>
  );
  return (
    <div className="p-querybar">
      <TextInput className="p-search" size="md" placeholder={placeholder} aria-label="Search" leftSection={<IconSearch size={18} />} rightSection={<span className="p-search-count">{count}</span>} rightSectionWidth={count.length * 9 + 16} value={text} onChange={(e) => setText(e.currentTarget.value)} />
      {chip('Short', query.duration === 'short', () => onChange({ ...query, duration: query.duration === 'short' ? null : 'short' }))}
      {chip('Long', query.duration === 'long', () => onChange({ ...query, duration: query.duration === 'long' ? null : 'long' }))}
      {chip('Unwatched', query.unwatched, () => onChange({ ...query, unwatched: !query.unwatched }))}
      <Select className="p-channel" size="md" placeholder="Channel" data={channels} value={query.channel} onChange={(v) => onChange({ ...query, channel: v })} searchable clearable comboboxProps={{ withinPortal: true }} />
      <Menu position="bottom-end">
        <Menu.Target>
          <button type="button" className="p-chip" aria-label="Sort">
            <IconArrowsSort size={18} />
          </button>
        </Menu.Target>
        <Menu.Dropdown>
          {SORTS.map(([key, label]) => (
            <Menu.Item key={key} onClick={() => onChange({ ...query, sort: key, desc: query.sort === key ? !query.desc : false })}>
              {label}
              {query.sort === key ? (query.desc ? ' ↓' : ' ↑') : ''}
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
    </div>
  );
}
