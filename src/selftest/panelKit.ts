// Pieces shared by the plain-DOM test panels (Watch Later test, playlist test).
// No innerHTML anywhere: the panels may run inside YouTube's page, which enforces Trusted Types.

import type { Transport } from '../youtube/transport';

export const CSS = `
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

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function timestamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Shows who is logged in; disables `run` when nobody is. */
export function showSession(transport: Transport, status: HTMLElement, run: HTMLButtonElement): void {
  transport.status().then(
    (s) => {
      status.textContent = s.loggedIn
        ? `Logged in · account #${s.authUser}${s.hasDelegatedSession ? ' (brand account)' : ''} · client ${s.clientVersion} · language ${s.hl ?? '?'}`
        : 'Not logged in to YouTube in this tab. Log in, then reload this tab.';
      if (!s.loggedIn) {
        status.classList.add('bad');
        run.disabled = true;
      }
    },
    (e: unknown) => {
      status.textContent = `Couldn't read your session: ${e instanceof Error ? e.message : String(e)}`;
      status.classList.add('bad');
    },
  );
}

/** Downloads `data` as a JSON file from inside `host`. */
export function downloadJson(host: HTMLElement, filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = el('a');
  a.href = url;
  a.download = filename;
  host.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
