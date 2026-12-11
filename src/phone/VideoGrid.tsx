// The videos as cards, three to a row, drawn only near the screen. On a card: a tap on the thumbnail
// plays it on the laptop, a tap elsewhere opens it, and three quick buttons act on it at once. A long
// press (450 ms, moving less than 8 px) starts selection; then a tap toggles and the buttons hide.

import { IconCheck, IconFolderPlus, IconFolderShare, IconTrash } from '@tabler/icons-react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { formatDuration, thumbFor } from '../manager/format';
import { CardSheet, type Action } from './CardSheet';
import type { PhoneVideo } from '../phonelink/protocol';

export type QuickAction = 'watched' | 'pick' | 'remove';

export interface VideoGridProps {
  videos: PhoneVideo[];
  watched: ReadonlySet<string>;
  pendingIds: ReadonlySet<string>;
  /** null: not in selection mode */
  selection: ReadonlySet<string> | null;
  /** a list's grid adds to lists; Watch Later's moves */
  inList: boolean;
  canWrite: boolean;
  playing: string | null;
  /** a tap on the title (or anywhere but the thumbnail): fill the card with its actions */
  onOpen(v: PhoneVideo): void;
  /** the card showing its actions, by entry id */
  expanded: string | null;
  onAction(v: PhoneVideo, a: Action): void;
  onCloseSheet(): void;
  onPlay(v: PhoneVideo): void;
  onQuick(v: PhoneVideo, a: QuickAction): void;
  onLongPress(v: PhoneVideo): void;
  onToggle(v: PhoneVideo): void;
  /** tests: a fixed viewport instead of measuring */
  initialRect?: { width: number; height: number } | undefined;
}

const COLUMNS = 3;
const PAD = 16;
const GAP = 14;
/** title (2 lines), meta, buttons and the gaps between them */
const INFO = 128;
const ROW_GAP = 18;
const LONG_PRESS_MS = 450;
const MOVE_PX = 8;

export function VideoGrid(p: VideoGridProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(p.initialRect?.width ?? 0);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (p.initialRect || !el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, [p.initialRect]);
  const cardW = Math.max(120, ((width || 600) - 2 * PAD - (COLUMNS - 1) * GAP) / COLUMNS);
  const rowH = Math.round((cardW * 9) / 16) + INFO + ROW_GAP;
  const rows = Math.ceil(p.videos.length / COLUMNS);

  const virtualizer = useVirtualizer({
    count: rows,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowH,
    overscan: 2,
    paddingStart: 12,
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
  useLayoutEffect(() => virtualizer.measure(), [rowH, virtualizer]);

  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> | null; long: boolean } | null>(null);
  const down = (v: PhoneVideo) => (e: PointerEvent) => {
    if ((e.target as Element).closest?.('button, .p-sheet')) return;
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
    <div ref={scrollRef} className="p-grid">
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => (
          <div
            key={item.index}
            data-grid-row={item.index}
            className="p-grid-row"
            style={{ position: 'absolute', top: 0, left: PAD, right: PAD, height: rowH - ROW_GAP, transform: `translateY(${item.start}px)`, gap: GAP }}
          >
            {p.videos.slice(item.index * COLUMNS, item.index * COLUMNS + COLUMNS).map((v) => {
              const selected = p.selection?.has(v.videoId) ?? false;
              const watched = p.watched.has(v.videoId);
              const meta = [v.channelName, v.publishedText].filter((x) => x !== null && x !== '').join(' · ');
              return (
                <div
                  key={v.entryId}
                  data-row={v.videoId}
                  className={'p-vcard' + (selected ? ' p-selected' : '') + (p.expanded === v.entryId ? ' p-open' : '')}
                  style={{ width: cardW }}
                  onPointerDown={down(v)}
                  onPointerMove={move}
                  onPointerUp={up(v)}
                  onPointerCancel={cancel}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  <div className={'p-thumb' + (p.playing === v.videoId ? ' p-sending' : '')} role="button" aria-label={`Play ${v.title}`} style={{ height: Math.round((cardW * 9) / 16) }}>
                    {v.available ? <img src={thumbFor(v.videoId, v.thumbnailUrl)} alt="" loading="lazy" decoding="async" /> : <span className="p-thumb-empty" />}
                    {p.selection !== null && <span className={'p-check' + (selected ? ' p-on' : '')} aria-label={selected ? 'Selected' : 'Not selected'} />}
                    {v.copies > 1 && <span className="p-copies">×{v.copies}</span>}
                    {watched && (
                      <span className="p-watched-tag">
                        <IconCheck size={14} /> Watched
                      </span>
                    )}
                    <span className="p-dur">{v.durationSec === null ? '—' : formatDuration(v.durationSec)}</span>
                  </div>
                  <div className={'p-row-title' + (v.available ? '' : ' p-unavailable')}>{v.available ? v.title || 'Untitled' : 'Unavailable video'}</div>
                  <div className="p-row-meta">
                    {meta}
                    {p.pendingIds.has(v.videoId) && <span className="p-pending">Changing…</span>}
                  </div>
                  {p.expanded === v.entryId && p.selection === null && (
                    <CardSheet video={v} watched={watched} inList={p.inList} canWrite={p.canWrite} onAction={(a) => p.onAction(v, a)} onClose={p.onCloseSheet} />
                  )}
                  {p.selection === null && (
                    <div className="p-qbar">
                      <button type="button" className={'p-qbtn' + (watched ? ' p-qon' : '')} aria-label={watched ? 'Mark unwatched' : 'Mark watched'} disabled={!p.canWrite} onClick={() => p.onQuick(v, 'watched')}>
                        <IconCheck size={20} />
                      </button>
                      <button type="button" className="p-qbtn" aria-label={p.inList ? 'Add to list' : 'Move to list'} disabled={!p.canWrite} onClick={() => p.onQuick(v, 'pick')}>
                        {p.inList ? <IconFolderPlus size={20} /> : <IconFolderShare size={20} />}
                      </button>
                      <button type="button" className="p-qbtn p-danger" aria-label="Remove" disabled={!p.canWrite} onClick={() => p.onQuick(v, 'remove')}>
                        <IconTrash size={20} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
