import { Modal } from '@mantine/core';
import { useCallback } from 'react';
import type { Controller } from '../app/controller';
import { mountSelfTestPanel } from '../selftest/panel';
import type { Transport } from '../youtube/transport';

/** The Plan 1 connection test, run under the manager's lock so no change or reload runs meanwhile. */
export function SelfTestModal({ opened, onClose, transport, controller }: { opened: boolean; onClose: () => void; transport: Transport; controller: Controller }) {
  // A callback ref: Mantine adds the modal's content after its opening transition starts, so the panel
  // is mounted when its element appears, not when `opened` changes.
  const mount = useCallback(
    (el: HTMLDivElement | null) => {
      if (el === null) return;
      el.replaceChildren();
      mountSelfTestPanel(el, { transport, exclusive: (fn) => controller.runExclusive(fn) });
    },
    [transport, controller],
  );
  return (
    <Modal opened={opened} onClose={onClose} title="Connection test" size="xl" centered radius="lg">
      <div ref={mount} style={{ position: 'relative', height: '70vh', borderRadius: 8, overflow: 'hidden' }} />
    </Modal>
  );
}
