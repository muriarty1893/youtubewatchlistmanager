import { Badge, Button, Drawer, Group, Progress, Stack, Tabs, Text } from '@mantine/core';
import { IconArrowBackUp, IconDownload } from '@tabler/icons-react';
import type { AppState, Controller } from '../app/controller';
import type { Operation } from '../app/types';
import { downloadText, stamp } from './download';
import { fmt } from './format';
import { progressOf } from './ops';

const STATUS: Record<Operation['status'], { label: string; color: string }> = {
  queued: { label: 'Waiting', color: 'gray' },
  running: { label: 'In progress', color: 'teal' },
  paused: { label: 'Paused', color: 'yellow' },
  done: { label: 'Done', color: 'green' },
  partial: { label: 'Partly done', color: 'yellow' },
  failed: { label: 'Stopped', color: 'red' },
};

const isStopped = (o: Operation) => o.status === 'failed' || o.status === 'partial';

function OperationItem({ op, controller, waitsOnStopped }: { op: Operation; controller: Controller; waitsOnStopped: boolean }) {
  const done = progressOf(op);
  const failed = op.items.filter((i) => i.state === 'failed').length;
  const status = STATUS[op.status];
  return (
    <Stack gap={6} p="sm" style={{ border: '1px solid var(--wlm-border)', borderRadius: 10, background: 'var(--wlm-card)' }}>
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Text size="sm" fw={600} truncate>
          {op.label}
        </Text>
        <Badge size="sm" variant="light" color={status.color}>
          {status.label}
        </Badge>
      </Group>
      {op.items.length > 0 && (
        <>
          <Progress value={(done / op.items.length) * 100} size={5} aria-label={`${op.label} progress`} />
          <Text size="xs" c="dimmed">
            {`${fmt(done)} of ${fmt(op.items.length)} done${failed > 0 ? ` · ${fmt(failed)} failed` : ''}`}
          </Text>
        </>
      )}
      {op.error && (
        <Text size="xs" c="red">
          {op.error.message}
        </Text>
      )}
      {op.status === 'queued' && waitsOnStopped && (
        <Text size="xs" c="dimmed">
          Starts once the stopped change is retried or discarded
        </Text>
      )}
      {(isStopped(op) || op.status === 'paused') && (
        <Group gap="xs">
          {op.status === 'paused' ? (
            <Button size="xs" onClick={() => controller.continueOp(op.id)}>
              Continue
            </Button>
          ) : (
            <Button size="xs" onClick={() => controller.retry(op.id)}>
              Retry
            </Button>
          )}
          <Button size="xs" variant="default" onClick={() => controller.discard(op.id)}>
            Discard
          </Button>
        </Group>
      )}
    </Stack>
  );
}

export interface ActivityDrawerProps {
  opened: boolean;
  onClose: () => void;
  controller: Controller;
  state: AppState;
  onUndo: (opId: string) => void;
  /** absent in previews, where there's no live connection to test */
  onRunSelfTest?: (() => void) | undefined;
  /** absent in previews, like the connection test */
  onRunPlaylistTest?: (() => void) | undefined;
}

