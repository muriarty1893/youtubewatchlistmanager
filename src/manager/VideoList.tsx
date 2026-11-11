import { useVirtualizer } from '@tanstack/react-virtual';
import { useCallback, useEffect, useRef, useState, type DragEvent, type PointerEvent } from 'react';
import { isFiltered } from '../view/query';
import { ROW_DRAG_TYPE } from './dnd';
import { NO_MARKS } from './listMarks';
import { useRowGestures } from './useRowGestures';
import { fixedRect, type VideoViewProps } from './VideoGrid';
import classes from './VideoGrid.module.css';
import { VideoRow } from './VideoRow';

export const ROW_HEIGHT = 64;
const EDGE_PX = 40;

export function VideoList({ controller, state, entries, marks, removing, onAddBack, focusedId, onFocusRow, initialRect }: VideoViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const src = state.source;
  // Custom order in Watch Later, List order in a list: reordering is a YouTube write there
  const canReorder = state.query.sort === 'custom' && !state.query.desc && !isFiltered(state.query) && src.kind !== 'draft';
  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
    // room to scroll the last cards out from under the floating selection bar
    paddingEnd: 96,
    ...fixedRect(initialRect),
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

  const indexAt = useCallback((e: PointerEvent<HTMLElement>) => {
    const el = scrollRef.current!;
    const y = e.clientY - el.getBoundingClientRect().top + el.scrollTop;
    return Math.min(Math.max(Math.floor(y / ROW_HEIGHT), 0), entriesRef.current.length - 1);
  }, []);
  const autoScroll = useCallback((e: PointerEvent<HTMLElement>) => {
    const el = scrollRef.current!;
    const rect = el.getBoundingClientRect();
    if (e.clientY < rect.top + EDGE_PX) el.scrollTop -= 16;
    else if (e.clientY > rect.bottom - EDGE_PX) el.scrollTop += 16;
  }, []);
  const { onCheck, handlers } = useRowGestures(controller, entries, state.selection, onFocusRow, { indexAt, autoScroll });

  const rowOf = (e: DragEvent<HTMLElement>) => (e.target as HTMLElement).closest<HTMLElement>('[data-row]');

  return (
    <div
      ref={scrollRef}
      className={classes.scroller}
      data-scroller
      {...handlers}
      onDragStart={(e) => {
        const row = (e.target as HTMLElement).closest('[data-handle]') ? rowOf(e) : null;
        if (!canReorder || !row?.dataset.videoId || !row.dataset.entryId) return;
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
        setDropTarget(rowOf(e)?.dataset.videoId ?? null);
      }}
      onDragLeave={() => setDropTarget(null)}
      onDrop={(e) => {
        const raw = e.dataTransfer.getData(ROW_DRAG_TYPE);
        if (!raw) return;
        e.preventDefault();
        e.stopPropagation();
        const before = rowOf(e)?.dataset.videoId;
        const beforeEntry = rowOf(e)?.dataset.entryId;
        setDropTarget(null);
        const ids = JSON.parse(raw) as string[];
        if (!before || !beforeEntry || ids.includes(before)) return;
        if (src.kind === 'list') {
          const moved = ids.map((v) => entries.find((x) => x.videoId === v && !x.adding)?.entryId).filter((x): x is string => x !== undefined);
          if (!beforeEntry.startsWith('adding:')) controller.moveInList(src.id, moved, { before: beforeEntry });
        } else {
          controller.move(ids, { before });
        }
      }}
    >
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => {
          const e = entries[item.index]!;
          return (
            <VideoRow
              key={e.entryId}
              entry={e}
              top={item.start}
              selected={state.selection.ids.has(e.entryId)}
              pending={e.adding ? 'adding' : removing.has(e.entryId) ? 'removing' : null}
              marks={marks.get(e.videoId) ?? NO_MARKS}
              onAddBack={onAddBack}
              isNew={state.newIds.has(e.videoId)}
              focused={e.entryId === focusedId}
              canReorder={canReorder}
              dropBefore={dropTarget === e.videoId}
              onCheck={onCheck}
            />
          );
        })}
      </div>
    </div>
  );
}
