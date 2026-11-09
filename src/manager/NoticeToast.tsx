import { Button } from '@mantine/core';
import { IconArrowBackUp } from '@tabler/icons-react';
import { useCallback } from 'react';
import type { AppState, Controller } from '../app/controller';
import { Toast } from './Toast';

const PROBLEM = /failed|couldn't|wrong|logged out|over 5,000|wait for/i;

/** The controller's latest notice; one at a time, replaced in place. Undo when it reports a change. */
export function NoticeToast({ controller, state, onUndo }: { controller: Controller; state: AppState; onUndo: (opId: string) => void }) {
  const { notice, noticeOpId } = state;
  const record = noticeOpId === null ? undefined : state.history.find((r) => r.opId === noticeOpId && !r.undone);
  const dismiss = useCallback(() => controller.dismissNotice(), [controller]);
  if (notice === null) return null;
  return (
    <Toast
      // a new change restarts the timer even when its message reads the same
      key={`${noticeOpId ?? ''}|${notice}`}
      data-notice
      text={notice}
      tone={PROBLEM.test(notice) ? 'red' : 'teal'}
      onClose={dismiss}
      action={
        record && (
          <Button size="compact-sm" variant="subtle" leftSection={<IconArrowBackUp size={15} />} onClick={() => onUndo(record.opId)}>
            Undo
          </Button>
        )
      }
    />
  );
}
