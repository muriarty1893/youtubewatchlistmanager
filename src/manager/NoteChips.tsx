// A video's tags and a note icon (its text in the tooltip); clicking opens the editor.
import { Badge, Tooltip, UnstyledButton } from '@mantine/core';
import { IconNote } from '@tabler/icons-react';
import type { VideoNote } from '../view/query';
import classes from './VideoActions.module.css';

const SHOWN = 2;

export function NoteChips({ note, onOpen }: { note: VideoNote | undefined; onOpen?: (() => void) | undefined }) {
  if (note === undefined) return null;
  const tags = note.tags ?? [];
  return (
    <>
      {note.text && (
        <Tooltip label={<span style={{ whiteSpace: 'pre-wrap' }}>{note.text}</span>} multiline maw={320} openDelay={150}>
          <UnstyledButton className={classes.note} aria-label={`Note: ${note.text}`} onClick={onOpen}>
            <IconNote size={14} />
          </UnstyledButton>
        </Tooltip>
      )}
      {tags.slice(0, SHOWN).map((t) => (
        <Badge key={t} size="xs" variant="outline" color="gray" className={classes.tag} onClick={onOpen}>
          {`#${t}`}
        </Badge>
      ))}
      {tags.length > SHOWN && (
        <Tooltip label={tags.slice(SHOWN).map((t) => `#${t}`).join(' ')}>
          <Badge size="xs" variant="outline" color="gray" className={classes.tag} onClick={onOpen}>
            {`+${tags.length - SHOWN}`}
          </Badge>
        </Tooltip>
      )}
    </>
  );
}
