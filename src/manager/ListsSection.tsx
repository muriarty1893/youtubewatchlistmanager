// "My lists" in the sidebar: the user's lists (private YouTube playlists made here) and drafts.
import { ActionIcon, Button, Menu, NavLink, Text, TextInput, Tooltip } from '@mantine/core';
import { IconDots, IconPlus, IconRefresh } from '@tabler/icons-react';
import { useState, type DragEvent } from 'react';
import type { AppState, Controller, ListTarget } from '../app/controller';
import type { ListDraft, Operation } from '../app/types';
import { ROW_DRAG_TYPE } from './dnd';
import { fmt } from './format';
import classes from './Sidebar.module.css';
import { listColor } from './theme';

const PENDING = { renaming: 'Renaming…', deleting: 'Deleting…' } as const;
const isActive = (op: Operation | undefined) => op !== undefined && (op.status === 'queued' || op.status === 'running' || op.status === 'paused');

/** Videos dragged from the grid or the list. */
function draggedIds(e: DragEvent<HTMLElement>): string[] {
  try {
    const ids: unknown = JSON.parse(e.dataTransfer.getData(ROW_DRAG_TYPE));
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function ListsSection({ controller, state }: { controller: Controller; state: AppState }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const src = state.source;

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

  const dropProps = (key: string, target: ListTarget) => ({
    'data-drop': dropOn === key,
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!Array.from(e.dataTransfer.types).includes(ROW_DRAG_TYPE)) return;
      e.preventDefault();
      setDropOn(key);
    },
    onDragLeave: () => setDropOn(null),
    onDrop: (e: DragEvent<HTMLElement>) => {
      const ids = draggedIds(e);
      setDropOn(null);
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
      <div className={classes.heading}>
        <span>My lists</span>
        <Menu position="bottom-end">
          <Menu.Target>
            <Tooltip label="Lists menu">
              <ActionIcon variant="subtle" color="gray" size="sm" aria-label="Lists menu">
                <IconDots size={16} />
              </ActionIcon>
            </Tooltip>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<IconRefresh size={14} />} onClick={() => void controller.refreshLists()}>
              Refresh lists
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
      <div className={classes.lists}>
        {state.lists.map((l, i) => (
          <NavLink
            key={l.id}
            component="button"
            className={classes.listItem}
            active={src.kind === 'list' && src.id === l.id}
            label={l.title}
            description={l.pending ? PENDING[l.pending] : undefined}
            leftSection={<span className={classes.swatch} style={{ background: listColor(i) }} />}
            rightSection={<Text size="xs">{l.count === null ? '' : fmt(l.count)}</Text>}
            onClick={() => void controller.openSource({ kind: 'list', id: l.id })}
            {...dropProps(l.id, { listId: l.id })}
          />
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
            {...(d.creatingOpId === undefined ? dropProps(d.id, { draftId: d.id }) : {})}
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
    </div>
  );
}
