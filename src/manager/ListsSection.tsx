// "My lists" in the sidebar: the user's lists (YouTube playlists made or imported here) as a tree
// of lists and sublists, and drafts. Drag videos onto a list to add them; drag a list onto another
// to put it inside (or onto a list's top edge to place it before that list).
import { ActionIcon, Button, Menu, NavLink, Text, TextInput, Tooltip, UnstyledButton } from '@mantine/core';
import { IconCheck, IconChevronDown, IconChevronRight, IconDots, IconDownload, IconPlus, IconRefresh, IconSortAscending, IconSortDescending } from '@tabler/icons-react';
import { useMemo, useState, type DragEvent } from 'react';
import { archiveListOf, type AppState, type Controller, type ListTarget } from '../app/controller';
import type { ListDraft, Operation } from '../app/types';
import { treeRows, type ListSort } from '../lists/tree';
import { ROW_DRAG_TYPE } from './dnd';
import { fmt } from './format';
import { ImportListsModal } from './ImportListsModal';
import classes from './Sidebar.module.css';
import { listColor } from './theme';

const PENDING = { renaming: 'Renaming…', deleting: 'Deleting…' } as const;
const isActive = (op: Operation | undefined) => op !== undefined && (op.status === 'queued' || op.status === 'running' || op.status === 'paused');
/** List drags carry the list's id. */
export const LIST_DRAG_TYPE = 'application/x-wlm-list';
const SORTS: Array<[ListSort, string]> = [
  ['created', 'Date created'],
  ['name', 'Name'],
  ['count', 'Number of videos'],
  ['custom', 'Custom (drag lists)'],
];

