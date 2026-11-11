// Import playlists from YouTube: the user's own playlists (private, unlisted and public) become
// lists here. Nothing is written to YouTube.
import { Alert, Badge, Button, Checkbox, Group, Loader, Modal, ScrollArea, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import type { Controller } from '../app/controller';
import type { PlaylistSummary } from '../youtube/playlists';
import { fmt } from './format';

const PRIVACY: Record<string, string> = { PRIVATE: 'Private', PUBLIC: 'Public', UNLISTED: 'Unlisted' };

export function ImportListsModal({ opened, onClose, controller }: { opened: boolean; onClose: () => void; controller: Controller }) {
  const [found, setFound] = useState<PlaylistSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!opened) return;
    let live = true;
    setFound(null);
    setError(null);
    void controller.importable().then((r) => {
      if (!live) return;
      if ('error' in r) setError(r.error);
      else {
        setFound(r);
        setPicked(new Set(r.map((p) => p.id)));
      }
    });
    return () => {
      live = false;
    };
  }, [opened, controller]);

  const toggle = (id: string) => setPicked((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const all = found !== null && found.length > 0 && picked.size === found.length;

  const run = async () => {
    setBusy(true);
    const r = await controller.importLists([...picked]);
    setBusy(false);
    if ('error' in r) setError(r.error);
    else onClose();
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Import playlists from YouTube" centered radius="lg">
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          Your playlists become lists here, private and public alike. Nothing changes on YouTube.
        </Text>
        {error && <Alert color="red">{error}</Alert>}
        {found === null && error === null && (
          <Group gap="xs">
            <Loader size="xs" />
            <Text size="sm">Reading your playlists…</Text>
          </Group>
        )}
        {found !== null && found.length === 0 && <Text size="sm">Every playlist of yours is already here.</Text>}
        {found !== null && found.length > 0 && (
          <>
            <Checkbox
              label={`All ${fmt(found.length)} playlists`}
              checked={all}
              indeterminate={picked.size > 0 && !all}
              onChange={() => setPicked(all ? new Set() : new Set(found.map((p) => p.id)))}
            />
            <ScrollArea.Autosize mah={320} type="scroll">
              <Stack gap={6} pl="md">
                {found.map((p) => (
                  <Group key={p.id} gap="xs" wrap="nowrap">
                    <Checkbox label={p.title} checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
                    {p.privacy && (
                      <Badge size="xs" variant="light" color={p.privacy === 'PUBLIC' ? 'teal' : 'gray'}>
                        {PRIVACY[p.privacy]}
                      </Badge>
                    )}
                  </Group>
                ))}
              </Stack>
            </ScrollArea.Autosize>
          </>
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void run()} loading={busy} disabled={picked.size === 0 || found === null}>
            {`Import ${fmt(picked.size)}`}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
