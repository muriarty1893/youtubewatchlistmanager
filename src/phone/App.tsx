// The phone app's shell: a left rail, the manager-closed banner, the screens, and full-screen states
// for "can't reach the laptop", "nothing yet" and a schema mismatch (spec §7).

import { MantineProvider } from '@mantine/core';
import { IconHome, IconListDetails, IconPlaylist } from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import type { PhoneVideo } from '../phonelink/protocol';
import { ListsScreen } from './ListsScreen';
import { VideoScreen } from './VideoScreen';
import type { HubClient } from './hubClient';
import { phoneCssVars, phoneTheme } from './theme';
import { useHub } from './useHub';

export type Screen = { kind: 'home' } | { kind: 'wl' } | { kind: 'lists' } | { kind: 'list'; id: string };

export interface PhoneRootProps {
  client: HubClient;
  env?: 'test';
  /** tests: a fixed list viewport */
  initialRect?: { width: number; height: number };
}

export function PhoneRoot({ client, env, initialRect }: PhoneRootProps) {
  return (
    <MantineProvider theme={phoneTheme} cssVariablesResolver={phoneCssVars} forceColorScheme="dark" {...(env ? { env } : {})}>
      <App client={client} initialRect={initialRect} />
    </MantineProvider>
  );
}

function FullScreen({ title, text }: { title: string; text?: string }) {
  return (
    <div className="p-full">
      <div className="p-full-title">{title}</div>
      {text !== undefined && <div className="p-full-text">{text}</div>}
    </div>
  );
}

function toggle(cur: ReadonlySet<string> | null, id: string): ReadonlySet<string> {
  const next = new Set(cur ?? []);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export function App({ client, initialRect }: { client: HubClient; initialRect?: { width: number; height: number } | undefined }) {
  const hub = useHub(client);
  const [screen, setScreen] = useState<Screen>({ kind: 'home' });
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null);

  if (hub.schemaError !== null) return <FullScreen title="Update needed" text={hub.schemaError} />;
  if (hub.connection === 'offline') return <FullScreen title="Can't reach the laptop" text="Is the phone plugged in and the laptop awake? Trying again…" />;
  if (hub.snapshot === null) {
    return hub.connection === 'connecting' ? (
      <FullScreen title="Loading…" />
    ) : (
      <FullScreen title="Nothing here yet" text="Open Watch Later Manager in Brave on the laptop." />
    );
  }

  const s = hub.snapshot;
  const busy = s.pending.length;
  const status = !hub.managerOpen ? 'closed' : busy > 0 ? 'busy' : 'open';
  const railButton = (label: string, icon: ReactNode, target: Screen, active: boolean) => (
    <button type="button" aria-label={label} className={'p-rail-btn' + (active ? ' p-active' : '')} onClick={() => setScreen(target)}>
      {icon}
    </button>
  );

  return (
    <div className="p-app">
      <nav className="p-rail">
        {railButton('Home', <IconHome />, { kind: 'home' }, screen.kind === 'home')}
        {railButton('Watch Later', <IconPlaylist />, { kind: 'wl' }, screen.kind === 'wl')}
        {railButton('Lists', <IconListDetails />, { kind: 'lists' }, screen.kind === 'lists' || screen.kind === 'list')}
        <div className="p-rail-space" />
        <div className="p-status" data-status={status} title={status === 'closed' ? 'Manager closed' : status === 'busy' ? `${busy} changes running` : 'Manager open'}>
          {status === 'busy' ? String(busy) : ''}
        </div>
      </nav>
      <main className="p-main">
        {!hub.managerOpen && <div className="p-banner">Manager closed · view only</div>}
        <div className="p-screen" data-screen={screen.kind}>
          {(screen.kind === 'wl' || screen.kind === 'list') && (
            <VideoScreen
              key={screen.kind === 'list' ? screen.id : 'wl'}
              snapshot={s}
              view={screen.kind === 'wl' ? { kind: 'wl' } : { kind: 'list', id: screen.id }}
              client={client}
              managerOpen={hub.managerOpen}
              selection={selection}
              onOpen={(_v: PhoneVideo) => {}}
              onLongPress={(v) => setSelection(new Set([v.videoId]))}
              onToggle={(v) => setSelection((cur) => toggle(cur, v.videoId))}
              initialRect={initialRect}
            />
          )}
          {screen.kind === 'lists' && <ListsScreen lists={s.lists} onOpen={(id) => setScreen({ kind: 'list', id })} />}
        </div>
      </main>
    </div>
  );
}
