import { useElementSize, useMergedRef } from '@mantine/hooks';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { AppState, Controller } from '../app/controller';
import type { Row } from '../app/types';
import type { ViewItem } from '../order/order';
import { DIVIDER_DRAG_TYPE, DividerLine } from './DividerLine';
import { ROW_DRAG_TYPE } from './dnd';
import { NO_MARKS, type ListMark } from './listMarks';
import { useRowGestures } from './useRowGestures';
import type { RowActions } from './VideoActions';
import { VideoCard } from './VideoCard';
import classes from './VideoGrid.module.css';

const CARD_MIN = 240;
const GAP = 16;
const PAD_X = 20;
/** title (2 lines), channel line, chips and paddings under the 16:9 thumbnail */
const CARD_TEXT = 92;
const DIVIDER_HEIGHT = 44;

/** How many cards of at least 240px, 16px apart, fit in `width`. */
export function gridColumns(width: number): number {
  return Math.max(1, Math.floor((width + GAP) / (CARD_MIN + GAP)));
}

export interface VideoViewProps {
  controller: Controller;
  state: AppState;
  entries: Row[];
  /** the rows with the bookmark lines between them */
  items: Array<ViewItem<Row>>;
  /** videoId → the lists it is in */
  marks: Map<string, ListMark[]>;
  /** entries waiting to be removed from what is open */
  removing: ReadonlySet<string>;
  focusedId: string | null;
  onFocusRow: (entryId: string) => void;
  initialRect?: { width: number; height: number } | undefined;
  /** videos and bookmarks can be dragged into a new place */
  canReorder: boolean;
  /** something of ours was dropped before `key` (an entryId, or `div:<id>`; null: the end) */
  onDropAt: (data: DataTransfer, key: string | null) => void;
  onRenameDivider: (id: string) => void;
  onDeleteDivider: (id: string) => void;
  /** videos in more than one place → where */
  dupes?: Map<string, string[]> | undefined;
  /** the buttons under each video */
  actions?: RowActions | undefined;
  /** a bookmark to scroll to (n changes on every jump) */
  jump?: { id: string; n: number } | null | undefined;
}

/** What a drag is over: a card or row (its entryId) or a bookmark (`div:<id>`). */
export function dropKeyOf(target: EventTarget): string | null {
  const el = target as HTMLElement;
  const div = el.closest<HTMLElement>('[data-divider-id]');
  if (div) return `div:${div.dataset.dividerId}`;
  return el.closest<HTMLElement>('[data-entry-id]')?.dataset.entryId ?? null;
}

