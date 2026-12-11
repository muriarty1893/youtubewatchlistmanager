// The side panel for one video: Play on the laptop first, then the changes.

import { IconCheck, IconFolderPlus, IconFolderShare, IconPlayerPlayFilled, IconTrash } from '@tabler/icons-react';
import { formatDuration, thumbFor } from '../manager/format';
import type { PhoneVideo, Snapshot } from '../phonelink/protocol';
import type { PhoneView } from './views';

export type Action = { kind: 'play' } | { kind: 'remove' } | { kind: 'watched'; on: boolean } | { kind: 'pick'; mode: 'add' | 'move' };

export interface VideoPanelProps {
  video: PhoneVideo;
  view: PhoneView;
  snapshot: Snapshot;
  canWrite: boolean;
  onAction(a: Action): void;
  onClose(): void;
}

export function VideoPanel({ video: v, view, snapshot, canWrite, onAction, onClose }: VideoPanelProps) {
  const watched = snapshot.watched.includes(v.videoId);
  const note = snapshot.notes[v.videoId];
  const meta = [v.channelName, v.durationSec === null ? null : formatDuration(v.durationSec), v.publishedText].filter((x) => x !== null && x !== '').join(' · ');
  return (
    <div className="p-overlay" onClick={onClose}>
      <div role="dialog" aria-label="Video" className="p-panel" onClick={(e) => e.stopPropagation()}>
        <div className="p-panel-thumb">{v.available ? <img src={thumbFor(v.videoId, v.thumbnailUrl, 'hq')} alt="" /> : <span className="p-thumb-empty" />}</div>
        <div className="p-panel-title">{v.available ? v.title || 'Untitled' : 'Unavailable video'}</div>
        {meta !== '' && <div className="p-panel-meta">{meta}</div>}
        {note !== undefined && (note.text !== '' || note.tags.length > 0) && (
          <div className="p-panel-note">
            {note.text}
            {note.tags.map((t) => (
              <span key={t} className="p-tag">
                #{t}
              </span>
            ))}
          </div>
        )}
        <button type="button" className="p-play" disabled={!v.available} onClick={() => onAction({ kind: 'play' })}>
          <IconPlayerPlayFilled size={22} /> Play on laptop
        </button>
        <div className="p-panel-actions">
          <button type="button" className="p-act" disabled={!canWrite} onClick={() => onAction({ kind: 'pick', mode: 'add' })}>
            <IconFolderPlus size={20} /> Add to list
          </button>
          {view.kind === 'wl' && (
            <button type="button" className="p-act" disabled={!canWrite} onClick={() => onAction({ kind: 'pick', mode: 'move' })}>
              <IconFolderShare size={20} /> Move to list
            </button>
          )}
          <button type="button" className="p-act" disabled={!canWrite} onClick={() => onAction({ kind: 'watched', on: !watched })}>
            <IconCheck size={20} /> {watched ? 'Unwatched' : 'Watched'}
          </button>
          <button type="button" className="p-act p-danger" disabled={!canWrite} onClick={() => onAction({ kind: 'remove' })}>
            <IconTrash size={20} /> Remove
          </button>
        </div>
      </div>
    </div>
  );
}
