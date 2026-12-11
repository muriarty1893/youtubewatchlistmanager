// A phone command, checked against the current state and applied through the controller (spec §6).
// The phone never talks to YouTube: everything here goes through the same queue as the desktop.

import type { Controller } from '../app/controller';
import { serializeError } from '../youtube/errors';
import type { Command, CommandResult } from './protocol';

export const MSG = {
  notInWatchLater: 'No longer in Watch Later',
  notInList: 'No longer in this list',
  noList: 'That list no longer exists',
  nothingToUndo: 'Nothing to undo',
  nothingToRemove: 'Nothing to remove',
} as const;

export async function applyCommand(c: Controller, cmd: Command): Promise<CommandResult> {
  const ok = (opId?: string): CommandResult => (opId === undefined ? { commandId: cmd.id, state: 'accepted' } : { commandId: cmd.id, state: 'accepted', opId });
  const no = (message: string): CommandResult => ({ commandId: cmd.id, state: 'rejected', message });
  try {
    const s = c.getState();
    const listKnown = (id: string) => s.lists.some((l) => l.id === id);
    switch (cmd.kind) {
      case 'remove': {
        const present = new Set((s.list?.entries ?? []).map((e) => e.entryId));
        if (!cmd.args.entryIds.every((e) => present.has(e) && !s.pendingRemoval.has(e))) return no(MSG.notInWatchLater);
        const op = c.remove(cmd.args.entryIds);
        return op === null ? no(MSG.nothingToRemove) : ok(op.id);
      }
      case 'add-to-lists': {
        if (!cmd.args.listIds.every(listKnown)) return no(MSG.noList);
        const before = new Set(s.operations.map((o) => o.id));
        const r = await c.addToLists(cmd.args.videoIds, cmd.args.listIds.map((listId) => ({ listId })), { removeFromWatchLater: cmd.args.move });
        if ('error' in r) return no(r.error);
        // the operation undo acts on: a move's Watch Later removal (it carries the whole move), else the first add
        const added = c.getState().operations.filter((o) => !before.has(o.id));
        const op = (cmd.args.move ? added.find((o) => o.kind === 'remove' && (o.playlistId ?? 'WL') === 'WL') : undefined) ?? added[0];
        return ok(op?.id);
      }
      case 'remove-from-list': {
        if (!listKnown(cmd.args.listId)) return no(MSG.noList);
        const present = new Set((s.listData[cmd.args.listId]?.entries ?? []).map((e) => e.entryId));
        if (!cmd.args.entryIds.every((e) => present.has(e))) return no(MSG.notInList);
        const op = c.removeFromList(cmd.args.listId, cmd.args.entryIds);
        return op === null ? no(MSG.nothingToRemove) : ok(op.id);
      }
      case 'mark-watched':
        c.markWatched(cmd.args.videoIds, cmd.args.on);
        return ok();
      case 'undo':
        if (c.undoTarget(cmd.args.opId) === null) return no(MSG.nothingToUndo);
        c.undo(cmd.args.opId);
        return ok();
      case 'open-list':
        if (!listKnown(cmd.args.listId)) return no(MSG.noList);
        if (s.listData[cmd.args.listId] !== undefined) return ok();
        // openSource loads the list but also shows it on the desktop: put the desktop's view back
        await c.openSource({ kind: 'list', id: cmd.args.listId });
        const shown = c.getState().source;
        if (JSON.stringify(shown) !== JSON.stringify(s.source)) await c.openSource(s.source);
        return ok();
    }
  } catch (e) {
    return no(serializeError(e).message);
  }
}