/** Scrolls to a bookmark when asked. */
export function useJump(jump: VideoViewProps['jump'], items: Array<ViewItem<Row>>, scrollTo: (index: number) => void, indexOfItem: (i: number) => number = (i) => i) {
  const latest = useRef({ items, scrollTo, indexOfItem });
  latest.current = { items, scrollTo, indexOfItem };
  useEffect(() => {
    if (!jump) return;
    const { items: its, scrollTo: go, indexOfItem: map } = latest.current;
    const i = its.findIndex((it) => it.kind === 'divider' && it.id === jump.id);
    if (i >= 0) go(map(i));
  }, [jump]);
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

type GridLine = { kind: 'cards'; rows: Row[] } | { kind: 'divider'; id: string; name: string; item: number };

export function VideoGrid(p: VideoViewProps) {
  const { controller, state, entries, items, marks, removing, focusedId, onFocusRow, initialRect, canReorder } = p;
  const scrollRef = useRef<HTMLDivElement>(null);
  const { ref: sizeRef, width: measured } = useElementSize<HTMLDivElement>();
  const ref = useMergedRef(scrollRef, sizeRef);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const inner = Math.max(0, (initialRect?.width ?? measured) - 2 * PAD_X);
  const cols = gridColumns(inner);
  const cardWidth = (inner - (cols - 1) * GAP) / cols;
  const rowHeight = Math.round((Math.max(cardWidth, CARD_MIN) * 9) / 16) + CARD_TEXT + GAP;

  // cards in rows of `cols`; a bookmark line ends a row and starts a new one
  const { lines, lineOfEntry, lineOfItem } = useMemo(() => {
    const out: GridLine[] = [];
    const ofEntry = new Map<string, number>();
    const ofItem: number[] = [];
    let current: Row[] | null = null;
    items.forEach((it, i) => {
      if (it.kind === 'divider') {
        current = null;
        out.push({ kind: 'divider', id: it.id, name: it.name, item: i });
      } else {
        if (current === null || current.length === cols) {
          current = [];
          out.push({ kind: 'cards', rows: current });
        }
        current.push(it.row);
        ofEntry.set(it.row.entryId, out.length - 1);
      }
      ofItem.push(out.length - 1);
    });
    return { lines: out, lineOfEntry: ofEntry, lineOfItem: ofItem };
  }, [items, cols]);

  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (lines[i]?.kind === 'divider' ? DIVIDER_HEIGHT : rowHeight),
    overscan: 3,
    // room to scroll the last cards out from under the floating selection bar
    paddingEnd: 96,
    ...fixedRect(initialRect),
  });
  useEffect(() => virtualizer.measure(), [virtualizer, rowHeight, lines]);

  // Scroll to the focused card only when focus moves, not on every list change.
  const lineRef = useRef(lineOfEntry);
  lineRef.current = lineOfEntry;
  useEffect(() => {
    if (focusedId === null) return;
    const line = lineRef.current.get(focusedId);
    if (line !== undefined) virtualizer.scrollToIndex(line, { align: 'auto' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedId]);
  useJump(p.jump, items, (i) => virtualizer.scrollToIndex(i, { align: 'start' }), (i) => lineOfItem[i] ?? 0);

  const { onCheck, handlers } = useRowGestures(controller, entries, state.selection, onFocusRow);
  const isOurs = (e: DragEvent<HTMLElement>) => {
    const types = Array.from(e.dataTransfer.types);
    return types.includes(ROW_DRAG_TYPE) || types.includes(DIVIDER_DRAG_TYPE);
  };

  return (
    <div
      ref={ref}
      className={classes.scroller}
      data-scroller
      {...handlers}
      onDragStart={(e) => {
        // cards drag to the sidebar's lists, or to a new place: the selected videos, or this one
        const card = (e.target as HTMLElement).closest<HTMLElement>('[data-entry-id]');
        const { entryId, videoId } = card?.dataset ?? {};
        if (!entryId || !videoId) return;
        const sel = state.selection.ids;
        const ids = sel.has(entryId) ? entries.filter((x) => sel.has(x.entryId) && !x.adding).map((x) => x.videoId) : [videoId];
        e.dataTransfer.setData(ROW_DRAG_TYPE, JSON.stringify(ids));
        e.dataTransfer.effectAllowed = 'copyMove';
      }}
      onDragOver={(e) => {
        if (!canReorder || !isOurs(e)) return;
        e.preventDefault();
        setDropTarget(dropKeyOf(e.target));
      }}
      onDragLeave={() => setDropTarget(null)}
      onDragEnd={() => setDropTarget(null)}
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
          const line = lines[v.index]!;
          if (line.kind === 'divider') {
            return (
              <DividerLine
                key={`div:${line.id}`}
                id={line.id}
                name={line.name}
                top={v.start}
                height={DIVIDER_HEIGHT}
                movable={canReorder}
                dropBefore={dropTarget === `div:${line.id}`}
                onRename={p.onRenameDivider}
                onDelete={p.onDeleteDivider}
              />
            );
          }
          return (
            <div key={v.key} className={classes.row} style={{ transform: `translateY(${v.start}px)`, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
              {line.rows.map((e) => (
                <VideoCard
                  key={e.entryId}
                  entry={e}
                  selected={state.selection.ids.has(e.entryId)}
                  pending={e.adding ? 'adding' : removing.has(e.entryId) ? 'removing' : null}
                  isNew={state.newIds.has(e.videoId)}
                  focused={e.entryId === focusedId}
                  marks={marks.get(e.videoId) ?? NO_MARKS}
                  dropBefore={dropTarget === e.entryId}
                  watched={state.watched.has(e.videoId)}
                  actions={p.actions}
                  places={p.dupes?.get(e.videoId)}
                  note={state.notes[e.videoId]}
                  onCheck={onCheck}
                />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
