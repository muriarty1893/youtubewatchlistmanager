import { useVirtualizer } from '@tanstack/react-virtual';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppState, Controller } from '../app/controller';
import { isFiltered } from '../view/query';
import type { Selection } from '../view/selection';
import { ROW_DRAG_TYPE } from './DropOverlay';
import type { Entry } from '../youtube/types';
import { Row } from './Row';

export const ROW_HEIGHT = 72;
const EDGE_PX = 40;

export interface VideoListProps {
  controller: Controller;
  state: AppState;
  entries: Entry[];
  focusedId: string | null;
  /** a click on a row or its checkbox moves the keyboard focus there */
  onFocusRow: (entryId: string) => void;
  initialRect?: { width: number; height: number } | undefined;
}

export function VideoList({ controller, state, entries, focusedId, onFocusRow, initialRect }: VideoListProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const canReorder = state.query.sort === 'custom' && !isFiltered(state.query);
  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
    // Tests pass a fixed viewport: there is no layout to measure in happy-dom.
    ...(initialRect
      ? {
          initialRect,
          observeElementRect: (_: unknown, cb: (rect: { width: number; height: number }) => void) => {
            cb(initialRect);
            return () => {};
          },
        }
      : {}),
  });

  // Scroll to the focused row only when focus moves, not on every list change.
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  useEffect(() => {
    if (focusedId === null) return;
    const index = entriesRef.current.findIndex((e) => e.entryId === focusedId);
    if (index >= 0) virtualizer.scrollToIndex(index, { align: 'auto' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedId]);

  // Drag across rows (starting on a row's empty space) to select a range.
  const drag = useRef<{ base: Selection; fromId: string; fromIndex: number; moved: boolean } | null>(null);
  const indexAt = (clientY: number) => {
    const el = parentRef.current!;
    const y = clientY - el.getBoundingClientRect().top + el.scrollTop;
    return Math.min(Math.max(Math.floor(y / ROW_HEIGHT), 0), entries.length - 1);
  };

  // Stable across renders, so rows that didn't change skip re-rendering (Row is memoized).
  const latest = useRef({ controller, onFocusRow });
  latest.current = { controller, onFocusRow };
  const onCheck = useCallback((entryId: string, shiftKey: boolean) => {
    const { controller: c, onFocusRow: focus } = latest.current;
    if (shiftKey) c.selectRange(entryId);
    else c.toggle(entryId);
    focus(entryId);
  }, []);

  return (
    <div
      className="list"
      ref={parentRef}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const t = e.target as HTMLElement;
        if (t.closest('input, a, button, [data-handle]')) return;
        const row = t.closest<HTMLElement>('.row');
        const fromId = row?.dataset.entryId;
        if (!fromId) return;
        drag.current = { base: state.selection, fromId, fromIndex: entries.findIndex((x) => x.entryId === fromId), moved: false };
        parentRef.current?.setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d === null || entries.length === 0) return;
        if (e.buttons === 0) {
          // the button was released somewhere we didn't hear about
          drag.current = null;
          return;
        }
        const index = indexAt(e.clientY);
        if (index !== d.fromIndex || d.moved) {
          d.moved = true;
          controller.dragSelect(d.base, d.fromId, entries[index]!.entryId);
        }
        const el = parentRef.current!;
        const rect = el.getBoundingClientRect();
        if (e.clientY < rect.top + EDGE_PX) el.scrollTop -= 16;
        else if (e.clientY > rect.bottom - EDGE_PX) el.scrollTop += 16;
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        parentRef.current?.releasePointerCapture?.(e.pointerId);
        // a click on a row's empty space (no drag across rows) toggles it, Shift-click selects a range
        if (d !== null && !d.moved) onCheck(d.fromId, e.shiftKey);
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onDragStart={(e) => {
        const handle = (e.target as HTMLElement).closest('[data-handle]');
        const row = handle?.closest<HTMLElement>('.row');
        if (!canReorder || !row?.dataset.videoId || !row.dataset.entryId) return;
        drag.current = null;
        const entryId = row.dataset.entryId;
        const ids = state.selection.ids.has(entryId)
          ? entries.filter((x) => state.selection.ids.has(x.entryId)).map((x) => x.videoId)
          : [row.dataset.videoId];
        e.dataTransfer.setData(ROW_DRAG_TYPE, JSON.stringify(ids));
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(e) => {
        if (!Array.from(e.dataTransfer.types).includes(ROW_DRAG_TYPE)) return;
        e.preventDefault();
        e.stopPropagation();
        const row = (e.target as HTMLElement).closest<HTMLElement>('.row');
        setDropTarget(row?.dataset.videoId ?? null);
      }}
      onDragLeave={() => setDropTarget(null)}
      onDrop={(e) => {
        const raw = e.dataTransfer.getData(ROW_DRAG_TYPE);
        if (!raw) return;
        e.preventDefault();
        e.stopPropagation();
        const row = (e.target as HTMLElement).closest<HTMLElement>('.row');
        const before = row?.dataset.videoId;
        setDropTarget(null);
        const ids = JSON.parse(raw) as string[];
        if (before && !ids.includes(before)) controller.move(ids, { before });
      }}
    >
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => {
          const e = entries[item.index]!;
          return (
            <Row
              key={e.entryId}
              entry={e}
              top={item.start}
              selected={state.selection.ids.has(e.entryId)}
              pending={state.pendingRemoval.has(e.entryId)}
              isNew={state.newIds.has(e.videoId)}
              focused={e.entryId === focusedId}
              draggable={canReorder}
              dropBefore={dropTarget === e.videoId}
              onCheck={onCheck}
            />
          );
        })}
      </div>
    </div>
  );
}
