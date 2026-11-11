// Renaming and deleting a list (or renaming a draft).
import { Button, Group, Modal, Stack, Text, TextInput } from '@mantine/core';
import { useEffect, useState } from 'react';
import { fmt } from './format';

export interface RenameListModalProps {
  opened: boolean;
  current: string;
  /** an error text, or null when renamed */
  onRename: (name: string) => string | null;
  onClose: () => void;
}

export function RenameListModal({ opened, current, onRename, onClose }: RenameListModalProps) {
  const [name, setName] = useState(current);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (opened) {
      setName(current);
      setError(null);
    }
  }, [opened, current]);
  const save = () => {
    const e = onRename(name);
    if (e === null) onClose();
    else setError(e);
  };
  return (
    <Modal opened={opened} onClose={onClose} title="Rename list" centered radius="lg">
      <Stack gap="md">
        <TextInput
          label="Name"
          value={name}
          error={error}
          data-autofocus
          onChange={(e) => {
            setName(e.currentTarget.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') save();
          }}
        />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export interface DeleteListModalProps {
  opened: boolean;
  name: string;
  impact: { total: number; notInWatchLater: number };
  onDelete: () => void;
  onClose: () => void;
}

export function DeleteListModal({ opened, name, impact, onDelete, onClose }: DeleteListModalProps) {
  const { total, notInWatchLater } = impact;
  const videos = `${fmt(total)} video${total === 1 ? '' : 's'}`;
  return (
    <Modal opened={opened} onClose={onClose} title={`Delete “${name}”?`} centered radius="lg">
      <Text size="sm" c="dimmed">
        {notInWatchLater > 0
          ? `This deletes the playlist on YouTube. Videos in Watch Later stay there; ${fmt(notInWatchLater)} of its ${videos} aren’t in Watch Later.`
          : `This deletes the playlist on YouTube. Its ${videos} stay in Watch Later.`}
      </Text>
      <Text size="sm" c="dimmed" mt="xs" mb="lg">
        A backup is saved first, and you can undo this in Activity.
      </Text>
      <Group justify="flex-end" gap="sm">
        <Button variant="default" onClick={onClose} data-autofocus>
          Cancel
        </Button>
        <Button color="red" onClick={onDelete}>
          Delete list
        </Button>
      </Group>
    </Modal>
  );
}
