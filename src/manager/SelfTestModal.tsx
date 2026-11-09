import { Modal } from '@mantine/core';
import { useCallback } from 'react';
import type { Controller } from '../app/controller';
import { mountSelfTestPanel } from '../selftest/panel';
import { mountPlaylistTestPanel } from '../selftest/playlistPanel';
import type { Transport } from '../youtube/transport';

export type SelfTestKind = 'watch-later' | 'playlist';

/** A connection test (Watch Later, or playlists), run under the manager's lock so no change or reload runs meanwhile. */
export function SelfTestModal({ opened, kind = 'watch-later', onClose, transport, controller }: { opened: boolean; kind?: SelfTestKind; onClose: () => void; transport: Transport; controller: Controller }) {
  // A callback ref: Mantine adds the modal's content after its opening transition starts, so the panel
  // is mounted when its element appears, not when `opened` changes.
  const mount = useCallback(
    (el: HTMLDivElement | null) => {
      if (el === null) return;
      el.replaceChildren();
      const deps = { transport, exclusive: <T,>(fn: () => Promise<T>) => controller.runExclusive(fn) };
      if (kind === 'playlist') mountPlaylistTestPanel(el, deps);
      else mountSelfTestPanel(el, deps);
    },
    [transport, controller, kind],
  );
  return (
    <Modal opened={opened} onClose={onClose} title={kind === 'playlist' ? 'Playlist test' : 'Connection test'} size="xl" centered radius="lg">
      <div ref={mount} style={{ position: 'relative', height: '70vh', borderRadius: 8, overflow: 'hidden' }} />
    </Modal>
  );
}
