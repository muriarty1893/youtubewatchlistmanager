// The Watch Later page: the lists column and the grid of whichever list is picked. A list the manager
// never loaded is loaded on request, once.

import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import type { PhoneVideo, Snapshot } from '../phonelink/protocol';
import type { Action } from './CardSheet';
import type { HubClient } from './hubClient';
import { ListColumn } from './ListColumn';
import { VideoGrid, type QuickAction } from './VideoGrid';
import { entriesFor, type PhoneView } from './views';

export interface VideoScreenProps {
  snapshot: Snapshot;
  view: PhoneView;
  client: HubClient;
  managerOpen: boolean;
  selection: ReadonlySet<string> | null;
  /** the video being sent to the laptop right now */
  playing: string | null;
  onSelectView(view: PhoneView): void;
  /** the laptop's state, shown under the lists */
  status: ReactNode;
  onOpen(v: PhoneVideo): void;
  expanded: string | null;
  onAction(v: PhoneVideo, a: Action): void;
  onCloseSheet(): void;
  onPlay(v: PhoneVideo): void;
  onQuick(v: PhoneVideo, a: QuickAction): void;
  onLongPress(v: PhoneVideo): void;
  onToggle(v: PhoneVideo): void;
  initialRect?: { width: number; height: number } | undefined;
}

export function VideoScreen(p: VideoScreenProps) {
  const { snapshot: s, view } = p;
  const entries = entriesFor(s, view);
  const watched = useMemo(() => new Set(s.watched), [s.watched]);
  const pendingIds = useMemo(() => new Set(s.pending.flatMap((o) => o.videoIds)), [s.pending]);

  // a list the manager hasn't loaded: ask once
  const asked = useRef(new Set<string>());
  const listId = view.kind === 'list' ? view.id : null;
  useEffect(() => {
    if (listId !== null && entries === null && p.managerOpen && !asked.current.has(listId)) {
      asked.current.add(listId);
      void p.client.send('open-list', { listId });
    }
  }, [listId, entries, p.managerOpen, p.client]);

  return (
    <div className="p-videos">
      <ListColumn snapshot={s} view={view} onSelect={p.onSelectView} status={p.status} />
      {entries === null ? (
        <div className="p-empty">{p.managerOpen ? 'Loading list…' : 'Not loaded yet. Open the manager on the laptop.'}</div>
      ) : entries.length === 0 ? (
        <div className="p-empty">Nothing here.</div>
      ) : (
        <VideoGrid
          key={listId ?? 'wl'}
          videos={entries}
          watched={watched}
          pendingIds={pendingIds}
          selection={p.selection}
          inList={view.kind === 'list'}
          canWrite={p.managerOpen}
          playing={p.playing}
          onOpen={p.onOpen}
          expanded={p.expanded}
          onAction={p.onAction}
          onCloseSheet={p.onCloseSheet}
          onPlay={p.onPlay}
          onQuick={p.onQuick}
          onLongPress={p.onLongPress}
          onToggle={p.onToggle}
          initialRect={p.initialRect}
        />
      )}
    </div>
  );
}
