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

export type OpKind = 'remove' | 'add' | 'create-list' | 'rename-list' | 'delete-list' | 'reorder-list';

/** One move inside a list: the entry goes right before or right after another entry. */
export interface ListMove {
  entryId: string;
  before?: string;
  after?: string;
}

export interface Operation {
  id: string;
  kind: OpKind;
  label: string;
  items: OpItem[];
  createdAt: number;
  status: OpStatus;
  error: SerializedWlmError | null;
  undoOf: string | null;
  /** the playlist it changes; absent means Watch Later ('WL'), as in operations saved before lists */
  playlistId?: string;
  /** create-list, rename-list: the list's (new) name */
  title?: string;
  /** rename-list: the name before, for undo */
  previousTitle?: string;
  /** reorder-list: applied in order */
  moves?: ListMove[];
  /** operations that must be done before this one runs (a move's list adds) */
  dependsOn?: string[];
  /** create-list: the new playlist, once YouTube created it */
  createdPlaylistId?: string;
  /** a Watch Later add pasted while a list was open: its videos then go to that list too */
  thenAddToList?: string;
}

/** One of the user's lists: a playlist made here, recognized by its marker. */
export interface KnownList {
  id: string;
  title: string;
  privacy: string | null;
  /** from the playlist's page, so the sidebar shows counts before a list is opened */
  count: number | null;
}

/** A list being changed on YouTube: shown in the sidebar until YouTube confirms it. */
export type ListPending = 'renaming' | 'deleting' | null;

/** A list as the sidebar shows it. */
export interface SidebarList extends KnownList {
  pending: ListPending;
}

/** A list named here but not created on YouTube yet: YouTube creates lists with their first videos. */
export interface ListDraft {
  id: string;
  name: string;
  /** the create-list operation making it on YouTube, while it runs */
  creatingOpId?: string;
}

/** What the main view shows. */
export type Source = { kind: 'home' } | { kind: 'wl' } | { kind: 'list'; id: string } | { kind: 'draft'; id: string };

/**
 * A video in the view; in a list, `entryId` is the list's entry and `wlEntryId` its Watch Later
 * entry, if any. `adding`: on its way into the open list (shown at the bottom until confirmed).
 */
export type Row = Entry & { wlEntryId: string | null; adding?: true };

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

export type HistoryKind =
  | 'remove'
  | 'add'
  | 'reorder'
  | 'list-add'
  | 'list-remove'
  | 'list-create'
  | 'list-rename'
  | 'list-delete'
  | 'list-reorder'
  | 'move';

export interface HistoryRecord {
  opId: string;
  kind: HistoryKind;
  at: number;
  label: string;
  items: HistoryItem[];
  /** reorder: Watch Later's custom order before; list-remove, list-reorder: the list's entry ids before */
  orderBefore: string[] | null;
  /** list-remove: the list's custom order before (undo puts videos back there too) */
  localOrderBefore?: string[];
  undone: boolean;
  /** list changes: the list, and for a move, what was added to which lists */
  list?: { playlistId: string; title: string; previousTitle?: string; added?: Array<{ playlistId: string; entryIds: string[] }> };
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
