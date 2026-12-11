// Watch Later or one list: the query bar and the video list. A list never loaded is loaded on request.

import { useEffect, useMemo, useRef, useState } from 'react';
import { fmt } from '../manager/format';
import type { PhoneVideo, Snapshot } from '../phonelink/protocol';
import type { HubClient } from './hubClient';
import { QueryBar } from './QueryBar';
import { VideoList } from './VideoList';
import { DEFAULT_QUERY, entriesFor, videosFor, type PhoneQuery, type PhoneView } from './views';

export interface VideoScreenProps {
  snapshot: Snapshot;
  view: PhoneView;
  client: HubClient;
  managerOpen: boolean;
  selection: ReadonlySet<string> | null;
  onOpen(v: PhoneVideo): void;
  onPlay(v: PhoneVideo): void;
  onLongPress(v: PhoneVideo): void;
  onToggle(v: PhoneVideo): void;
  /** the video being sent to the laptop right now */
  playing: string | null;
  initialRect?: { width: number; height: number } | undefined;
}

export function VideoScreen(p: VideoScreenProps) {
  const { snapshot: s, view } = p;
  const [query, setQuery] = useState<PhoneQuery>(DEFAULT_QUERY);
  const entries = entriesFor(s, view);
  const videos = useMemo(() => videosFor(s, view, query), [s, view, query]);
  const watched = useMemo(() => new Set(s.watched), [s.watched]);
  const pendingIds = useMemo(() => new Set(s.pending.flatMap((o) => o.videoIds)), [s.pending]);

  // a list the manager hasn't loaded: ask once
  const asked = useRef<string | null>(null);
  const listId = view.kind === 'list' ? view.id : null;
  useEffect(() => {
    if (listId !== null && entries === null && p.managerOpen && asked.current !== listId) {
      asked.current = listId;
      void p.client.send('open-list', { listId });
    }
  }, [listId, entries, p.managerOpen, p.client]);

  const title = view.kind === 'wl' ? 'Watch Later' : (s.lists.find((l) => l.id === view.id)?.title ?? 'List');
  return (
    <div className="p-videos">
      {entries === null ? (
        <div className="p-empty">{p.managerOpen ? 'Loading list…' : 'Not loaded yet. Open the manager on the laptop.'}</div>
      ) : (
        <>
          <QueryBar query={query} onChange={setQuery} entries={entries} placeholder={`Search ${title}`} count={videos.length === entries.length ? fmt(entries.length) : `${fmt(videos.length)} / ${fmt(entries.length)}`} />
          {videos.length === 0 ? (
            <div className="p-empty">{entries.length === 0 ? 'Nothing here.' : 'No videos match.'}</div>
          ) : (
            <VideoList videos={videos} watched={watched} pendingIds={pendingIds} selection={p.selection} onOpen={p.onOpen} onPlay={p.onPlay} playing={p.playing} onLongPress={p.onLongPress} onToggle={p.onToggle} initialRect={p.initialRect} />
          )}
        </>
      )}
    </div>
  );
}
