import { Anchor, Badge, Checkbox } from '@mantine/core';
import { IconGripVertical } from '@tabler/icons-react';
import { memo } from 'react';
import type { Entry } from '../youtube/types';
import { formatDuration, thumbFor, watchUrl } from './format';
import classes from './VideoRow.module.css';

export interface VideoRowProps {
  entry: Entry;
  top: number;
  selected: boolean;
  pending: boolean;
  isNew: boolean;
  focused: boolean;
  canReorder: boolean;
  dropBefore: boolean;
  onCheck: (entryId: string, shiftKey: boolean) => void;
}

export const VideoRow = memo(function VideoRow({ entry: e, top, selected, pending, isNew, focused, canReorder, dropBefore, onCheck }: VideoRowProps) {
  return (
    <div
      className={classes.row}
      style={{ transform: `translateY(${top}px)` }}
      data-row
      data-entry-id={e.entryId}
      data-video-id={e.videoId}
      data-selected={selected}
      data-focused={focused}
      data-pending={pending}
      data-drop-before={dropBefore}
    >
      {canReorder ? (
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
          {isNew && (
            <Badge size="xs" variant="light">
              New
            </Badge>
          )}
          {pending && (
            <Badge size="xs" variant="light" color="gray">
              Removing…
            </Badge>
          )}
        </div>
      </div>
      <span className={classes.num}>{formatDuration(e.durationSec)}</span>
      <span className={classes.num} title={e.publishedText ?? undefined}>
        {e.publishedText ?? ''}
      </span>
      <span className={classes.num}>{e.progressPct !== null ? `${e.progressPct}%` : ''}</span>
    </div>
  );
});
