// The bar for a selection: what to do with all of the selected videos.

export function BulkBar({ count, inList, canWrite, onRemove, onPick, onWatched, onCancel }: {
  count: number;
  inList: boolean;
  canWrite: boolean;
  onRemove(): void;
  onPick(): void;
  onWatched(): void;
  onCancel(): void;
}) {
  return (
    <div className="p-bulk">
      <span className="p-bulk-count">{count} selected</span>
      <button type="button" className="p-act p-danger" disabled={!canWrite || count === 0} onClick={onRemove}>
        Remove
      </button>
      <button type="button" className="p-act" disabled={!canWrite || count === 0} onClick={onPick}>
        {inList ? 'Add to list' : 'Move to list'}
      </button>
      <button type="button" className="p-act" disabled={!canWrite || count === 0} onClick={onWatched}>
        Watched
      </button>
      <button type="button" className="p-act" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
