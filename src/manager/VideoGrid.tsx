import { useElementSize, useMergedRef } from '@mantine/hooks';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useRef } from 'react';
import type { AppState, Controller } from '../app/controller';
import type { Row } from '../app/types';
import { ROW_DRAG_TYPE } from './dnd';
import { NO_MARKS, type ListMark } from './listMarks';
import { useRowGestures } from './useRowGestures';
import { VideoCard } from './VideoCard';
import classes from './VideoGrid.module.css';

const CARD_MIN = 240;
const GAP = 16;
const PAD_X = 20;
/** title (2 lines), channel line, chips and paddings under the 16:9 thumbnail */
const CARD_TEXT = 92;

/** How many cards of at least 240px, 16px apart, fit in `width`. */
export function gridColumns(width: number): number {
  return Math.max(1, Math.floor((width + GAP) / (CARD_MIN + GAP)));
}

export interface VideoViewProps {
  controller: Controller;
  state: AppState;
  entries: Row[];
  /** videoId → the lists it is in */
  marks: Map<string, ListMark[]>;
  /** entries waiting to be removed from what is open */
  removing: ReadonlySet<string>;
  /** list views: Add back for videos not in Watch Later */
  onAddBack?: ((videoId: string) => void) | undefined;
  focusedId: string | null;
  onFocusRow: (entryId: string) => void;
  initialRect?: { width: number; height: number } | undefined;
}

/** The fixed viewport tests pass in: there is no layout to measure in happy-dom. */
export function fixedRect(initialRect: VideoViewProps['initialRect']) {
  return initialRect
    ? {
        initialRect,
        observeElementRect: (_: unknown, cb: (rect: { width: number; height: number }) => void) => {
          cb(initialRect);
          return () => {};
        },
      }
    : {};
}

export function VideoGrid({ controller, state, entries, marks, removing, onAddBack, focusedId, onFocusRow, initialRect }: VideoViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { ref: sizeRef, width: measured } = useElementSize<HTMLDivElement>();
  const ref = useMergedRef(scrollRef, sizeRef);
  const inner = Math.max(0, (initialRect?.width ?? measured) - 2 * PAD_X);
  const cols = gridColumns(inner);
  const cardWidth = (inner - (cols - 1) * GAP) / cols;
  const rowHeight = Math.round((Math.max(cardWidth, CARD_MIN) * 9) / 16) + CARD_TEXT + GAP;
  const rowCount = Math.ceil(entries.length / cols);

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 3,
    // room to scroll the last cards out from under the floating selection bar
    paddingEnd: 96,
    ...fixedRect(initialRect),
  });
  useEffect(() => virtualizer.measure(), [virtualizer, rowHeight]);

  // Scroll to the focused card only when focus moves, not on every list change.
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  useEffect(() => {
    if (focusedId === null) return;
    const index = entriesRef.current.findIndex((e) => e.entryId === focusedId);
    if (index >= 0) virtualizer.scrollToIndex(Math.floor(index / cols), { align: 'auto' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedId]);

  const { onCheck, handlers } = useRowGestures(controller, entries, state.selection, onFocusRow);

  return (
    <div
      ref={ref}
      className={classes.scroller}
      data-scroller
      {...handlers}
      onDragStart={(e) => {
        // cards drag to the sidebar's lists: the selected videos, or this one
        const card = (e.target as HTMLElement).closest<HTMLElement>('[data-entry-id]');
        const { entryId, videoId } = card?.dataset ?? {};
        if (!entryId || !videoId) return;
        const sel = state.selection.ids;
        const ids = sel.has(entryId) ? entries.filter((x) => sel.has(x.entryId) && !x.adding).map((x) => x.videoId) : [videoId];
        e.dataTransfer.setData(ROW_DRAG_TYPE, JSON.stringify(ids));
        e.dataTransfer.effectAllowed = 'copy';
      }}
    >
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((row) => (
          <div key={row.key} className={classes.row} style={{ transform: `translateY(${row.start}px)`, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {entries.slice(row.index * cols, row.index * cols + cols).map((e) => (
              <VideoCard
                key={e.entryId}
                entry={e}
                selected={state.selection.ids.has(e.entryId)}
                pending={e.adding ? 'adding' : removing.has(e.entryId) ? 'removing' : null}
                isNew={state.newIds.has(e.videoId)}
                focused={e.entryId === focusedId}
                marks={marks.get(e.videoId) ?? NO_MARKS}
                onAddBack={onAddBack}
                onCheck={onCheck}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
