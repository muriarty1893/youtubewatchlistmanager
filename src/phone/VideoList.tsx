// A virtualized list of video rows. A tap on the thumbnail plays the video on the laptop, a tap elsewhere
// opens it (in selection mode either one toggles); a long press of 450 ms without moving more than 8 px
// starts selection.

import { useVirtualizer } from '@tanstack/react-virtual';
import { useRef, type PointerEvent } from 'react';
import type { PhoneVideo } from '../phonelink/protocol';
import { ROW_HEIGHT, VideoRow } from './VideoRow';

export interface VideoListProps {
  videos: PhoneVideo[];
  watched: ReadonlySet<string>;
  pendingIds: ReadonlySet<string>;
  /** null: not in selection mode */
  selection: ReadonlySet<string> | null;
  onOpen(v: PhoneVideo): void;
  onPlay(v: PhoneVideo): void;
  playing?: string | null;
  onLongPress(v: PhoneVideo): void;
  onToggle(v: PhoneVideo): void;
  /** tests: a fixed viewport instead of measuring */
  initialRect?: { width: number; height: number } | undefined;
}

const LONG_PRESS_MS = 450;
const MOVE_PX = 8;

export function VideoList(p: VideoListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> | null; long: boolean } | null>(null);
  const virtualizer = useVirtualizer({
    count: p.videos.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 6,
    paddingEnd: 96,
    ...(p.initialRect
      ? {
          initialRect: p.initialRect,
          observeElementRect: (_: unknown, cb: (r: { width: number; height: number }) => void) => {
            cb(p.initialRect!);
            return () => {};
          },
        }
      : {}),
  });

  const down = (v: PhoneVideo) => (e: PointerEvent) => {
    const timer = setTimeout(() => {
      if (press.current) {
        press.current.long = true;
        press.current.timer = null;
        p.onLongPress(v);
      }
    }, LONG_PRESS_MS);
    press.current = { x: e.clientX, y: e.clientY, timer, long: false };
  };
  const move = (e: PointerEvent) => {
    const pr = press.current;
    if (pr?.timer && Math.hypot(e.clientX - pr.x, e.clientY - pr.y) > MOVE_PX) {
      clearTimeout(pr.timer);
      press.current = null; // a scroll, not a press
    }
  };
  const up = (v: PhoneVideo) => (e: PointerEvent) => {
    const pr = press.current;
    press.current = null;
    if (!pr) return;
    if (pr.timer) clearTimeout(pr.timer);
    if (pr.long) return;
    if (p.selection !== null) p.onToggle(v);
    else if ((e.target as Element).closest?.('.p-thumb')) p.onPlay(v);
    else p.onOpen(v);
  };
  const cancel = () => {
    if (press.current?.timer) clearTimeout(press.current.timer);
    press.current = null;
  };

  return (
    <div ref={scrollRef} className="p-list">
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => {
          const v = p.videos[item.index]!;
          return (
            <div
              key={v.entryId}
              data-row={v.videoId}
              className={'p-row' + (p.selection?.has(v.videoId) ? ' p-selected' : '')}
              style={{ position: 'absolute', top: 0, left: 0, right: 0, height: ROW_HEIGHT, transform: `translateY(${item.start}px)` }}
              onPointerDown={down(v)}
              onPointerMove={move}
              onPointerUp={up(v)}
              onPointerCancel={cancel}
              onContextMenu={(e) => e.preventDefault()}
            >
              <VideoRow video={v} watched={p.watched.has(v.videoId)} pending={p.pendingIds.has(v.videoId)} selected={p.selection === null ? null : p.selection.has(v.videoId)} playing={p.playing === v.videoId} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
