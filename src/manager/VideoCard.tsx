import { Anchor, Badge, Checkbox } from '@mantine/core';
import { memo } from 'react';
import type { Entry } from '../youtube/types';
import { fmt, formatDuration, thumbFor, watchUrl } from './format';
import classes from './VideoCard.module.css';

export interface VideoCardProps {
  entry: Entry;
  selected: boolean;
  pending: boolean;
  isNew: boolean;
  focused: boolean;
  onCheck: (entryId: string, shiftKey: boolean) => void;
}

export const VideoCard = memo(function VideoCard({ entry: e, selected, pending, isNew, focused, onCheck }: VideoCardProps) {
  const meta = `${e.channelName ?? '—'}${e.publishedText ? ` · ${e.publishedText}` : ''}`;
  return (
    <div className={classes.card} data-entry-id={e.entryId} data-video-id={e.videoId} data-selected={selected} data-focused={focused} data-pending={pending}>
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
        {!e.available && (
          <>
            <Badge size="xs" variant="light" color="yellow">
              Unavailable
            </Badge>
            <span>{`#${fmt(e.position + 1)}`}</span>
          </>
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
  );
});
