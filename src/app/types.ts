import type { SerializedWlmError } from '../youtube/errors';
import type { Entry } from '../youtube/types';

export type ItemState = 'queued' | 'sending' | 'confirmed' | 'already' | 'failed';

export interface OpItem {
  videoId: string;
  entryId: string | null;
  title: string;
  state: ItemState;
  error?: string;
  /** index in the custom order when the removal was requested (for undo) */
  customIndex?: number | null;
}

export type OpStatus = 'queued' | 'running' | 'done' | 'partial' | 'failed' | 'paused';

export interface Operation {
  id: string;
  kind: 'remove' | 'add';
  label: string;
  items: OpItem[];
  createdAt: number;
  status: OpStatus;
  error: SerializedWlmError | null;
  undoOf: string | null;
}

export interface CachedList {
  entries: Entry[];
  totalCount: number;
  countMatches: boolean;
  syncedAt: number;
  showUnavailableParams: string | null;
}

export interface HistoryItem {
  videoId: string;
  entryId: string | null;
  title: string;
  customIndex: number | null;
}

export interface HistoryRecord {
  opId: string;
  kind: 'remove' | 'add' | 'reorder';
  at: number;
  label: string;
  items: HistoryItem[];
  orderBefore: string[] | null;
  undone: boolean;
}

export interface BackupEntry {
  videoId: string;
  entryId: string;
  title: string;
  channelName: string | null;
  position: number;
}

export interface Backup {
  id: string;
  at: number;
  reason: string;
  entries: BackupEntry[];
}
