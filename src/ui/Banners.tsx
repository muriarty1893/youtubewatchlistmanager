import type { AppState, Controller } from '../app/controller';
import { progressOf } from './ActivityPanel';
import { fmt } from './format';

export function Banners({ controller, state }: { controller: Controller; state: AppState }) {
  const loggedOut =
    state.sync.error?.name === 'NotLoggedIn' || state.operations.some((o) => o.error?.name === 'NotLoggedIn' && o.status !== 'done');
  const paused = state.paused[0];
  return (
    <>
      {loggedOut && (
        <div className="banner error">
          <span>You're logged out of YouTube in Brave.</span>
        </div>
      )}
      {paused && (
        <div className="banner warn">
          <span>
            An unfinished {paused.kind === 'remove' ? 'removal' : 'addition'} was found: {fmt(progressOf(paused))} of{' '}
            {fmt(paused.items.length)} done. Continue?
          </span>
          <span className="spacer" />
          <button type="button" onClick={() => controller.continueOp(paused.id)}>
            Continue
          </button>
          <button type="button" onClick={() => controller.discard(paused.id)}>
            Discard
          </button>
        </div>
      )}
      {state.notice && (
        <div className="banner">
          <span>{state.notice}</span>
          <span className="spacer" />
          <button type="button" onClick={() => controller.dismissNotice()}>
            Dismiss
          </button>
        </div>
      )}
    </>
  );
}