/** Videos dragged from the grid or the list. */
function draggedIds(e: DragEvent<HTMLElement>): string[] {
  try {
    const ids: unknown = JSON.parse(e.dataTransfer.getData(ROW_DRAG_TYPE));
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const has = (e: DragEvent<HTMLElement>, type: string) => Array.from(e.dataTransfer.types).includes(type);

export function ListsSection({ controller, state }: { controller: Controller; state: AppState }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<{ key: string; where: 'in' | 'before' } | null>(null);
  const [importing, setImporting] = useState(false);
  const src = state.source;
  const layout = state.listLayout;
  // the archive sits at the bottom of the side panel, not among the lists
  const archive = archiveListOf(state);
  const rows = useMemo(() => treeRows(state.lists.filter((l) => l.id !== archive?.id), layout), [state.lists, layout, archive?.id]);

  const stopNaming = () => {
    setNaming(false);
    setName('');
    setError(null);
  };
  const create = () => {
    const r = controller.createDraft(name);
    if ('error' in r) setError(r.error);
    else stopNaming();
  };

  const dropProps = (key: string, target: ListTarget, isList: boolean) => ({
    'data-drop': dropOn?.key === key ? dropOn.where : undefined,
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (has(e, ROW_DRAG_TYPE)) {
        e.preventDefault();
        setDropOn({ key, where: 'in' });
      } else if (isList && has(e, LIST_DRAG_TYPE)) {
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        setDropOn({ key, where: e.clientY - r.top < r.height * 0.3 ? 'before' : 'in' });
      }
    },
    onDragLeave: () => setDropOn(null),
    onDrop: (e: DragEvent<HTMLElement>) => {
      const where = dropOn?.where ?? 'in';
      setDropOn(null);
      const listId = e.dataTransfer.getData(LIST_DRAG_TYPE);
      if (isList && listId) {
        e.preventDefault();
        e.stopPropagation();
        if (listId === key) return;
        if (where === 'before') controller.placeListBefore(listId, key);
        else controller.nestList(listId, key);
        return;
      }
      const ids = draggedIds(e);
      if (ids.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      // dragged out of Watch Later: a move (removed from Watch Later once the list has them)
      void controller.addToLists(ids, [target], { removeFromWatchLater: state.source.kind === 'wl' && state.settings.dragMoves });
    },
  });

  const draftNote = (d: ListDraft) => {
    if (d.creatingOpId === undefined) return 'Empty';
    const op = state.operations.find((o) => o.id === d.creatingOpId);
    return isActive(op) ? 'Creating…' : 'Not created — see Activity';
  };

  return (
    <div>
      <div
        className={classes.heading}
        data-drop={dropOn?.key === '(top)' ? 'in' : undefined}
        onDragOver={(e) => {
          if (!has(e, LIST_DRAG_TYPE)) return;
          e.preventDefault();
          setDropOn({ key: '(top)', where: 'in' });
        }}
        onDragLeave={() => setDropOn(null)}
        onDrop={(e) => {
          const listId = e.dataTransfer.getData(LIST_DRAG_TYPE);
          setDropOn(null);
          if (!listId) return;
          e.preventDefault();
          controller.nestList(listId, null);
        }}
        title="Drop a list here to take it out of its parent"
      >
        <span>My lists</span>
        <Menu position="bottom-end" closeOnItemClick={false}>
          <Menu.Target>
            <Tooltip label="Lists menu">
              <ActionIcon variant="subtle" color="gray" size="sm" aria-label="Lists menu">
                <IconDots size={16} />
              </ActionIcon>
            </Tooltip>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Label>Sort lists by</Menu.Label>
            {SORTS.map(([key, label]) => (
              <Menu.Item
                key={key}
                leftSection={layout.sort === key ? <IconCheck size={14} /> : <span style={{ width: 14 }} />}
                onClick={() => controller.setListSort(key, layout.sort === key ? layout.desc : false)}
              >
                {label}
              </Menu.Item>
            ))}
            <Menu.Item
              leftSection={layout.desc ? <IconSortDescending size={14} /> : <IconSortAscending size={14} />}
              onClick={() => controller.setListSort(layout.sort, !layout.desc)}
            >
              {layout.desc ? 'Reversed' : 'Reverse order'}
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item leftSection={<IconDownload size={14} />} closeMenuOnClick onClick={() => setImporting(true)}>
              Import playlists from YouTube…
            </Menu.Item>
            <Menu.Item leftSection={<IconRefresh size={14} />} closeMenuOnClick onClick={() => void controller.refreshLists()}>
              Refresh lists
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
      <div className={classes.lists}>
        {rows.map(({ list: l, index, depth, childCount, collapsed }) => (
          <div key={l.id} className={classes.treeRow} style={{ paddingLeft: depth * 14 }}>
            {childCount > 0 ? (
              <UnstyledButton
                className={classes.chevron}
                aria-label={collapsed ? `Show sublists of ${l.title}` : `Hide sublists of ${l.title}`}
                aria-expanded={!collapsed}
                onClick={() => controller.toggleCollapsed(l.id)}
              >
                {collapsed ? <IconChevronRight size={14} /> : <IconChevronDown size={14} />}
              </UnstyledButton>
            ) : (
              <span className={classes.chevron} />
            )}
            <NavLink
              component="button"
              className={classes.listItem}
              active={src.kind === 'list' && src.id === l.id}
              label={l.title}
              title={l.title}
              description={l.pending ? PENDING[l.pending] : collapsed ? `${fmt(childCount)} sublist${childCount === 1 ? '' : 's'}` : undefined}
              leftSection={<span className={classes.swatch} style={{ background: listColor(index) }} />}
              rightSection={<Text size="xs">{l.count === null ? '' : fmt(l.count)}</Text>}
              onClick={() => void controller.openSource({ kind: 'list', id: l.id })}
              draggable
              onDragStart={(e: DragEvent<HTMLElement>) => {
                e.dataTransfer.setData(LIST_DRAG_TYPE, l.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              {...dropProps(l.id, { listId: l.id }, true)}
            />
          </div>
        ))}
        {state.drafts.map((d) => (
          <NavLink
            key={d.id}
            component="button"
            className={classes.listItem}
            active={src.kind === 'draft' && src.id === d.id}
            label={<span className={classes.draft}>{d.name}</span>}
            description={draftNote(d)}
            leftSection={<span className={classes.swatch} style={{ border: '1px dashed var(--wlm-text3)' }} />}
            onClick={() => void controller.openSource({ kind: 'draft', id: d.id })}
            {...(d.creatingOpId === undefined ? dropProps(d.id, { draftId: d.id }, false) : {})}
          />
        ))}
        {naming ? (
          <TextInput
            size="xs"
            autoFocus
            aria-label="New list name"
            placeholder="List name"
            value={name}
            error={error}
            onChange={(e) => {
              setName(e.currentTarget.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') create();
              else if (e.key === 'Escape') stopNaming();
            }}
            onBlur={() => name.trim() === '' && stopNaming()}
          />
        ) : (
          <Button variant="subtle" color="gray" size="compact-sm" leftSection={<IconPlus size={14} />} onClick={() => setNaming(true)} style={{ alignSelf: 'flex-start' }}>
            New list
          </Button>
        )}
      </div>
      <ImportListsModal opened={importing} onClose={() => setImporting(false)} controller={controller} />
    </div>
  );
}
