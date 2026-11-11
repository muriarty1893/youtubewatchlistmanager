// The header of an open list or draft: its color, name, counts, where it sits (its parent and
// sublists) and its menu.
import { ActionIcon, Anchor, Button, Group, Menu, Text, Title, Tooltip } from '@mantine/core';
import { IconDots, IconEyeOff, IconFolderSymlink, IconPencil, IconPin, IconPinnedOff, IconTrash } from '@tabler/icons-react';
import type { AppState, Controller } from '../app/controller';
import { parentOf, treeRows } from '../lists/tree';
import { sumDuration, totalTime } from '../view/query';
import { fmt } from './format';
import classes from './ListHeader.module.css';
import { listColor } from './theme';

export interface ListHeaderProps {
  state: AppState;
  controller: Controller;
  onRename: () => void;
  onDelete: () => void;
  onMove: () => void;
}

const videos = (n: number) => `${fmt(n)} video${n === 1 ? '' : 's'}`;

export function ListHeader({ state, controller, onRename, onDelete, onMove }: ListHeaderProps) {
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
      const watched = data.entries.filter((e) => state.watched.has(e.videoId));
      const left = sumDuration(data.entries) - sumDuration(watched);
      detail = `${videos(data.totalCount)} · ${totalTime(sumDuration(data.entries))} total`;
      if (watched.length > 0) detail += ` · ${fmt(watched.length)} watched · ${totalTime(left)} left`;
    }
  }

  const ids = new Set(state.lists.map((l) => l.id));
  const parentId = list ? parentOf(state.listLayout, list.id, ids) : null;
  const parent = parentId !== null ? state.lists.find((l) => l.id === parentId) : undefined;
  const sublists = list
    ? treeRows(state.lists, { ...state.listLayout, collapsed: [] }).filter((r) => parentOf(state.listLayout, r.list.id, ids) === list.id)
    : [];
  const imported = list !== undefined && state.imported.includes(list.id);
  const open = (id: string) => void controller.openSource({ kind: 'list', id });

  return (
    <div className={classes.header}>
      <span className={classes.swatch} style={draft ? { border: '1px dashed var(--wlm-text3)' } : { background: listColor(index) }} />
      <div className={classes.text}>
        {parent && (
          <Anchor component="button" size="xs" c="dimmed" onClick={() => open(parent.id)}>
            {`in ${parent.title}`}
          </Anchor>
        )}
        <Title order={2} className={classes.name} fs={draft ? 'italic' : undefined}>
          {list?.title ?? draft!.name}
        </Title>
        <Text size="sm" c="dimmed">
          {list?.pending === 'renaming' ? `${detail} · Renaming…` : list?.pending === 'deleting' ? `${detail} · Deleting…` : detail}
        </Text>
        {sublists.length > 0 && (
          <Group gap={6} mt={6}>
            <Text size="xs" c="dimmed">
              Sublists:
            </Text>
            {sublists.map((r) => (
              <Button
                key={r.list.id}
                size="compact-xs"
                variant="light"
                color="gray"
                leftSection={<span className={classes.dot} style={{ background: listColor(r.index) }} />}
                onClick={() => open(r.list.id)}
              >
                {r.list.title}
              </Button>
            ))}
          </Group>
        )}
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
          {list && (
            <Menu.Item
              leftSection={state.listLayout.pinned.includes(list.id) ? <IconPinnedOff size={14} /> : <IconPin size={14} />}
              onClick={() => controller.togglePinned(list.id)}
            >
              {state.listLayout.pinned.includes(list.id) ? 'Unpin from Home' : 'Pin to Home'}
            </Menu.Item>
          )}
          {list && (
            <Menu.Item leftSection={<IconFolderSymlink size={14} />} onClick={onMove}>
              Move into another list…
            </Menu.Item>
          )}
          {imported && (
            <Menu.Item leftSection={<IconEyeOff size={14} />} onClick={() => controller.forgetList(list.id)}>
              Remove from manager (keep on YouTube)
            </Menu.Item>
          )}
          <Menu.Item leftSection={<IconTrash size={14} />} color="red" onClick={onDelete} disabled={list?.pending === 'deleting'}>
            {draft ? 'Delete draft' : 'Delete list…'}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </div>
  );
}
