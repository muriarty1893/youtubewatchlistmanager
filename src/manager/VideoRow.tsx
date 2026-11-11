import { Anchor, Badge, Checkbox } from '@mantine/core';
import { IconGripVertical } from '@tabler/icons-react';
import { memo } from 'react';
import type { Row } from '../app/types';
import { formatDuration, thumbFor, watchUrl } from './format';
import type { ListMark } from './listMarks';
import { DupBadge } from './DupBadge';
import { NoteChips } from './NoteChips';
import type { VideoNote } from '../view/query';
import { ListMarks } from './ListMarks';
import type { RowPending } from './VideoCard';
import classes from './VideoRow.module.css';
import { VideoActions, type RowActions } from './VideoActions';

export interface VideoRowProps {
  entry: Row;
  top: number;
  selected: boolean;
  pending: RowPending;
  marks: ListMark[];
  isNew: boolean;
  focused: boolean;
  canReorder: boolean;
  dropBefore: boolean;
  watched?: boolean;
  actions?: RowActions | undefined;
  /** where the video is, when it is in more than one place */
  places?: string[] | undefined;
  note?: VideoNote | undefined;
  onCheck: (entryId: string, shiftKey: boolean) => void;
}

export const VideoRow = memo(function VideoRow({ entry: e, top, selected, pending, marks, isNew, focused, canReorder, dropBefore, watched = false, actions, places, note, onCheck }: VideoRowProps) {
  return (
    <div
      className={classes.row}
      style={{ transform: `translateY(${top}px)` }}
      data-row
      data-entry-id={e.entryId}
      data-video-id={e.videoId}
      data-selected={selected}
      data-focused={focused}
      data-pending={pending !== null}
      data-drop-before={dropBefore}
      data-watched={watched}
    >
      {canReorder && !e.adding ? (
        <span className={classes.handle} draggable data-handle aria-label="Drag to reorder" title="Drag to reorder">
          <IconGripVertical size={14} />
        </span>
      ) : (
        <span className={classes.noHandle} />
      )}
      <Checkbox size="sm" aria-label={`Select ${e.title}`} checked={selected} onChange={() => {}} onClick={(ev) => onCheck(e.entryId, ev.shiftKey)} />
      <div className={classes.thumb}>
        {e.available && <img src={thumbFor(e.videoId, e.thumbnailUrl)} loading="lazy" alt="" draggable={false} />}
        {e.progressPct !== null && <span className={classes.progress} style={{ width: `${e.progressPct}%` }} />}
      </div>
      <div className={classes.text}>
        <Anchor href={watchUrl(e.videoId)} target="_blank" rel="noreferrer" className={classes.title} title={e.title} underline="hover" draggable={false}>
          {e.title}
        </Anchor>
        <div className={classes.meta} title={e.channelName ?? undefined} data-meta>
          <span className={classes.channel}>{e.channelName ?? '—'}</span>
          {!e.available && (
            <Badge size="xs" variant="light" color="yellow">
              Unavailable
            </Badge>
          )}
          {watched && (
            <Badge size="xs" variant="light" color="teal">
              Watched
            </Badge>
          )}
          {isNew && (
            <Badge size="xs" variant="light">
              New
            </Badge>
          )}
          {pending !== null && (
            <Badge size="xs" variant="light" color="gray">
              {pending === 'adding' ? 'Adding…' : 'Removing…'}
            </Badge>
          )}
          <ListMarks marks={marks} />
          {places && <DupBadge places={places} />}
          <NoteChips note={note} onOpen={actions ? () => actions.onNote(e.videoId) : undefined} />
        </div>
      </div>
      <span className={classes.num}>{formatDuration(e.durationSec)}</span>
      <span className={classes.num} title={e.publishedText ?? undefined}>
        {e.publishedText ?? ''}
      </span>
      <span className={classes.num}>{e.progressPct !== null ? `${e.progressPct}%` : ''}</span>
      {actions && !e.adding ? <VideoActions actions={actions} videoId={e.videoId} entryId={e.entryId} title={e.title} watched={watched} /> : <span />}
    </div>
  );
});
