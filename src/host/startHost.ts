// The host, in YouTube's tab (isolated world): covers the page with the app iframe and relays the
// page connector's bridge to it over a MessagePort. The app itself runs in the iframe.

import { NS, messagePortAdapter } from '../bridge/protocol';
import { startBridgeServer } from '../bridge/server';
import { serializeError } from '../youtube/errors';
import type { Transport } from '../youtube/transport';
import { PORT_MESSAGE, isHostEvent } from './messages';

export const FRAME_ID = 'wlm-app';

const FRAME_STYLE = [
  'position:fixed',
  'inset:0',
  'width:100%',
  'height:100%',
  'border:0',
  'margin:0',
  'z-index:2147483647',
  'background:#0c0f14',
  'color-scheme:dark',
].join(';');

export interface HostDeps {
  win: Window;
  doc: Document;
  /** browser.runtime.getURL('/app.html') */
  appUrl: string;
  /** the extension's origin, the only target the port is posted to */
  appOrigin: string;
  connectUpstream: () => Promise<Transport>;
  /** default: frame.contentWindow.postMessage(PORT_MESSAGE, appOrigin, [port]) */
  sendPort?: (frame: HTMLIFrameElement, port: MessagePort) => void;
}

export function startHost(d: HostDeps): { frame: HTMLIFrameElement } {
  // The app covers the page: YouTube's own page must not scroll (and load more) underneath.
  for (const el of [d.doc.documentElement, d.doc.body]) el?.style.setProperty('overflow', 'hidden', 'important');

  const existing = d.doc.getElementById(FRAME_ID);
  if (existing?.tagName === 'IFRAME') return { frame: existing as HTMLIFrameElement };

  const frame = d.doc.createElement('iframe');
  frame.id = FRAME_ID;
  frame.title = 'Watch Later Manager';
  frame.src = d.appUrl;
  frame.style.cssText = FRAME_STYLE;

  const channel = new MessageChannel();
  const hostSide = messagePortAdapter(channel.port1);

  let busy = false;
  hostSide.subscribe((m) => {
    if (isHostEvent(m) && m.kind === 'busy') busy = m.value;
  });
  d.win.addEventListener('beforeunload', (e) => {
    if (busy) e.preventDefault();
  });

  const send = d.sendPort ?? ((f: HTMLIFrameElement, port: MessagePort) => f.contentWindow?.postMessage(PORT_MESSAGE, d.appOrigin, [port]));
  frame.addEventListener(
    'load',
    () => {
      send(frame, channel.port2);
      frame.focus();
    },
    { once: true },
  );
  d.doc.documentElement.appendChild(frame);

  d.connectUpstream().then(
    (upstream) => startBridgeServer(hostSide, upstream),
    (e: unknown) => hostSide.post({ ns: NS, kind: 'host-error', message: serializeError(e).message }),
  );
  return { frame };
}
