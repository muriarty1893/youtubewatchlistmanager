// Click and drag selection shared by the grid and the list. Callbacks are stable across renders so
// memoized cards and rows don't re-render when nothing about them changed.

import { useCallback, useRef, type PointerEvent } from 'react';
import type { Controller } from '../app/controller';
import type { Selection } from '../view/selection';
import type { Entry } from '../youtube/types';

export interface RowGestureOptions {
  /** index of the entry under a pointer position; enables drag-select (list view) */
  indexAt?: (e: PointerEvent<HTMLElement>) => number;
  /** scroll the container when dragging near its edge */
  autoScroll?: (e: PointerEvent<HTMLElement>) => void;
}

export function useRowGestures(controller: Controller, entries: Entry[], selection: Selection, onFocusRow: (id: string) => void, opts: RowGestureOptions = {}) {
  const latest = useRef({ controller, entries, selection, onFocusRow, opts });
  latest.current = { controller, entries, selection, onFocusRow, opts };
  const drag = useRef<{ base: Selection; fromId: string; fromIndex: number; moved: boolean } | null>(null);

  const onCheck = useCallback((entryId: string, shiftKey: boolean) => {
    const { controller: c, onFocusRow: focus } = latest.current;
    if (shiftKey) c.selectRange(entryId);
    else c.toggle(entryId);
    focus(entryId);
  }, []);

  const onPointerDown = useCallback((e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, a, button, label, [data-handle]')) return;
    const fromId = t.closest<HTMLElement>('[data-entry-id]')?.dataset.entryId;
    if (!fromId) return;
    const { entries: es, selection: sel } = latest.current;
    drag.current = { base: sel, fromId, fromIndex: es.findIndex((x) => x.entryId === fromId), moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }, []);

  const onPointerMove = useCallback((e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    const { controller: c, entries: es, opts: o } = latest.current;
    if (d === null || !o.indexAt || es.length === 0) return;
    if (e.buttons === 0) {
      // the button was released somewhere we didn't hear about
      drag.current = null;
      return;
    }
    const index = o.indexAt(e);
    if (index !== d.fromIndex || d.moved) {
      d.moved = true;
      c.dragSelect(d.base, d.fromId, es[index]!.entryId);
    }
    o.autoScroll?.(e);
  }, []);

  const onPointerUp = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      drag.current = null;
      e.currentTarget.releasePointerCapture?.(e.pointerId);
      // a click on a card's or row's empty space toggles it; Shift-click selects a range
      if (d !== null && !d.moved) onCheck(d.fromId, e.shiftKey);
    },
    [onCheck],
  );

  const cancel = useCallback(() => {
    drag.current = null;
  }, []);

  return { onCheck, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: cancel, onLostPointerCapture: cancel } };
}
