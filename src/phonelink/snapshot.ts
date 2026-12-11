// The app state as the phone sees it (spec §5). Pure.

import { archiveListOf, type AppState } from '../app/controller';
import type { OpStatus } from '../app/types';
import { treeRows } from '../lists/tree';
import { dashboardOf } from '../manager/dashboard';
import type { Entry } from '../youtube/types';
import { SNAPSHOT_SCHEMA, type PendingOp, type PhoneList, type PhoneVideo, type Snapshot } from './protocol';

const UNFINISHED: ReadonlySet<OpStatus> = new Set(['queued', 'running', 'paused', 'partial']);

export function snapshotOf(s: AppState, meta: { version: number; extVersion: string; now: number }): Snapshot {
  // a removal waiting for YouTube already counts: the phone shouldn't show the video coming back
  const leaving = new Map<string, Set<string>>();
  for (const op of s.operations) {
    if (op.kind !== 'remove' || (op.status !== 'queued' && op.status !== 'running')) continue;
    const pl = op.playlistId ?? 'WL';
    const set = leaving.get(pl) ?? new Set<string>();
    for (const i of op.items) if (i.entryId !== null && (i.state === 'queued' || i.state === 'sending')) set.add(i.entryId);
    leaving.set(pl, set);
  }
  const staying = (pl: string, entries: Entry[]) => {
    const gone = leaving.get(pl);
    return gone === undefined ? entries : entries.filter((e) => !gone.has(e.entryId));
  };
  const allWl = s.list?.entries ?? [];
  const wlEntries = staying('WL', allWl);

  // how many places hold each video: Watch Later plus every loaded list
  const copies = new Map<string, number>();
  const count = (entries: Entry[]) => {
    for (const e of entries) copies.set(e.videoId, (copies.get(e.videoId) ?? 0) + 1);
  };
  count(wlEntries);
  for (const [id, data] of Object.entries(s.listData)) count(staying(id, data.entries));
  // web thumbnail links are long and the phone rebuilds them from the id (thumbFor); inline images stay
  const phone = (e: Entry): PhoneVideo => ({ ...e, thumbnailUrl: e.thumbnailUrl?.startsWith('data:') ? e.thumbnailUrl : null, copies: copies.get(e.videoId) ?? 1 });

  const archive = archiveListOf(s);
  const pinned = new Set(s.listLayout.pinned);
  const indexOf = new Map(s.lists.map((l, i) => [l.id, i]));
  const rows = treeRows(
    s.lists.filter((l) => l.id !== archive?.id),
    { ...s.listLayout, collapsed: [] },
  );
  const lists: PhoneList[] = rows.map((r) => ({
    id: r.list.id,
    title: r.list.title,
    count: r.list.count,
    depth: r.depth,
    pinned: pinned.has(r.list.id),
    color: indexOf.get(r.list.id) ?? r.index,
    archive: false,
  }));
  if (archive !== undefined) {
    lists.push({ id: archive.id, title: archive.title, count: archive.count, depth: 0, pinned: pinned.has(archive.id), color: indexOf.get(archive.id) ?? 0, archive: true });
  }

  const listEntries: Record<string, PhoneVideo[]> = {};
  for (const [id, data] of Object.entries(s.listData)) listEntries[id] = staying(id, data.entries).map(phone);

  const d = dashboardOf(s);
  const ids = (entries: Entry[]) => entries.map((e) => e.videoId);

  const notes: Snapshot['notes'] = {};
  for (const [videoId, n] of Object.entries(s.notes)) notes[videoId] = { text: n.text ?? '', tags: n.tags ?? [] };

  const pending: PendingOp[] = s.operations
    .filter((o) => UNFINISHED.has(o.status))
    .map((o) => ({ opId: o.id, kind: o.kind, label: o.label, status: o.status, videoIds: o.items.map((i) => i.videoId), playlistId: o.playlistId ?? 'WL' }));

  return {
    schema: SNAPSHOT_SCHEMA,
    version: meta.version,
    extVersion: meta.extVersion,
    sentAt: meta.now,
    wl: { total: Math.max(0, (s.list?.totalCount ?? allWl.length) - (allWl.length - wlEntries.length)), entries: wlEntries.map(phone) },
    lists,
    listEntries,
    home: {
      wlCount: d.wlCount,
      wlSeconds: d.wlSeconds,
      listCount: d.listCount,
      watchedCount: d.watchedCount,
      recent: ids(d.recent),
      continueWatching: ids(d.continueWatching),
      quick: ids(d.quick),
      lists: d.lists.map((t) => ({ id: t.id, title: t.title, count: t.count, seconds: t.seconds, pinned: t.pinned, color: t.index, thumbs: ids(t.thumbs) })),
    },
    watched: [...s.watched],
    notes,
    pending,
  };
}
