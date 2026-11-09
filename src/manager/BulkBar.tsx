import { ActionBar, Button, Text } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconTrash } from '@tabler/icons-react';
import { fmt } from './format';

export interface BulkBarProps {
  count: number;
  matching: number;
  /** every matching video is already selected */
  allMatchingSelected: boolean;
  onSelectAll: () => void;
  onRemove: () => void;
  onMoveTop: () => void;
  onMoveBottom: () => void;
  onClear: () => void;
}

export function BulkBar({ count, matching, allMatchingSelected, onSelectAll, onRemove, onMoveTop, onMoveBottom, onClear }: BulkBarProps) {
  return (
    <ActionBar opened={count > 0} aria-label="Selection" shadow="xl" radius="lg">
      <Text fw={700} px="xs" style={{ whiteSpace: 'nowrap' }}>{`${fmt(count)} selected`}</Text>
      {!allMatchingSelected && (
        <Button variant="subtle" color="gray" onClick={onSelectAll}>
          {`Select all ${fmt(matching)} matching`}
        </Button>
      )}
      <ActionBar.Divider />
      <Button variant="subtle" color="gray" leftSection={<IconArrowUp size={15} />} onClick={onMoveTop}>
        Move to top
      </Button>
      <Button variant="subtle" color="gray" leftSection={<IconArrowDown size={15} />} onClick={onMoveBottom}>
        Move to bottom
      </Button>
      <Button color="red" leftSection={<IconTrash size={15} />} onClick={onRemove}>
        {`Remove ${fmt(count)}`}
      </Button>
      <ActionBar.CloseButton aria-label="Clear selection" onClick={onClear} />
    </ActionBar>
  );
}
