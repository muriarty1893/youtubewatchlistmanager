// One video row (72 px): thumb, title, channel · published, duration, watched tick, copies, pending.

import { IconCheck } from '@tabler/icons-react';
import { formatDuration, thumbFor } from '../manager/format';
import type { PhoneVideo } from '../phonelink/protocol';

export const ROW_HEIGHT = 84;

export interface VideoRowProps {
  video: PhoneVideo;
  watched: boolean;
  pending: boolean;
  selected: boolean | null;
}

export function VideoRow({ video: v, watched, pending, selected }: VideoRowProps) {
  const meta = [v.channelName, v.publishedText].filter((x) => x !== null && x !== '').join(' · ');
  return (
    <>
      {selected !== null && <span className={'p-check' + (selected ? ' p-on' : '')} aria-label={selected ? 'Selected' : 'Not selected'} />}
      <span className="p-thumb">
        {v.available ? <img src={thumbFor(v.videoId, v.thumbnailUrl)} alt="" loading="lazy" decoding="async" /> : <span className="p-thumb-empty" />}
        <span className="p-dur">{v.durationSec === null ? '—' : formatDuration(v.durationSec)}</span>
      </span>
      <span className="p-row-text">
        <span className={'p-row-title' + (v.available ? '' : ' p-unavailable')}>{v.available ? v.title || 'Untitled' : 'Unavailable video'}</span>
        <span className="p-row-meta">
          {meta}
          {pending && <span className="p-pending">Changing…</span>}
        </span>
      </span>
      <span className="p-row-end">
        {watched && (
          <span className="p-watched" aria-label="Watched">
            <IconCheck size={18} />
          </span>
        )}
        {v.copies > 1 && <span className="p-copies">×{v.copies}</span>}
      </span>
    </>
  );
}
