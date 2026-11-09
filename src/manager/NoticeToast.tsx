import { Button, Group, Notification, Text } from '@mantine/core';
import { IconArrowBackUp } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import type { AppState, Controller } from '../app/controller';

const AUTO_CLOSE_MS = 6000;
const PROBLEM = /failed|couldn't|wrong|logged out|over 5,000|wait for/i;

/** The controller's latest notice, bottom right; one at a time, replaced in place. Undo when it reports a change. */
export function NoticeToast({ controller, state, onUndo }: { controller: Controller; state: AppState; onUndo: (opId: string) => void }) {
  const { notice, noticeOpId } = state;
  const record = noticeOpId === null ? undefined : state.history.find((r) => r.opId === noticeOpId && !r.undone);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (notice === null || hovered) return;
    const t = setTimeout(() => controller.dismissNotice(), AUTO_CLOSE_MS);
    return () => clearTimeout(t);
  }, [controller, notice, hovered]);

  if (notice === null) return null;
  return (
    <Notification
      data-notice
      color={PROBLEM.test(notice) ? 'red' : 'teal'}
      withCloseButton
      closeButtonProps={{ 'aria-label': 'Dismiss' }}
      onClose={() => controller.dismissNotice()}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      radius="md"
      withBorder
    >
      <Group justify="space-between" wrap="nowrap" gap="sm">
        <Text size="sm">{notice}</Text>
        {record && (
          <Button size="compact-sm" variant="subtle" leftSection={<IconArrowBackUp size={15} />} onClick={() => onUndo(record.opId)}>
            Undo
          </Button>
        )}
      </Group>
    </Notification>
  );
}
