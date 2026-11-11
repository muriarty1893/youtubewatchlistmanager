// Undo history (last 20 operations) and full-list backups (last 10), both persisted.

import type { Backup, HistoryRecord } from '../app/types';
import { KEYS, type KV } from '../store/kv';
import type { Entry } from '../youtube/types';

const MAX_HISTORY = 20;
const MAX_BACKUPS = 10;

export function createHistory(kv: KV) {
  const list = async () => (await kv.get<HistoryRecord[]>(KEYS.history)) ?? [];
  return {
    list,
    /** Adds a record; a second record for the same operation (e.g. after Retry) is merged into the first. */
    async record(r: Omit<HistoryRecord, 'undone'>): Promise<void> {
      const records = await list();
      const i = records.findIndex((x) => x.opId === r.opId);
      if (i >= 0) {
        const prev = records[i]!;
        const known = new Set(prev.items.map((x) => x.videoId));
        records[i] = { ...prev, items: [...prev.items, ...r.items.filter((x) => !known.has(x.videoId))] };
        await kv.set(KEYS.history, records);
        return;
      }
      await kv.set(KEYS.history, [{ ...r, undone: false }, ...records].slice(0, MAX_HISTORY));
    },
    /** Replaces the record with the same opId, or adds it at the top. */
    async put(r: HistoryRecord): Promise<void> {
      const records = await list();
      const i = records.findIndex((x) => x.opId === r.opId);
      if (i >= 0) records[i] = r;
      await kv.set(KEYS.history, i >= 0 ? records : [r, ...records].slice(0, MAX_HISTORY));
    },
    /** Removes these records (a move's list adds, once the move's own record covers them). */
    async drop(opIds: string[]): Promise<void> {
      const gone = new Set(opIds);
      const records = await list();
      if (records.some((r) => gone.has(r.opId))) await kv.set(KEYS.history, records.filter((r) => !gone.has(r.opId)));
    },
    async markUndone(opId: string): Promise<void> {
      await kv.set(
        KEYS.history,
        (await list()).map((r) => (r.opId === opId ? { ...r, undone: true } : r)),
      );
    },
  };
}

export function createBackups(kv: KV, now: () => number, newId: () => string) {
  const list = async () => (await kv.get<Backup[]>(KEYS.backups)) ?? [];
  return {
    list,
    async save(entries: Entry[], reason: string): Promise<Backup> {
      const backup: Backup = {
        id: newId(),
        at: now(),
        reason,
        entries: entries.map((e) => ({
          videoId: e.videoId,
          entryId: e.entryId,
          title: e.title,
          channelName: e.channelName,
          position: e.position,
        })),
      };
      await kv.set(KEYS.backups, [backup, ...(await list())].slice(0, MAX_BACKUPS));
      return backup;
    },
  };
}

export function backupToJson(b: Backup): string {
  return JSON.stringify(
    {
      exportedAt: new Date(b.at).toISOString(),
      reason: b.reason,
      count: b.entries.length,
      entries: b.entries.map((e) => ({ ...e, url: `https://www.youtube.com/watch?v=${e.videoId}` })),
    },
    null,
    2,
  );
}
