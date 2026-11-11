// The header of an open list or draft: its color, name, counts and its menu.
import { ActionIcon, Menu, Text, Title, Tooltip } from '@mantine/core';
import { IconDots, IconPencil, IconTrash } from '@tabler/icons-react';
import type { AppState } from '../app/controller';
import { fmt } from './format';
import classes from './ListHeader.module.css';
import { listColor } from './theme';

export interface ListHeaderProps {
  state: AppState;
  onRename: () => void;
  onDelete: () => void;
}

const videos = (n: number) => `${fmt(n)} video${n === 1 ? '' : 's'}`;

export function ListHeader({ state, onRename, onDelete }: ListHeaderProps) {
  const src = state.source;
  if (src.kind === 'wl') return null;
  const index = src.kind === 'list' ? state.lists.findIndex((l) => l.id === src.id) : -1;
  const list = index >= 0 ? state.lists[index] : undefined;
  const draft = src.kind === 'draft' ? state.drafts.find((d) => d.id === src.id) : undefined;
  if (list === undefined && draft === undefined) return null;

  let detail: string;
  if (draft !== undefined) detail = 'Empty — add videos to create it on YouTube';
  else {
    const data = state.listData[list!.id];
    if (data === undefined) detail = state.listLoading === list!.id ? 'Loading…' : list!.count === null ? '' : videos(list!.count);
    else {
      const inWl = new Set((state.list?.entries ?? []).map((e) => e.videoId));
      const outside = data.entries.filter((e) => !inWl.has(e.videoId)).length;
      detail = `${videos(data.totalCount)} · ${fmt(outside)} not in Watch Later`;
    }
  }

  return (
    <div className={classes.header}>
      <span className={classes.swatch} style={draft ? { border: '1px dashed var(--wlm-text3)' } : { background: listColor(index) }} />
      <div className={classes.text}>
        <Title order={2} className={classes.name} fs={draft ? 'italic' : undefined}>
          {list?.title ?? draft!.name}
        </Title>
        <Text size="sm" c="dimmed">
          {list?.pending === 'renaming' ? `${detail} · Renaming…` : list?.pending === 'deleting' ? `${detail} · Deleting…` : detail}
        </Text>
      </div>
      <Menu position="bottom-end">
        <Menu.Target>
          <Tooltip label="List menu">
            <ActionIcon variant="subtle" color="gray" aria-label="List menu">
              <IconDots size={18} />
            </ActionIcon>
          </Tooltip>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item leftSection={<IconPencil size={14} />} onClick={onRename} disabled={list?.pending === 'deleting'}>
            Rename…
          </Menu.Item>
          <Menu.Item leftSection={<IconTrash size={14} />} color="red" onClick={onDelete} disabled={list?.pending === 'deleting'}>
            {draft ? 'Delete draft' : 'Delete list…'}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </div>
  );
}
