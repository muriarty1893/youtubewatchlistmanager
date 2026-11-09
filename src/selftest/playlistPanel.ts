// Plain-DOM panel for the playlist connection test (spec: lists-as-playlists §5).

import type { RawExchange } from '../youtube/api';
import { serializeError, type SerializedWlmError } from '../youtube/errors';
import type { Transport } from '../youtube/transport';
import { CSS, downloadJson, el, showSession, timestamp } from './panelKit';
import { createPlaylistProbe } from './playlistProbe';
import { runPlaylistTest, type PlaylistTestReport } from './playlistTest';

export interface PlaylistTestPanelDeps {
  transport: Transport;
  /** runs the test while no change or reload of the manager runs */
  exclusive?: <T>(fn: () => Promise<T>) => Promise<T>;
}

interface RawCapture {
  /** every exchange with YouTube, in order */
  exchanges: RawExchange[];
  /** exchanges that failed (HTTP error or unexpected response), first 5 */
  failed: Array<{ exchange: RawExchange; error: SerializedWlmError }>;
}

export function mountPlaylistTestPanel(root: HTMLElement, deps: PlaylistTestPanelDeps): void {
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
  buttons.append(runBtn, dlBtn, el('span', 'note', 'The report includes the names of your playlists. It stays on your computer.'));
  wrap.append(
    el('h1', undefined, 'Watch Later Manager — playlist test'),
    status,
    el(
      'p',
      undefined,
      'This test makes one temporary private playlist called “WLM test — safe to delete”, tries every change the lists will need on it, then deletes it. Nothing else is touched. Takes about a minute.',
    ),
    buttons,
    summary,
    log,
  );
  root.append(style, wrap);
  showSession(deps.transport, status, runBtn);

  const append = (line: string) => {
    log.textContent += `${line}\n`;
    wrap.scrollTop = wrap.scrollHeight;
  };
  let result: { report: PlaylistTestReport; raw: RawCapture } | null = null;
  const warnOnLeave = (e: BeforeUnloadEvent) => e.preventDefault();

  runBtn.addEventListener('click', () => {
    runBtn.disabled = true;
    dlBtn.disabled = true;
    log.textContent = '';
    summary.textContent = 'Running… please keep this tab open.';
    summary.classList.remove('bad');
    window.addEventListener('beforeunload', warnOnLeave);

    const raw: RawCapture = { exchanges: [], failed: [] };
    const probe = createPlaylistProbe(deps.transport, {
      onRaw: (x) => raw.exchanges.push(x),
      onFailure: (exchange, error) => {
        if (raw.failed.length < 5) raw.failed.push({ exchange, error: serializeError(error) });
      },
    });
    const exclusive = deps.exclusive ?? (<T>(fn: () => Promise<T>) => fn());
    exclusive(() => runPlaylistTest({ probe, getStatus: () => deps.transport.status(), log: append }))
      .then(
        (report) => {
          result = { report, raw };
          const failed = report.steps.filter((s) => s.status === 'fail').length;
          const passed = report.steps.filter((s) => s.status === 'pass').length;
          const parts = [`Finished: ${passed} passed, ${failed} failed. Download the report and send it over.`];
          if (report.leftoverPlaylist) parts.push(`Please delete the playlist “${report.leftoverPlaylist.title}” from your YouTube library.`);
          summary.textContent = parts.join(' ');
          if (failed > 0 || report.leftoverPlaylist) summary.classList.add('bad');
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
    downloadJson(wrap, `wlm-playlisttest-${timestamp(new Date())}.json`, result);
  });
}
