import { Modal } from '@mantine/core';
import { useEffect, useRef } from 'react';
import type { Controller } from '../app/controller';
import { mountSelfTestPanel } from '../selftest/panel';
import type { Transport } from '../youtube/transport';

/** The Plan 1 connection test, run under the manager's lock so no change or reload runs meanwhile. */
export function SelfTestModal({ opened, onClose, transport, controller }: { opened: boolean; onClose: () => void; transport: Transport; controller: Controller }) {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = hostRef.current;
    if (!opened || el === null) return;
    el.replaceChildren();
    mountSelfTestPanel(el, { transport, exclusive: (fn) => controller.runExclusive(fn) });
  }, [opened, transport, controller]);
  return (
    <Modal opened={opened} onClose={onClose} title="Connection test" size="xl" centered radius="lg">
      <div ref={hostRef} style={{ position: 'relative', height: '70vh', borderRadius: 8, overflow: 'hidden' }} />
    </Modal>
  );
}
