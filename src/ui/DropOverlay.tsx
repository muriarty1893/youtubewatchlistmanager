export const ROW_DRAG_TYPE = 'application/x-wlm-entry';

export function DropOverlay() {
  return (
    <div className="overlay">
      <div className="drop">Drop to add to Watch Later</div>
    </div>
  );
}

/** A drag from outside carrying links (not one of our own row drags). */
export function isLinkDrag(types: readonly string[] | DOMStringList | undefined): boolean {
  if (!types) return false;
  const list = Array.from(types as ArrayLike<string>);
  return !list.includes(ROW_DRAG_TYPE) && (list.includes('text/uri-list') || list.includes('text/plain'));
}
