// Plain-DOM panel for the live self-test. Replaced by the real manager UI in Plan 2.
// No innerHTML anywhere: YouTube enforces Trusted Types.

import { createWatchLaterApi, type RawExchange } from '../youtube/api';
import { serializeError, type SerializedWlmError } from '../youtube/errors';
import type { Transport } from '../youtube/transport';
import { CSS, downloadJson, el, showSession, timestamp } from './panelKit';
import { runSelfTest, type SelfTestReport } from './run';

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

  showSession(deps.transport, status, runBtn);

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
    downloadJson(wrap, `wlm-selftest-${timestamp(new Date())}.json`, result);
  });
}
