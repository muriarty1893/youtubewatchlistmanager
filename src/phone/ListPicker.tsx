// Choose the list to add or move videos to.

import { LIST_COLORS } from '../manager/theme';
import type { PhoneList } from '../phonelink/protocol';

export function ListPicker({ lists, mode, onPick, onClose }: { lists: PhoneList[]; mode: 'add' | 'move'; onPick(id: string): void; onClose(): void }) {
  return (
    <div className="p-overlay" onClick={onClose}>
      <div role="dialog" aria-label="Choose a list" className="p-picker" onClick={(e) => e.stopPropagation()}>
        <div className="p-title p-picker-title">{mode === 'move' ? 'Move to' : 'Add to'}</div>
        <div className="p-picker-lists">
          {lists.length === 0 && <div className="p-empty">No lists yet.</div>}
          {lists.map((l) => (
            <button key={l.id} type="button" className="p-list-row" style={{ paddingLeft: 16 + l.depth * 18 }} onClick={() => onPick(l.id)}>
              <span className="p-dot" style={{ background: LIST_COLORS[l.color % LIST_COLORS.length] }} />
              <span className="p-list-name">{l.title}</span>
              {l.count !== null && <span className="p-list-count">{l.count}</span>}
            </button>
          ))}
        </div>
        <button type="button" className="p-act p-picker-cancel" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
