import type { AppState, Controller } from '../app/controller';
import { WL_CAP } from '../app/controller';
import { fmt, syncedAgo } from '../manager/format';
import { useNow } from '../manager/useController';

export function TopBar({ controller, state, onActivity, onTriage }: {
  controller: Controller;
  state: AppState;
  onActivity?: () => void;
  onTriage?: () => void;
}) {
  const now = useNow();
  const { list, sync } = state;
  const unfinished = state.operations.filter((o) => o.status === 'queued' || o.status === 'running' || o.status === 'paused').length;
  let syncText = '';
  if (sync.phase === 'loading') syncText = `Loading ${fmt(sync.loaded)} / ${fmt(sync.total)}…`;
  else if (sync.phase === 'error') syncText = sync.error?.message ?? 'Sync failed';
  else if (list !== null) syncText = syncedAgo(list.syncedAt, now);
  return (
    <div className="top">
      <h1>Watch Later</h1>
      {list !== null && (
        <span className="count">
          {fmt(list.totalCount)} videos · {fmt(Math.max(0, WL_CAP - list.totalCount))} free
        </span>
      )}
      <span className={`sync${sync.phase === 'error' ? ' error' : ''}`}>{syncText}</span>
      {list !== null && !list.countMatches && (
        <span className="warn">
          Loaded {fmt(list.entries.length)} of {fmt(list.totalCount)} — some entries couldn't be loaded
        </span>
      )}
      <span className="spacer" />
      {onTriage && (
        <button type="button" onClick={onTriage} disabled={list === null}>
          Triage
        </button>
      )}
      <button type="button" onClick={() => void controller.refresh(true)} disabled={sync.phase === 'loading'}>
        Refresh
      </button>
      {onActivity && (
        <button type="button" onClick={onActivity}>
          Activity{unfinished > 0 && <span className="badge">{unfinished}</span>}
        </button>
      )}
    </div>
  );
}
