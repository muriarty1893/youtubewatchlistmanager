// The right-click menu on videos: everything you can do to the clicked video, or to the
// selection when the clicked video is part of it.
import { Menu } from '@mantine/core';
import {
  IconArrowDown,
  IconArrowUp,
  IconBookmarkPlus,
  IconExternalLink,
  IconEye,
  IconEyeOff,
  IconLink,
  IconNote,
  IconPlaylistAdd,
  IconTags,
  IconTrash,
  IconTransfer,
} from '@tabler/icons-react';
import { archiveListOf, type AppState } from '../app/controller';
import type { Row } from '../app/types';
import { fmt } from './format';
import { listColor } from './theme';

export interface VideoMenuProps {
  /** where it opens and what it acts on; null: closed */
  at: { x: number; y: number; rows: Row[] } | null;
  state: AppState;
  onClose: () => void;
  onOpen: (r: Row) => void;
  onCopy: (rows: Row[]) => void;
  onWatched: (rows: Row[], on: boolean) => void;
  onNote: (rows: Row[]) => void;
  onAddToList: (rows: Row[], listId: string, move: boolean) => void;
  /** absent: bookmark lines aren't shown in this sort */
  onBookmark?: ((r: Row) => void) | undefined;
  /** absent: no order to move in */
  onMove?: ((rows: Row[], to: 'top' | 'bottom') => void) | undefined;
  onRemove: (rows: Row[]) => void;
  removeFrom: string;
}

export function VideoMenu(p: VideoMenuProps) {
  const rows = p.at?.rows ?? [];
  const one = rows.length === 1 ? rows[0]! : null;
  const n = rows.length;
  const allWatched = n > 0 && rows.every((r) => p.state.watched.has(r.videoId));
  const src = p.state.source;
  const archive = archiveListOf(p.state);
  const targets = p.state.lists
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => !(src.kind === 'list' && src.id === l.id) && l.id !== archive?.id);
  const some = (text: string) => (one ? text : `${text} (${fmt(n)})`);

  const listItems = (move: boolean) =>
    targets.map(({ l, i }) => (
      <Menu.Item key={l.id} leftSection={<span style={{ width: 10, height: 10, borderRadius: 3, background: listColor(i), display: 'inline-block' }} />} onClick={() => p.onAddToList(rows, l.id, move)}>
        {l.title}
      </Menu.Item>
    ));

  return (
    <Menu opened={p.at !== null} onChange={(o) => !o && p.onClose()} position="bottom-start" offset={2} withinPortal shadow="lg" width={270} closeOnItemClick>
      <Menu.Target>
        <div aria-hidden style={{ position: 'fixed', left: p.at?.x ?? 0, top: p.at?.y ?? 0, width: 1, height: 1, pointerEvents: 'none' }} />
      </Menu.Target>
      <Menu.Dropdown aria-label={one ? `Actions for ${one.title}` : `Actions for ${fmt(n)} videos`}>
        <Menu.Label>{one ? one.title : `${fmt(n)} selected videos`}</Menu.Label>
        {one && (
          <Menu.Item leftSection={<IconExternalLink size={15} />} onClick={() => p.onOpen(one)}>
            Open on YouTube
          </Menu.Item>
        )}
        <Menu.Item leftSection={<IconLink size={15} />} onClick={() => p.onCopy(rows)}>
          {one ? 'Copy link' : `Copy ${fmt(n)} links`}
        </Menu.Item>
        <Menu.Item leftSection={allWatched ? <IconEyeOff size={15} /> : <IconEye size={15} />} rightSection="W" onClick={() => p.onWatched(rows, !allWatched)}>
          {some(allWatched ? 'Mark as not watched' : 'Mark as watched')}
        </Menu.Item>
        <Menu.Item leftSection={one ? <IconNote size={15} /> : <IconTags size={15} />} rightSection="N" onClick={() => p.onNote(rows)}>
          {one ? 'Note and tags…' : `Tag ${fmt(n)} videos…`}
        </Menu.Item>
        {p.state.listsEnabled && targets.length > 0 && (
          <>
            <Menu.Divider />
            <Menu.Sub>
              <Menu.Sub.Target>
                <Menu.Sub.Item leftSection={<IconPlaylistAdd size={15} />}>{some('Add to list')}</Menu.Sub.Item>
              </Menu.Sub.Target>
              <Menu.Sub.Dropdown>{listItems(false)}</Menu.Sub.Dropdown>
            </Menu.Sub>
            {src.kind === 'wl' && (
              <Menu.Sub>
                <Menu.Sub.Target>
                  <Menu.Sub.Item leftSection={<IconTransfer size={15} />}>{some('Move to list')}</Menu.Sub.Item>
                </Menu.Sub.Target>
                <Menu.Sub.Dropdown>{listItems(true)}</Menu.Sub.Dropdown>
              </Menu.Sub>
            )}
          </>
        )}
        {(p.onMove || (one && p.onBookmark)) && <Menu.Divider />}
        {one && p.onBookmark && (
          <Menu.Item leftSection={<IconBookmarkPlus size={15} />} rightSection="B" onClick={() => p.onBookmark!(one)}>
            Add bookmark line above
          </Menu.Item>
        )}
        {p.onMove && (
          <>
            <Menu.Item leftSection={<IconArrowUp size={15} />} onClick={() => p.onMove!(rows, 'top')}>
              {some('Move to top')}
            </Menu.Item>
            <Menu.Item leftSection={<IconArrowDown size={15} />} onClick={() => p.onMove!(rows, 'bottom')}>
              {some('Move to bottom')}
            </Menu.Item>
          </>
        )}
        <Menu.Divider />
        <Menu.Item color="red" leftSection={<IconTrash size={15} />} rightSection="Del" onClick={() => p.onRemove(rows)}>
          {`Remove from ${p.removeFrom}${one ? '' : ` (${fmt(n)})`}`}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
