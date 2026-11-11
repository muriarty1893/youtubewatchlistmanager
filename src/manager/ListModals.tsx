// Renaming and deleting a list (or renaming a draft).
import { Button, Group, Modal, Select, Stack, Text, TextInput } from '@mantine/core';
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
  impact: { total: number };
  onDelete: () => void;
  onClose: () => void;
}

export function DeleteListModal({ opened, name, impact, onDelete, onClose }: DeleteListModalProps) {
  const { total } = impact;
  const videos = `${fmt(total)} video${total === 1 ? '' : 's'}`;
  return (
    <Modal opened={opened} onClose={onClose} title={`Delete “${name}”?`} centered radius="lg">
      <Text size="sm" c="dimmed">
        {`This deletes the playlist and its ${videos} on YouTube. Watch Later isn’t changed.`}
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

export interface NameModalProps {
  opened: boolean;
  title: string;
  label: string;
  initial: string;
  saveLabel: string;
  onSave: (name: string) => void;
  onClose: () => void;
}

/** Asks for a name (a bookmark line's). */
export function NameModal({ opened, title, label, initial, saveLabel, onSave, onClose }: NameModalProps) {
  const [name, setName] = useState(initial);
  useEffect(() => {
    if (opened) setName(initial);
  }, [opened, initial]);
  const save = () => {
    if (name.trim() === '') return;
    onSave(name.trim());
    onClose();
  };
  return (
    <Modal opened={opened} onClose={onClose} title={title} centered radius="lg">
      <Stack gap="md">
        <TextInput
          label={label}
          value={name}
          data-autofocus
          maxLength={80}
          onChange={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') save();
          }}
        />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={name.trim() === ''}>
            {saveLabel}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

export interface MoveListModalProps {
  opened: boolean;
  name: string;
  /** where it can go: lists that aren't it or inside it */
  targets: Array<{ id: string; title: string }>;
  current: string | null;
  onMove: (parent: string | null) => void;
  onClose: () => void;
}

const TOP = '(top)';

/** Puts a list inside another list, or back at the top level. */
export function MoveListModal({ opened, name, targets, current, onMove, onClose }: MoveListModalProps) {
  const [value, setValue] = useState<string>(current ?? TOP);
  useEffect(() => {
    if (opened) setValue(current ?? TOP);
  }, [opened, current]);
  return (
    <Modal opened={opened} onClose={onClose} title={`Move “${name}”`} centered radius="lg">
      <Stack gap="md">
        <Select
          label="Put it inside"
          searchable
          data-autofocus
          comboboxProps={{ withinPortal: true }}
          value={value}
          onChange={(v) => setValue(v ?? TOP)}
          data={[{ value: TOP, label: 'Nothing — top level' }, ...targets.map((t) => ({ value: t.id, label: t.title }))]}
        />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              onMove(value === TOP ? null : value);
              onClose();
            }}
          >
            Move
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
