import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Controller } from '../app/controller';
import type { Entry } from '../youtube/types';
import { fmt, formatDuration, thumbFor, watchUrl } from '../manager/format';

const BATCH = 10;

/** One video at a time over a fixed snapshot of the filtered list. */
export function TriageView({ controller, entries, onExit }: { controller: Controller; entries: Entry[]; onExit: () => void }) {
  const [index, setIndex] = useState(0);
  const [decisions, setDecisions] = useState<ReadonlyMap<string, 'keep' | 'remove'>>(new Map());
  const [toast, setToast] = useState<string | null>(null);
  const unsent = useRef<string[]>([]);
  /** entries already sent for removal: changing their decision here is no longer possible */
  const sent = useRef(new Set<string>());
  const rootRef = useRef<HTMLDivElement>(null);
  // all batches of one triage session share one backup
  const backupGroup = useRef(`triage-${Date.now()}-${Math.random().toString(36).slice(2)}`);

  useEffect(() => rootRef.current?.focus(), []);

  const flush = () => {
    const ids = unsent.current;
    if (ids.length === 0) return;
    unsent.current = [];
    const op = controller.remove(ids, `Triage: remove ${fmt(ids.length)} video${ids.length === 1 ? '' : 's'}`, {
      backupGroup: backupGroup.current,
    });
    if (op) for (const id of ids) sent.current.add(id);
  };

  const decide = (entry: Entry, decision: 'keep' | 'remove') => {
    const wasSent = sent.current.has(entry.entryId);
    if (decision === 'keep' && wasSent) {
      // the removal is on its way: it stays a removal until it's undone from Activity
      setToast('Already sent — use Undo in Activity');
    } else {
      if (decision === 'remove' && !wasSent && !unsent.current.includes(entry.entryId)) unsent.current.push(entry.entryId);
      if (decision === 'keep') unsent.current = unsent.current.filter((id) => id !== entry.entryId);
      setDecisions((m) => new Map(m).set(entry.entryId, decision));
    }
    if (unsent.current.length >= BATCH) flush();
    const next = index + 1;
    if (next >= entries.length) flush();
    setIndex(next);
  };

  const exit = () => {
    flush();
    onExit();
  };

  const current = entries[index];
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape') return exit();
    if (current === undefined) return;
    switch (e.key) {
      case 'd':
      case 'Backspace':
        e.preventDefault();
        if (e.repeat) break; // a held key removes one video, not a run of them
        decide(current, 'remove');
        break;
      case 'k':
      case ' ':
        e.preventDefault();
        decide(current, 'keep');
        break;
      case 'ArrowLeft':
        setIndex((i) => Math.max(0, i - 1));
        setToast(null);
        break;
      case 'o':
        window.open(watchUrl(current.videoId), '_blank', 'noopener');
        break;
    }
  };

  const kept = [...decisions.values()].filter((d) => d === 'keep').length;
  const removed = decisions.size - kept;

  return (
    <div className="triage" role="dialog" aria-label="Triage" tabIndex={0} ref={rootRef} onKeyDown={onKeyDown}>
      {current === undefined ? (
        <>
          <div className="title">
            Kept {fmt(kept)} · Removed {fmt(removed)}
          </div>
          <button type="button" className="primary" onClick={exit}>
            Done
          </button>
        </>
      ) : (
        <>
          <span className="counter">
            {fmt(index + 1)} / {fmt(entries.length)}
          </span>
          <img src={thumbFor(current.videoId, null, 'hq')} alt="" />
          <div className="title">{current.title}</div>
          <div className="sub">
            {[current.channelName, formatDuration(current.durationSec), current.publishedText, current.progressPct !== null ? `${current.progressPct}% watched` : null]
              .filter(Boolean)
              .join(' · ')}
            {decisions.get(current.entryId) && ` · decided: ${decisions.get(current.entryId)}`}
          </div>
          <div className="keys">D / Backspace remove · K / Space keep · ← back · O open · Esc exit</div>
          {toast && <div className="toast">{toast}</div>}
        </>
      )}
    </div>
  );
}
