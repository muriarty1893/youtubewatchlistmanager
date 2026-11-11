import { Anchor, Badge, Checkbox } from '@mantine/core';
import { memo } from 'react';
import type { Row } from '../app/types';
import { fmt, formatDuration, thumbFor, watchUrl } from './format';
import type { ListMark } from './listMarks';
import { DupBadge } from './DupBadge';
import { NoteChips } from './NoteChips';
import type { VideoNote } from '../view/query';
import { ListMarks } from './ListMarks';
import classes from './VideoCard.module.css';
import { VideoActions, type RowActions } from './VideoActions';

export type RowPending = 'adding' | 'removing' | null;

export interface VideoCardProps {
  entry: Row;
  selected: boolean;
  pending: RowPending;
  isNew: boolean;
  focused: boolean;
  /** the lists it is in */
  marks: ListMark[];
  /** a dragged video would land right before this one */
  dropBefore?: boolean;
  watched?: boolean;
  /** watched / copy link / remove buttons (absent: none) */
  actions?: RowActions | undefined;
  /** where the video is, when it is in more than one place */
  places?: string[] | undefined;
  note?: VideoNote | undefined;
  onCheck: (entryId: string, shiftKey: boolean) => void;
}

export const VideoCard = memo(function VideoCard({ entry: e, selected, pending, isNew, focused, marks, dropBefore = false, watched = false, actions, places, note, onCheck }: VideoCardProps) {
  const meta = `${e.channelName ?? '—'}${e.publishedText ? ` · ${e.publishedText}` : ''}`;
  return (
    <div
      className={classes.card}
      data-entry-id={e.entryId}
      data-video-id={e.videoId}
      data-selected={selected}
      data-focused={focused}
      data-pending={pending !== null}
      data-drop-before={dropBefore}
      data-watched={watched}
      draggable={!e.adding}
    >
      <div className={classes.thumb}>
        {e.available ? (
          <img src={thumbFor(e.videoId, e.thumbnailUrl)} loading="lazy" alt="" draggable={false} />
        ) : (
          <div className={classes.placeholder}>{e.title}</div>
        )}
        {e.durationSec !== null && <span className={classes.duration}>{formatDuration(e.durationSec)}</span>}
        {e.progressPct !== null && <span className={classes.progress} style={{ width: `${e.progressPct}%` }} />}
        <Checkbox
          className={classes.check}
          aria-label={`Select ${e.title}`}
          checked={selected}
          onChange={() => {}}
          onClick={(ev) => onCheck(e.entryId, ev.shiftKey)}
        />
      </div>
      <Anchor href={watchUrl(e.videoId)} target="_blank" rel="noreferrer" className={classes.title} title={e.title} lineClamp={2} underline="hover" draggable={false}>
        {e.title}
      </Anchor>
      <div className={classes.meta} title={meta} data-meta>
        {meta}
      </div>
      <div className={classes.chips}>
        <ListMarks marks={marks} />
        {places && <DupBadge places={places} />}
        <NoteChips note={note} onOpen={actions ? () => actions.onNote(e.videoId) : undefined} />
        {!e.available && (
          <>
            <Badge size="xs" variant="light" color="yellow">
              Unavailable
            </Badge>
            <span>{`#${fmt(e.position + 1)}`}</span>
          </>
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
        {actions && !e.adding && <VideoActions actions={actions} videoId={e.videoId} entryId={e.entryId} title={e.title} watched={watched} />}
      </div>
    </div>
  );
});
