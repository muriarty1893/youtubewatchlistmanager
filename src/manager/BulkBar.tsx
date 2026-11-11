import { ActionBar, Button, Text } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconClockMinus, IconClockPlus, IconEye, IconEyeOff, IconTrash } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { fmt } from './format';

export interface BulkBarProps {
  count: number;
  matching: number;
  /** every matching video is already selected */
  allMatchingSelected: boolean;
  /** what is open: Watch Later, or a list */
  mode?: 'wl' | 'list';
  /** list view: how many of the selected are in Watch Later */
  inWatchLater?: number;
  onSelectAll: () => void;
  /** Watch Later: remove from it; a list: remove from the list */
  onRemove: () => void;
  /** list view: remove the selected from Watch Later */
  onRemoveFromWatchLater?: () => void;
  /** list view: how many of the selected can be added to Watch Later, and doing it */
  addableToWatchLater?: number;
  onAddToWatchLater?: () => void;
  /** every selected video is marked watched (the button unmarks) */
  allWatched?: boolean;
  onMarkWatched?: () => void;
  onMoveTop: () => void;
  onMoveBottom: () => void;
  onClear: () => void;
  /** the Add to list menu with its button */
  addToList?: ReactNode;
}

export function BulkBar(p: BulkBarProps) {
  const { count, matching, allMatchingSelected, mode = 'wl', inWatchLater = 0 } = p;
  return (
    <ActionBar opened={count > 0} aria-label="Selection" shadow="xl" radius="lg">
      <Text fw={700} px="xs" style={{ whiteSpace: 'nowrap' }}>{`${fmt(count)} selected`}</Text>
      {!allMatchingSelected && (
        <Button variant="subtle" color="gray" onClick={p.onSelectAll}>
          {`Select all ${fmt(matching)} matching`}
        </Button>
      )}
      <ActionBar.Divider />
      {p.addToList}
      {p.onMarkWatched && (
        <Button variant="subtle" color="gray" leftSection={p.allWatched ? <IconEyeOff size={15} /> : <IconEye size={15} />} onClick={p.onMarkWatched}>
          {p.allWatched ? 'Mark not watched' : 'Mark watched'}
        </Button>
      )}
      <Button variant="subtle" color="gray" leftSection={<IconArrowUp size={15} />} onClick={p.onMoveTop}>
        Move to top
      </Button>
      <Button variant="subtle" color="gray" leftSection={<IconArrowDown size={15} />} onClick={p.onMoveBottom}>
        Move to bottom
      </Button>
      {mode === 'list' ? (
        <>
          {(p.addableToWatchLater ?? 0) > 0 && p.onAddToWatchLater && (
            <Button variant="subtle" color="gray" leftSection={<IconClockPlus size={15} />} onClick={p.onAddToWatchLater}>
              Add to Watch Later
            </Button>
          )}
          {inWatchLater > 0 && p.onRemoveFromWatchLater && (
            <Button variant="light" color="red" leftSection={<IconClockMinus size={15} />} onClick={p.onRemoveFromWatchLater}>
              {`Remove from Watch Later ${fmt(inWatchLater)}`}
            </Button>
          )}
          <Button color="red" leftSection={<IconTrash size={15} />} onClick={p.onRemove}>
            Remove from list
          </Button>
        </>
      ) : (
        <Button color="red" leftSection={<IconTrash size={15} />} onClick={p.onRemove}>
          {`Remove ${fmt(count)}`}
        </Button>
      )}
      <ActionBar.CloseButton aria-label="Clear selection" onClick={p.onClear} />
    </ActionBar>
  );
}
