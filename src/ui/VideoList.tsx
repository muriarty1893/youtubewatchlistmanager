import { useVirtualizer } from '@tanstack/react-virtual';
import { useRef } from 'react';
import type { AppState, Controller } from '../app/controller';
import type { Entry } from '../youtube/types';
import { Row } from './Row';

export const ROW_HEIGHT = 72;

export interface VideoListProps {
  controller: Controller;
  state: AppState;
  entries: Entry[];
  initialRect?: { width: number; height: number } | undefined;
}

export function VideoList({ controller, state, entries, initialRect }: VideoListProps) {
  const parentRef = useRef<HTMLDivElement>(null);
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
  const onCheck = (entryId: string, shiftKey: boolean) => {
    if (shiftKey) controller.selectRange(entryId);
    else controller.toggle(entryId);
  };
  return (
    <div className="list" ref={parentRef}>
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
              focused={false}
              draggable={false}
              dropBefore={false}
              onCheck={onCheck}
            />
          );
        })}
      </div>
    </div>
  );
}
