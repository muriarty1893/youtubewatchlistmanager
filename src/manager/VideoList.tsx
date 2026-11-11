import { useVirtualizer } from '@tanstack/react-virtual';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent } from 'react';
import { DIVIDER_DRAG_TYPE, DividerLine } from './DividerLine';
import { ROW_DRAG_TYPE } from './dnd';
import { NO_MARKS } from './listMarks';
import { useRowGestures } from './useRowGestures';
import { dropKeyOf, fixedRect, useJump, type VideoViewProps } from './VideoGrid';
import classes from './VideoGrid.module.css';
import { VideoRow } from './VideoRow';

export const ROW_HEIGHT = 64;
export const DIVIDER_HEIGHT = 40;
const EDGE_PX = 40;

export function VideoList(p: VideoViewProps) {
  const { controller, state, entries, items, marks, removing, focusedId, onFocusRow, initialRect, canReorder } = p;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const sizeOf = useCallback((i: number) => (items[i]?.kind === 'divider' ? DIVIDER_HEIGHT : ROW_HEIGHT), [items]);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: sizeOf,
    overscan: 10,
    // room to scroll the last cards out from under the floating selection bar
    paddingEnd: 96,
    ...fixedRect(initialRect),
  });
  useEffect(() => virtualizer.measure(), [virtualizer, items]);

  /** where each item starts, and which row each item is (or follows) */
  const layout = useMemo(() => {
    const starts: number[] = [];
    const rowAt: number[] = [];
    let y = 0;
    let lastRow = 0;
    items.forEach((it, i) => {
      starts.push(y);
      y += sizeOf(i);
      if (it.kind === 'row') lastRow = it.index;
      rowAt.push(it.kind === 'row' ? it.index : lastRow);
    });
    return { starts, rowAt };
  }, [items, sizeOf]);
  const itemOfEntry = useMemo(() => new Map(items.flatMap((it, i) => (it.kind === 'row' ? [[it.row.entryId, i] as const] : []))), [items]);

  // Scroll to the focused row only when focus moves, not on every list change.
  const focusRef = useRef(itemOfEntry);
  focusRef.current = itemOfEntry;
  useEffect(() => {
    if (focusedId === null) return;
    const index = focusRef.current.get(focusedId);
    if (index !== undefined) virtualizer.scrollToIndex(index, { align: 'auto' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedId]);
  useJump(p.jump, items, (i) => virtualizer.scrollToIndex(i, { align: 'start' }));

  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const indexAt = useCallback((e: PointerEvent<HTMLElement>) => {
    const el = scrollRef.current!;
    const y = e.clientY - el.getBoundingClientRect().top + el.scrollTop;
    const { starts, rowAt } = layoutRef.current;
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid]! <= y) lo = mid;
      else hi = mid - 1;
    }
    return rowAt[Math.max(lo, 0)] ?? 0;
  }, []);
  const autoScroll = useCallback((e: PointerEvent<HTMLElement>) => {
    const el = scrollRef.current!;
    const rect = el.getBoundingClientRect();
    if (e.clientY < rect.top + EDGE_PX) el.scrollTop -= 16;
    else if (e.clientY > rect.bottom - EDGE_PX) el.scrollTop += 16;
  }, []);
  const { onCheck, handlers } = useRowGestures(controller, entries, state.selection, onFocusRow, { indexAt, autoScroll });

  const rowOf = (e: DragEvent<HTMLElement>) => (e.target as HTMLElement).closest<HTMLElement>('[data-row]');
  const isOurs = (e: DragEvent<HTMLElement>) => {
    const types = Array.from(e.dataTransfer.types);
    return types.includes(ROW_DRAG_TYPE) || types.includes(DIVIDER_DRAG_TYPE);
  };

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
          ? entries.filter((x) => state.selection.ids.has(x.entryId) && !x.adding).map((x) => x.videoId)
          : [row.dataset.videoId];
        e.dataTransfer.setData(ROW_DRAG_TYPE, JSON.stringify(ids));
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(e) => {
        if (!canReorder || !isOurs(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setDropTarget(dropKeyOf(e.target));
      }}
      onDragLeave={() => setDropTarget(null)}
      onDrop={(e) => {
        setDropTarget(null);
        if (!canReorder || !isOurs(e)) return;
        e.preventDefault();
        e.stopPropagation();
        p.onDropAt(e.dataTransfer, dropKeyOf(e.target));
      }}
    >
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((v) => {
          const it = items[v.index]!;
          if (it.kind === 'divider') {
            return (
              <DividerLine
                key={`div:${it.id}`}
                id={it.id}
                name={it.name}
                top={v.start}
                height={DIVIDER_HEIGHT}
                movable={canReorder}
                dropBefore={dropTarget === `div:${it.id}`}
                onRename={p.onRenameDivider}
                onDelete={p.onDeleteDivider}
              />
            );
          }
          const e = it.row;
          return (
            <VideoRow
              key={e.entryId}
              entry={e}
              top={v.start}
              selected={state.selection.ids.has(e.entryId)}
              pending={e.adding ? 'adding' : removing.has(e.entryId) ? 'removing' : null}
              marks={marks.get(e.videoId) ?? NO_MARKS}
              isNew={state.newIds.has(e.videoId)}
              focused={e.entryId === focusedId}
              canReorder={canReorder}
              dropBefore={dropTarget === e.entryId}
              watched={state.watched.has(e.videoId)}
              actions={p.actions}
              places={p.dupes?.get(e.videoId)}
              note={state.notes[e.videoId]}
              onCheck={onCheck}
            />
          );
        })}
      </div>
    </div>
  );
}
