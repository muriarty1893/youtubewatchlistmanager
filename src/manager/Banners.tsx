import { Alert, Button, Group, Text } from '@mantine/core';
import { IconAlertTriangle, IconPlayerPlay } from '@tabler/icons-react';
import type { AppState, Controller } from '../app/controller';
import { fmt } from './format';
import { progressOf } from './ops';

/** Things that need attention, at the top of the main area. */
export function Banners({ controller, state }: { controller: Controller; state: AppState }) {
  const paused = state.paused[0];
  const syncError = state.sync.phase === 'error' && state.sync.error?.name !== 'NotLoggedIn' ? state.sync.error : null;
  const list = state.list;
  const banners = [];
  if (state.loggedOut) {
    banners.push(
      <Alert key="out" color="red" variant="light" icon={<IconAlertTriangle size={18} />}>
        <Text size="sm" fw={600}>
          You're logged out of YouTube in Brave.
        </Text>
        <Text size="sm" c="dimmed">
          Log in again in another tab. The manager checks again when you come back to this one.
        </Text>
      </Alert>,
    );
  }
  if (syncError) {
    banners.push(
      <Alert key="sync" color="yellow" variant="light" icon={<IconAlertTriangle size={18} />}>
        <Group justify="space-between" wrap="nowrap">
          <Text size="sm">{`Couldn't load your list: ${syncError.message}`}</Text>
          <Button size="xs" variant="default" onClick={() => void controller.refresh(true)}>
            Try again
          </Button>
        </Group>
      </Alert>,
    );
  }
  if (paused) {
    banners.push(
      <Alert key="paused" color="yellow" variant="light" icon={<IconPlayerPlay size={18} />}>
        <Group justify="space-between" wrap="nowrap">
          <Text size="sm">{`An unfinished ${paused.kind === 'remove' ? 'removal' : 'addition'} was found: ${fmt(progressOf(paused))} of ${fmt(paused.items.length)} done. Continue?`}</Text>
          <Group gap="xs" wrap="nowrap">
            <Button size="xs" onClick={() => controller.continueOp(paused.id)}>
              Continue
            </Button>
            <Button size="xs" variant="default" onClick={() => controller.discard(paused.id)}>
              Discard
            </Button>
          </Group>
        </Group>
      </Alert>,
    );
  }
  if (list !== null && !list.countMatches) {
    banners.push(
      <Alert key="count" color="gray" variant="light">
        <Text size="sm">{`Loaded ${fmt(list.entries.length)} of ${fmt(list.totalCount)} — some entries couldn't be loaded`}</Text>
      </Alert>,
    );
  }
  if (banners.length === 0) return null;
  return <div style={{ display: 'grid', gap: 8, padding: '14px 20px 0' }}>{banners}</div>;
}
