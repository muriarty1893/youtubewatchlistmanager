export { ROW_DRAG_TYPE, isLinkDrag } from '../manager/dnd';

export function DropOverlay() {
  return (
    <div className="overlay">
      <div className="drop">Drop to add to Watch Later</div>
    </div>
  );
}
