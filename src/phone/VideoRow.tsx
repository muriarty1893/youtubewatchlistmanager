// One video row: a thumb that plays on the laptop when tapped, title, channel · published, duration, watched tick, copies, pending.

import { IconCheck, IconPlayerPlayFilled } from '@tabler/icons-react';
import { formatDuration, thumbFor } from '../manager/format';
import type { PhoneVideo } from '../phonelink/protocol';

export const ROW_HEIGHT = 84;

export interface VideoRowProps {
  video: PhoneVideo;
  watched: boolean;
  pending: boolean;
  selected: boolean | null;
  /** being sent to the laptop right now */
  playing?: boolean;
}

export function VideoRow({ video: v, watched, pending, selected, playing = false }: VideoRowProps) {
  const meta = [v.channelName, v.publishedText].filter((x) => x !== null && x !== '').join(' · ');
  return (
    <>
      {selected !== null && <span className={'p-check' + (selected ? ' p-on' : '')} aria-label={selected ? 'Selected' : 'Not selected'} />}
      <span className={'p-thumb' + (playing ? ' p-sending' : '')} aria-label={`Play ${v.title}`} role="button">
        {v.available ? <img src={thumbFor(v.videoId, v.thumbnailUrl)} alt="" loading="lazy" decoding="async" /> : <span className="p-thumb-empty" />}
        {selected === null && (
          <span className="p-play-badge" aria-hidden="true">
            <IconPlayerPlayFilled size={20} />
          </span>
        )}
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
