// Drag-and-drop types shared by the list (row reordering) and the app (dropping links to add).

export const ROW_DRAG_TYPE = 'application/x-wlm-entry';

/** A drag from outside carrying links (not one of our own row drags). */
export function isLinkDrag(types: readonly string[] | DOMStringList | undefined): boolean {
  if (!types) return false;
  const list = Array.from(types as ArrayLike<string>);
  return !list.includes(ROW_DRAG_TYPE) && (list.includes('text/uri-list') || list.includes('text/plain'));
}
