// The small buttons under a video: watched, copy link, remove (from what is open).
import { ActionIcon, Tooltip } from '@mantine/core';
import { IconEye, IconEyeCheck, IconLink, IconTrash } from '@tabler/icons-react';
import classes from './VideoActions.module.css';

export interface RowActions {
  onWatched: (videoId: string) => void;
  onCopyLink: (videoId: string) => void;
  /** removes the entry from what is open */
  onDelete: (entryId: string) => void;
  /** "Watch Later" or the open list's name */
  deleteFrom: string;
  /** opens the note and tags editor */
  onNote: (videoId: string) => void;
}

export function VideoActions({ actions, videoId, entryId, title, watched }: { actions: RowActions; videoId: string; entryId: string; title: string; watched: boolean }) {
  return (
    <span className={classes.actions} data-actions>
      <Tooltip label={watched ? 'Watched — click to unmark (W)' : 'Mark as watched (W)'} openDelay={400}>
        <ActionIcon
          className={classes.btn}
          data-on={watched}
          variant={watched ? 'light' : 'subtle'}
          color={watched ? 'teal' : 'gray'}
          size="sm"
          aria-label={watched ? `Mark as not watched: ${title}` : `Mark as watched: ${title}`}
          aria-pressed={watched}
          onClick={() => actions.onWatched(videoId)}
        >
          {watched ? <IconEyeCheck size={15} /> : <IconEye size={15} />}
        </ActionIcon>
      </Tooltip>
      <Tooltip label="Copy link" openDelay={400}>
        <ActionIcon className={classes.btn} variant="subtle" color="gray" size="sm" aria-label={`Copy link: ${title}`} onClick={() => actions.onCopyLink(videoId)}>
          <IconLink size={15} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label={`Remove from ${actions.deleteFrom}`} openDelay={400}>
        <ActionIcon className={classes.btn} variant="subtle" color="red" size="sm" aria-label={`Remove from ${actions.deleteFrom}: ${title}`} onClick={() => actions.onDelete(entryId)}>
          <IconTrash size={15} />
        </ActionIcon>
      </Tooltip>
    </span>
  );
}
