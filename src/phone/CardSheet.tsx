// A video's actions, filling its own card: it slides up over the card when the title is tapped.

import { IconCheck, IconFolderPlus, IconFolderShare, IconPlayerPlayFilled, IconTrash, IconX } from '@tabler/icons-react';
import type { PhoneVideo } from '../phonelink/protocol';

export type Action = { kind: 'play' } | { kind: 'remove' } | { kind: 'watched'; on: boolean } | { kind: 'pick'; mode: 'add' | 'move' };

export interface CardSheetProps {
  video: PhoneVideo;
  watched: boolean;
  /** Watch Later offers Move; a list only Add */
  inList: boolean;
  canWrite: boolean;
  onAction(a: Action): void;
  onClose(): void;
}

export function CardSheet({ video: v, watched, inList, canWrite, onAction, onClose }: CardSheetProps) {
  return (
    <div className="p-sheet" role="group" aria-label="Video actions">
      <div className="p-sheet-head">
        <span className="p-sheet-title">{v.available ? v.title || 'Untitled' : 'Unavailable video'}</span>
        <button type="button" className="p-sheet-close" aria-label="Close" onClick={onClose}>
          <IconX size={18} />
        </button>
      </div>
      <button type="button" className="p-sheet-play" aria-label="Play on laptop" disabled={!v.available} onClick={() => onAction({ kind: 'play' })}>
        <IconPlayerPlayFilled size={18} /> Play on laptop
      </button>
      <div className="p-sheet-grid">
        <button type="button" className="p-sheet-btn" aria-label="Add to list" disabled={!canWrite} onClick={() => onAction({ kind: 'pick', mode: 'add' })}>
          <IconFolderPlus size={18} /> Add
        </button>
        {!inList && (
          <button type="button" className="p-sheet-btn" aria-label="Move to list" disabled={!canWrite} onClick={() => onAction({ kind: 'pick', mode: 'move' })}>
            <IconFolderShare size={18} /> Move
          </button>
        )}
        <button type="button" className={'p-sheet-btn' + (watched ? ' p-qon' : '')} aria-label={watched ? 'Unwatched' : 'Watched'} disabled={!canWrite} onClick={() => onAction({ kind: 'watched', on: !watched })}>
          <IconCheck size={18} /> {watched ? 'Unwatched' : 'Watched'}
        </button>
        <button type="button" className="p-sheet-btn p-danger" aria-label="Remove" disabled={!canWrite} onClick={() => onAction({ kind: 'remove' })}>
          <IconTrash size={18} /> Remove
        </button>
      </div>
    </div>
  );
}
