import { fmt } from '../manager/format';

export function SelectionBar(p: {
  count: number;
  onRemove: () => void;
  onMoveTop: () => void;
  onMoveBottom: () => void;
  onClear: () => void;
}) {
  if (p.count === 0) return null;
  return (
    <div className="selbar">
      <span>{fmt(p.count)} selected</span>
      <button type="button" className="danger" onClick={p.onRemove}>
        Remove
      </button>
      <button type="button" onClick={p.onMoveTop}>
        Move to top
      </button>
      <button type="button" onClick={p.onMoveBottom}>
        Move to bottom
      </button>
      <button type="button" onClick={p.onClear}>
        Clear
      </button>
    </div>
  );
}
