// The user's lists as a tree, with counts.

import { LIST_COLORS } from '../manager/theme';
import type { PhoneList } from '../phonelink/protocol';

export function ListsScreen({ lists, onOpen }: { lists: PhoneList[]; onOpen(id: string): void }) {
  if (lists.length === 0) return <div className="p-empty">No lists yet. Make one in the manager on the laptop.</div>;
  return (
    <div className="p-lists">
      <div className="p-title p-screen-title">Lists</div>
      {lists.map((l) => (
        <button key={l.id} type="button" className="p-list-row" style={{ paddingLeft: 16 + l.depth * 18 }} onClick={() => onOpen(l.id)}>
          <span className="p-dot" style={{ background: LIST_COLORS[l.color % LIST_COLORS.length] }} />
          <span className="p-list-name">{l.title}</span>
          {l.count !== null && <span className="p-list-count">{l.count}</span>}
        </button>
      ))}
    </div>
  );
}
