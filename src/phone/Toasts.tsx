// Short notes after each change, with Undo when the change can be undone.

export interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error';
  undo?: () => void;
}

export function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="p-toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={'p-toast' + (t.tone === 'error' ? ' p-error' : '')}>
          <span>{t.text}</span>
          {t.undo && (
            <button type="button" className="p-undo" onClick={t.undo}>
              Undo
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
