// What the extension, the hub and the phone app say to each other (spec §4–§6). Pure: no browser or
// Node APIs, so all three can import it.

import type { OpKind, OpStatus } from '../app/types';
import type { Entry } from '../youtube/types';

export const SNAPSHOT_SCHEMA = 1;
export const HUB_PORT = 8792;
export const HUB_URL = 'http://127.0.0.1:8792';
export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
/** the most ids one command may carry (Watch Later's own limit) */
export const MAX_IDS = 5000;

/** A video as the phone sees it: the whole entry (so the phone can reuse applyView) and how many places hold it. */
export type PhoneVideo = Entry & { copies: number };

export interface PhoneList {
  id: string;
  title: string;
  count: number | null;
  /** nesting depth in the list tree */
  depth: number;
  pinned: boolean;
  /** its index among all lists, which picks its color */
  color: number;
  /** the Watched list watched videos are archived into */
  archive: boolean;
}

export interface PhoneListTile {
  id: string;
  title: string;
  count: number | null;
  seconds: number | null;
  pinned: boolean;
  color: number;
  /** video ids */
  thumbs: string[];
}

/** Home, as video ids the phone looks up in the snapshot's entries. */
export interface PhoneHome {
  wlCount: number;
  wlSeconds: number;
  listCount: number;
  watchedCount: number;
  recent: string[];
  continueWatching: string[];
  quick: string[];
  lists: PhoneListTile[];
}

export interface PendingOp {
  opId: string;
  kind: OpKind;
  label: string;
  status: OpStatus;
  videoIds: string[];
  /** 'WL' for Watch Later */
  playlistId: string;
}

export interface Snapshot {
  schema: 1;
  /** increases with every snapshot the extension sends */
  version: number;
  extVersion: string;
  sentAt: number;
  wl: { total: number; entries: PhoneVideo[] };
  /** in tree order */
  lists: PhoneList[];
  /** the lists loaded so far; a list can hold videos that left Watch Later */
  listEntries: Record<string, PhoneVideo[]>;
  home: PhoneHome;
  watched: string[];
  notes: Record<string, { text: string; tags: string[] }>;
  pending: PendingOp[];
}

export type Command =
  | { id: string; kind: 'remove'; args: { entryIds: string[] } }
  | { id: string; kind: 'add-to-lists'; args: { videoIds: string[]; listIds: string[]; move: boolean } }
  | { id: string; kind: 'remove-from-list'; args: { listId: string; entryIds: string[] } }
  | { id: string; kind: 'mark-watched'; args: { videoIds: string[]; on: boolean } }
  | { id: string; kind: 'undo'; args: { opId?: string } }
  | { id: string; kind: 'open-list'; args: { listId: string } };

export type CommandKind = Command['kind'];

export interface CommandResult {
  commandId: string;
  state: 'accepted' | 'rejected';
  opId?: string;
  message?: string;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 200;
const isIds = (x: unknown): x is string[] => Array.isArray(x) && x.length > 0 && x.length <= MAX_IDS && x.every(isStr);

/** A well-formed command from the phone (the hub and the extension both check). */
export function isCommand(x: unknown): x is Command {
  if (!isObj(x) || typeof x.id !== 'string' || !/^[0-9a-f]{32}$/.test(x.id) || !isObj(x.args)) return false;
  const a = x.args;
  switch (x.kind) {
    case 'remove':
      return isIds(a.entryIds);
    case 'add-to-lists':
      return isIds(a.videoIds) && isIds(a.listIds) && typeof a.move === 'boolean';
    case 'remove-from-list':
      return isStr(a.listId) && isIds(a.entryIds);
    case 'mark-watched':
      return isIds(a.videoIds) && typeof a.on === 'boolean';
    case 'undo':
      return a.opId === undefined || isStr(a.opId);
    case 'open-list':
      return isStr(a.listId);
    default:
      return false;
  }
}