export function ActivityDrawer({ opened, onClose, controller, state, onUndo, onRunSelfTest, onRunPlaylistTest }: ActivityDrawerProps) {
  const ops = state.operations; // newest first
  const busy = state.sync.phase === 'loading' || ops.some((o) => o.status === 'queued' || o.status === 'running');
  const needsYou = ops.filter((o) => isStopped(o) || o.status === 'paused').length;
  return (
    <Drawer opened={opened} onClose={onClose} position="right" size={460} title="Activity" closeButtonProps={{ 'aria-label': 'Close' }}>
      <Tabs defaultValue="changes" keepMounted={false}>
        <Tabs.List mb="md">
          <Tabs.Tab value="changes" rightSection={needsYou > 0 ? <Badge size="xs" circle>{needsYou}</Badge> : null}>
            Changes
          </Tabs.Tab>
          <Tabs.Tab value="undo">Undo history</Tabs.Tab>
          <Tabs.Tab value="backups">Backups</Tabs.Tab>
          {onRunSelfTest && <Tabs.Tab value="test">Connection test</Tabs.Tab>}
        </Tabs.List>

        <Tabs.Panel value="changes">
          <Stack gap="sm">
            {ops.length === 0 && (
              <Text size="sm" c="dimmed">
                Nothing yet.
              </Text>
            )}
            {ops.map((op, i) => (
              <OperationItem key={op.id} op={op} controller={controller} waitsOnStopped={ops.slice(i + 1).some(isStopped)} />
            ))}
          </Stack>
        </Tabs.Panel>

        <Tabs.Panel value="undo">
          <Stack gap="xs">
            {state.history.length === 0 && (
              <Text size="sm" c="dimmed">
                Nothing to undo.
              </Text>
            )}
            {state.history.map((r) => (
              <Group key={r.opId} justify="space-between" wrap="nowrap" py={6} style={{ borderBottom: '1px solid var(--wlm-border)' }}>
                <div style={{ minWidth: 0 }}>
                  <Text size="sm" truncate>
                    {r.label}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {new Date(r.at).toLocaleString()}
                  </Text>
                </div>
                <Button size="xs" variant="default" disabled={r.undone} leftSection={r.undone ? null : <IconArrowBackUp size={14} />} onClick={() => onUndo(r.opId)}>
                  {r.undone ? 'Undone' : 'Undo'}
                </Button>
              </Group>
            ))}
          </Stack>
        </Tabs.Panel>

        <Tabs.Panel value="backups">
          <Stack gap="xs">
            {state.backups.length === 0 && (
              <Text size="sm" c="dimmed">
                A backup of your whole list is saved before every removal.
              </Text>
            )}
            {state.backups.map((b) => (
              <Group key={b.id} justify="space-between" wrap="nowrap" py={6} style={{ borderBottom: '1px solid var(--wlm-border)' }}>
                <div style={{ minWidth: 0 }}>
                  <Text size="sm">{`${new Date(b.at).toLocaleString()} · ${fmt(b.entries.length)} videos`}</Text>
                  <Text size="xs" c="dimmed" truncate>
                    {`Before: ${b.reason}`}
                  </Text>
                </div>
                <Button
                  size="xs"
                  variant="default"
                  leftSection={<IconDownload size={14} />}
                  onClick={() => downloadText(`wlm-backup-${stamp(b.at)}.json`, controller.exportBackup(b.id), document.body)}
                >
                  Export
                </Button>
              </Group>
            ))}
          </Stack>
        </Tabs.Panel>

        {onRunSelfTest && (
          <Tabs.Panel value="test">
            <Stack gap="sm">
              <Text size="sm" c="dimmed">
                Checks that the manager can still read and change your Watch Later after a YouTube update. It adds and
                removes up to 3 public test videos that aren't in your list, and never touches anything else.
              </Text>
              <Button onClick={onRunSelfTest} disabled={busy} style={{ alignSelf: 'flex-start' }}>
                Run connection test
              </Button>
              {busy && (
                <Text size="xs" c="dimmed">
                  Available when the current changes have finished.
                </Text>
              )}
              {onRunPlaylistTest && (
                <>
                  <Text size="sm" c="dimmed" mt="md">
                    Checks the playlist changes your lists will need. It makes one temporary private playlist called
                    “WLM test — safe to delete”, tries every change on it, then deletes it. Nothing else is touched.
                  </Text>
                  <Button variant="default" onClick={onRunPlaylistTest} disabled={busy} style={{ alignSelf: 'flex-start' }}>
                    Run playlist test
                  </Button>
                </>
              )}
            </Stack>
          </Tabs.Panel>
        )}
      </Tabs>
    </Drawer>
  );
}
