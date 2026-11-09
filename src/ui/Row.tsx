import { memo } from 'react';
import type { Entry } from '../youtube/types';
import { formatDuration, thumbFor, watchUrl } from '../manager/format';

export interface RowProps {
  entry: Entry;
  top: number;
  selected: boolean;
  pending: boolean;
  isNew: boolean;
  focused: boolean;
  draggable: boolean;
  dropBefore: boolean;
  onCheck: (entryId: string, shiftKey: boolean) => void;
}

export const Row = memo(function Row(p: RowProps) {
  const e = p.entry;
  const cls = ['row', p.selected && 'selected', p.pending && 'pending', p.focused && 'focused', p.dropBefore && 'drop-before']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={cls} style={{ transform: `translateY(${p.top}px)` }} data-entry-id={e.entryId} data-video-id={e.videoId}>
      {p.draggable && (
        <span className="handle" draggable data-handle title="Drag to reorder">
          ⠿
        </span>
      )}
      <input
        type="checkbox"
        checked={p.selected}
        aria-label={`Select ${e.title}`}
        onChange={() => {}}
        onClick={(ev) => p.onCheck(e.entryId, ev.shiftKey)}
      />
      <span className="pos">#{e.position + 1}</span>
      <div className="thumb">
        <img src={thumbFor(e.videoId, e.thumbnailUrl)} loading="lazy" alt="" draggable={false} />
        {e.durationSec !== null && <span className="dur">{formatDuration(e.durationSec)}</span>}
        {e.progressPct !== null && <span className="progress" style={{ width: `${e.progressPct}%` }} />}
      </div>
      <div className="meta">
        <a className="title" href={watchUrl(e.videoId)} target="_blank" rel="noreferrer" draggable={false}>
          {e.title}
        </a>
        <div className="sub">
          {e.channelName ?? '—'}
          {e.publishedText && ` · ${e.publishedText}`}
          {!e.available && <span className="chip unavailable">unavailable</span>}
          {p.isNew && <span className="chip new">new</span>}
          {p.pending && <span className="chip removing">removing…</span>}
        </div>
      </div>
    </div>
  );
});
