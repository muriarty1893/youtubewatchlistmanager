// The main screen's keyboard map (spec §5.11): j/k focus, x toggle, Shift+j/k extend, Ctrl+A select all
// matching, Esc clear, Delete remove, / search, Ctrl+Z undo, L add to a list.

import { useCallback, useRef, type KeyboardEvent, type RefObject } from 'react';
import type { AppState, Controller } from '../app/controller';
import type { Entry } from '../youtube/types';
import { isTypingTarget } from './keyboard';

export interface ShortcutArgs {
  controller: Controller;
  state: AppState;
  entries: Entry[];
  focusedId: string | null;
  setFocusedId: (id: string) => void;
  requestRemove: (ids: string[]) => void;
  requestUndo: (opId?: string) => void;
  /** opens the Add to list menu for the selection (absent: lists are off) */
  openAddToList?: (() => void) | undefined;
  /** opens the keyboard shortcuts panel */
  openShortcuts?: (() => void) | undefined;
  searchRef: RefObject<HTMLInputElement | null>;
  /** adds a bookmark line above the selected or focused video */
  addDivider?: (() => void) | undefined;
  /** opens the note and tags editor for the selected (or focused) videos */
  openNote?: (() => void) | undefined;
  /** opens the right-click menu for the focused video */
  openMenu?: (() => void) | undefined;
  /** marks videos watched (or not, if they all are) */
  markWatched?: ((videoIds: string[]) => void) | undefined;
  /** a dialog, triage or the drawer is open */
  blocked: boolean;
}

export function useShortcuts(a: ShortcutArgs) {
  /** where the current run of Shift+J/K started (null: the next one starts at the focused row) */
  const extendFrom = useRef<string | null>(null);
  const resetExtend = useCallback(() => {
    extendFrom.current = null;
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (isTypingTarget(e.target)) {
      if (e.key === 'Escape') (e.target as HTMLElement).blur();
      return;
    }
    if (a.blocked) return;
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault();
      a.openMenu?.();
      return;
    }
    if (e.repeat && e.key === 'Delete') return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (e.ctrlKey || e.metaKey) {
      if (key === 'a') {
        e.preventDefault();
        a.controller.selectAllMatching();
      } else if (key === 'z') {
        e.preventDefault();
        a.requestUndo();
      }
      return;
    }
    const index = a.focusedId === null ? -1 : a.entries.findIndex((x) => x.entryId === a.focusedId);
    const moveFocus = (delta: number) => {
      const next = a.entries[Math.min(Math.max(index + delta, 0), a.entries.length - 1)];
      if (!next) return;
      if (e.shiftKey) {
        // a run whose start was unselected since (Esc, Clear, x) is over: start again here
        if (extendFrom.current !== null && !a.state.selection.ids.has(extendFrom.current)) extendFrom.current = null;
        extendFrom.current ??= a.focusedId ?? next.entryId;
        a.controller.dragSelect(a.state.selection, extendFrom.current, next.entryId);
      } else {
        extendFrom.current = null;
      }
      a.setFocusedId(next.entryId);
    };
    switch (key) {
      case 'j':
        e.preventDefault();
        moveFocus(1);
        break;
      case 'k':
        e.preventDefault();
        moveFocus(-1);
        break;
      case 'x':
        extendFrom.current = null;
        if (a.focusedId !== null) a.controller.toggle(a.focusedId);
        break;
      case 'Escape':
        a.controller.clearSelection();
        break;
      case 'Delete':
        a.requestRemove([...a.state.selection.ids]);
        break;
      case '/':
        e.preventDefault();
        a.searchRef.current?.focus();
        break;
      case '?':
        if (a.openShortcuts) {
          e.preventDefault();
          a.openShortcuts();
        }
        break;
      case 'w': {
        if (!a.markWatched) break;
        // the selection, or the focused video
        const ids = a.state.selection.ids.size > 0 ? [...a.state.selection.ids] : a.focusedId !== null ? [a.focusedId] : [];
        const videoIds = a.entries.filter((x) => ids.includes(x.entryId)).map((x) => x.videoId);
        if (videoIds.length > 0) {
          e.preventDefault();
          a.markWatched(videoIds);
        }
        break;
      }
      case 'n':
        if (a.openNote) {
          e.preventDefault();
          a.openNote();
        }
        break;
      case 'h':
        e.preventDefault();
        void a.controller.openSource({ kind: 'home' });
        break;
      case 'b':
        if (a.addDivider) {
          e.preventDefault();
          a.addDivider();
        }
        break;
      case 'l':
        if (a.openAddToList && a.state.selection.ids.size > 0) {
          e.preventDefault();
          a.openAddToList();
        }
        break;
    }
  };

  return { onKeyDown, resetExtend };
}
