// The left column of the Watch Later page: Watch Later, then the user's lists as a tree with counts.
// The one shown in the grid is highlighted.

import { IconPlaylist } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { fmt } from '../manager/format';
import { LIST_COLORS } from '../manager/theme';
import type { Snapshot } from '../phonelink/protocol';
import type { PhoneView } from './views';

export interface ListColumnProps {
  snapshot: Snapshot;
  view: PhoneView;
  onSelect(view: PhoneView): void;
  /** shown at the bottom: Live, Working or View only */
  status?: ReactNode;
}

export function ListColumn({ snapshot: s, view, onSelect, status }: ListColumnProps) {
  const wlOn = view.kind === 'wl';
  return (
    <aside className="p-col" aria-label="Lists">
      <button type="button" className={'p-col-item p-col-wl' + (wlOn ? ' p-on' : '')} aria-pressed={wlOn} onClick={() => onSelect({ kind: 'wl' })}>
        <IconPlaylist size={20} aria-hidden="true" />
        <span className="p-col-name">Watch Later</span>
        <span className="p-col-count">{fmt(s.wl.total)}</span>
      </button>
      {s.lists.length > 0 && <div className="p-col-label">Lists</div>}
      {s.lists.length === 0 && <div className="p-col-none">No lists yet</div>}
      {s.lists.map((l) => {
        const on = view.kind === 'list' && view.id === l.id;
        return (
          <button
            key={l.id}
            type="button"
            className={'p-col-item' + (on ? ' p-on' : '') + (l.archive ? ' p-col-archive' : '')}
            style={{ paddingLeft: 12 + l.depth * 14 }}
            aria-pressed={on}
            onClick={() => onSelect({ kind: 'list', id: l.id })}
          >
            <span className="p-dot" style={{ background: LIST_COLORS[l.color % LIST_COLORS.length] }} aria-hidden="true" />
            <span className="p-col-name">{l.title}</span>
            {l.count !== null && <span className="p-col-count">{fmt(l.count)}</span>}
          </button>
        );
      })}
      {status !== undefined && <div className="p-col-status">{status}</div>}
    </aside>
  );
}
