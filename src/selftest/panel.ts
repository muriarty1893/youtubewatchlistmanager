// Plain-DOM panel for the live self-test. Replaced by the real manager UI in Plan 2.
// No innerHTML anywhere: YouTube enforces Trusted Types.

import { createWatchLaterApi, type RawExchange } from '../youtube/api';
import { serializeError, type SerializedWlmError } from '../youtube/errors';
import type { Transport } from '../youtube/transport';
import { runSelfTest, type SelfTestReport } from './run';

const CSS = `
  .wlm { box-sizing: border-box; position: absolute; inset: 0; overflow: auto; padding: 32px 40px;
    background: #0f0f0f; color: #f1f1f1; font: 14px/1.5 Roboto, Arial, sans-serif; }
  .wlm h1 { font-size: 22px; margin: 0 0 4px; }
  .wlm p { margin: 8px 0; max-width: 760px; color: #ccc; }
  .wlm .status { color: #8fd18f; }
  .wlm .status.bad { color: #ff8a80; }
  .wlm .row { display: flex; gap: 12px; align-items: center; margin: 16px 0; flex-wrap: wrap; }
  .wlm button { font: inherit; padding: 8px 18px; border-radius: 18px; border: 0; cursor: pointer;
    background: #f1f1f1; color: #0f0f0f; font-weight: 500; }
  .wlm button:disabled { opacity: .4; cursor: default; }
  .wlm .note { font-size: 12px; color: #999; }
  .wlm pre { background: #1c1c1c; border-radius: 8px; padding: 12px 16px; min-height: 120px;
    white-space: pre-wrap; font: 12px/1.6 ui-monospace, Menlo, monospace; color: #ddd; }
  .wlm .summary { font-weight: 500; }
  .wlm .summary.bad { color: #ff8a80; }
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function timestamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

interface RawCapture {
  firstPage: RawExchange | null;
  firstPageWithParams: RawExchange | null;
  continuation: RawExchange | null;
  edits: RawExchange[];
  /** exchanges that failed (HTTP error or unparseable), first 5 */
  failed: Array<{ exchange: RawExchange; error: SerializedWlmError }>;
}

export interface SelfTestPanelDeps {
  transport: Transport;
  /**
   * Runs the test while nothing else writes to or reloads the list (the manager's queue).
   * The test makes its own writes, outside the queue.
   */
  exclusive?: <T>(fn: () => Promise<T>) => Promise<T>;
}

export function mountSelfTestPanel(root: HTMLElement, deps: SelfTestPanelDeps): void {
  const style = el('style');
  style.textContent = CSS;
  const wrap = el('div', 'wlm');
  const status = el('p', 'status', 'Checking your YouTube session…');
  const runBtn = el('button', undefined, 'Run test');
  const dlBtn = el('button', undefined, 'Download report');
  dlBtn.disabled = true;
  const summary = el('p', 'summary');
  const log = el('pre');

  const buttons = el('div', 'row');
  buttons.append(runBtn, dlBtn, el('span', 'note', 'The report includes part of your list. It stays on your computer.'));
  wrap.append(
    el('h1', undefined, 'Watch Later Manager — connection test'),
    status,
    el(
      'p',
      undefined,
      "This test loads your Watch Later list, then adds and removes up to 3 public test videos that aren't already in it. Nothing else is removed. Takes a few minutes.",
    ),
    buttons,
    summary,
    log,
  );
  root.append(style, wrap);

  const append = (line: string) => {
    log.textContent += `${line}\n`;
    wrap.scrollTop = wrap.scrollHeight;
  };

  deps.transport.status().then(
    (s) => {
      status.textContent = s.loggedIn
        ? `Logged in · account #${s.authUser}${s.hasDelegatedSession ? ' (brand account)' : ''} · client ${s.clientVersion} · language ${s.hl ?? '?'}`
        : 'Not logged in to YouTube in this tab. Log in, then reload this tab.';
      if (!s.loggedIn) {
        status.classList.add('bad');
        runBtn.disabled = true;
      }
    },
    (e: unknown) => {
      status.textContent = `Couldn't read your session: ${e instanceof Error ? e.message : String(e)}`;
      status.classList.add('bad');
    },
  );

  let result: { report: SelfTestReport; raw: RawCapture } | null = null;
  const warnOnLeave = (e: BeforeUnloadEvent) => {
    e.preventDefault();
  };

  runBtn.addEventListener('click', () => {
    runBtn.disabled = true;
    dlBtn.disabled = true;
    log.textContent = '';
    summary.textContent = 'Running… please keep this tab open.';
    summary.classList.remove('bad');
    window.addEventListener('beforeunload', warnOnLeave);

    const raw: RawCapture = { firstPage: null, firstPageWithParams: null, continuation: null, edits: [], failed: [] };
    const api = createWatchLaterApi(deps.transport, {
      onRaw: (x) => {
        if (x.endpoint === 'browse/edit_playlist') raw.edits.push(x);
        else if ('continuation' in x.body) raw.continuation ??= x;
        else if ('params' in x.body) raw.firstPageWithParams ??= x;
        else raw.firstPage ??= x;
      },
      onFailure: (exchange, error) => {
        if (raw.failed.length < 5) raw.failed.push({ exchange, error: serializeError(error) });
      },
    });

    const exclusive = deps.exclusive ?? (<T>(fn: () => Promise<T>) => fn());
    exclusive(() => runSelfTest({ api, getStatus: () => deps.transport.status(), log: append }))
      .then(
        (report) => {
          result = { report, raw };
          const failed = report.steps.filter((s) => s.status === 'fail').length;
          const passed = report.steps.filter((s) => s.status === 'pass').length;
          const parts = [`Finished: ${passed} passed, ${failed} failed. Download the report and send it over.`];
          if (report.leftovers.length > 0) {
            parts.push(`These test videos are still in your Watch Later, please remove them by hand: ${report.leftovers.join(', ')}.`);
          }
          if (report.unconfirmed.length > 0) {
            parts.push(`These test videos might still be in your Watch Later, please check: ${report.unconfirmed.join(', ')}.`);
          }
          summary.textContent = parts.join(' ');
          if (failed > 0 || report.leftovers.length > 0 || report.unconfirmed.length > 0) summary.classList.add('bad');
        },
        (e: unknown) => {
          summary.textContent = `The test stopped unexpectedly: ${e instanceof Error ? e.message : String(e)}`;
          summary.classList.add('bad');
          append(`[ERROR] ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
        },
      )
      .finally(() => {
        window.removeEventListener('beforeunload', warnOnLeave);
        runBtn.disabled = false;
        dlBtn.disabled = result === null;
      });
  });

  dlBtn.addEventListener('click', () => {
    if (result === null) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = el('a');
    a.href = url;
    a.download = `wlm-selftest-${timestamp(new Date())}.json`;
    wrap.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  });
}
