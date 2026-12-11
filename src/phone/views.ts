// Where the phone's video actions apply, and which videos that place has.

import type { PhoneVideo, Snapshot } from '../phonelink/protocol';

export type PhoneView = { kind: 'wl' } | { kind: 'list'; id: string };

/** The place's videos in YouTube's order; null while a list isn't loaded yet. */
export function entriesFor(s: Snapshot, view: PhoneView): PhoneVideo[] | null {
  return view.kind === 'wl' ? s.wl.entries : (s.listEntries[view.id] ?? null);
}
