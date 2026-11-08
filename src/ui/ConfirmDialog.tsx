import { useEffect, useRef, type KeyboardEvent } from 'react';

export function ConfirmDialog(p: {
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  // The safe choice has focus, so a stray Enter cancels instead of removing.
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape') p.onCancel();
    if (e.key === 'Tab') {
      // keep focus inside the dialog
      e.preventDefault();
      const next = document.activeElement === cancelRef.current ? confirmRef.current : cancelRef.current;
      next?.focus();
    }
  };
  return (
    <div className="overlay" role="dialog" aria-modal="true" onKeyDown={onKeyDown}>
      <div className="dialog">
        <h2>{p.title}</h2>
        <p>{p.body}</p>
        <div className="actions">
          <button type="button" ref={cancelRef} onClick={p.onCancel}>
            Cancel
          </button>
          <button type="button" className="danger" ref={confirmRef} onClick={p.onConfirm}>
            {p.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
