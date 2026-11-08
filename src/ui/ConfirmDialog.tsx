import { useEffect, useRef } from 'react';

export function ConfirmDialog(p: {
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => confirmRef.current?.focus(), []);
  return (
    <div className="overlay" role="dialog" aria-modal="true" onKeyDown={(e) => e.key === 'Escape' && p.onCancel()}>
      <div className="dialog">
        <h2>{p.title}</h2>
        <p>{p.body}</p>
        <div className="actions">
          <button type="button" onClick={p.onCancel}>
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
