import { useRef } from 'react';
import type { AppState, Controller } from '../app/controller';
import type { Operation } from '../app/types';
import { downloadText, stamp } from '../manager/download';
import { fmt } from '../manager/format';

const STATUS: Record<Operation['status'], string> = {
  queued: 'Waiting',
  running: 'In progress',
  done: 'Done',
  partial: 'Partly done',
  failed: 'Failed',
  paused: 'Paused',
};

export const progressOf = (op: Operation) => op.items.filter((i) => i.state === 'confirmed' || i.state === 'already').length;

export function ActivityPanel({ controller, state, onClose, onUndo, onRunSelfTest }: {
  controller: Controller;
  state: AppState;
  onClose: () => void;
  onUndo: (opId: string) => void;
  onRunSelfTest?: (() => void) | undefined;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // The connection test writes to YouTube itself: not while changes or a reload are under way.
  const busy = state.sync.phase === 'loading' || state.operations.some((o) => o.status === 'queued' || o.status === 'running');
  return (
    <div className="side" ref={ref}>
      <div className="line" style={{ display: 'flex', alignItems: 'center' }}>
        <strong style={{ flex: 1 }}>Activity</strong>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>

      <h2>Operations</h2>
      {state.operations.length === 0 && <div className="muted">Nothing yet.</div>}
      {state.operations.map((op) => (
        <div className="item" key={op.id}>
          <div className="line">
            <span style={{ flex: 1 }}>{op.label}</span>
            <span className="muted">
              {fmt(progressOf(op))} / {fmt(op.items.length)} · {STATUS[op.status]}
            </span>
          </div>
          {op.error && <div className="err">{op.error.message}</div>}
          {op.items.some((i) => i.state === 'failed') && (
            <div className="err">{fmt(op.items.filter((i) => i.state === 'failed').length)} failed</div>
          )}
          {(op.status === 'partial' || op.status === 'failed' || op.status === 'paused') && (
            <div className="line">
              {op.status === 'paused' ? (
                <button type="button" onClick={() => controller.continueOp(op.id)}>
                  Continue
                </button>
              ) : (
                <button type="button" onClick={() => controller.retry(op.id)}>
                  Retry
                </button>
              )}
              <button type="button" onClick={() => controller.discard(op.id)}>
                Discard
              </button>
            </div>
          )}
        </div>
      ))}

      <h2>Undo history</h2>
      {state.history.length === 0 && <div className="muted">Nothing to undo.</div>}
      {state.history.map((r) => (
        <div className="item" key={r.opId}>
          <div className="line">
            <span style={{ flex: 1 }}>{r.label}</span>
            <span className="muted">{new Date(r.at).toLocaleString()}</span>
            <button type="button" disabled={r.undone} onClick={() => onUndo(r.opId)}>
              {r.undone ? 'Undone' : 'Undo'}
            </button>
          </div>
        </div>
      ))}

      <h2>Backups</h2>
      {state.backups.length === 0 && <div className="muted">A backup of your whole list is saved before every removal.</div>}
      {state.backups.map((b) => (
        <div className="item" key={b.id}>
          <div className="line">
            <span style={{ flex: 1 }}>
              {new Date(b.at).toLocaleString()} · {fmt(b.entries.length)} videos
            </span>
            <button type="button" onClick={() => downloadText(`wlm-backup-${stamp(b.at)}.json`, controller.exportBackup(b.id), ref.current!)}>
              Export
            </button>
          </div>
          <div className="muted">Before: {b.reason}</div>
        </div>
      ))}

      {onRunSelfTest && (
        <>
          <h2>Diagnostics</h2>
          <button type="button" onClick={onRunSelfTest} disabled={busy}>
            Run connection test
          </button>
          {busy && <div className="muted">Available when the current changes have finished.</div>}
        </>
      )}
    </div>
  );
}
