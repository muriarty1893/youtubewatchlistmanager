// The phone app's shell: the Watch Later page (lists column and card grid), and full-screen states
// for "can't reach the laptop", "nothing yet" and a schema mismatch (spec §7). It also turns the
// user's actions into commands for the hub, and their results into toasts with Undo.

import { MantineProvider } from '@mantine/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PhoneVideo, Snapshot } from '../phonelink/protocol';
import { BulkBar } from './BulkBar';
import type { HubClient, SendResult } from './hubClient';
import { ListPicker } from './ListPicker';
import { phoneCssVars, phoneTheme } from './theme';
import { Toasts, type Toast } from './Toasts';
import { useHub } from './useHub';
import { VideoPanel, type Action } from './VideoPanel';
import type { QuickAction } from './VideoGrid';
import { VideoScreen } from './VideoScreen';
import type { PhoneView } from './views';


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

const TOAST_MS = 6000;
/** longer than the hub's 30 s before it drops a command nobody picked up */
const ANSWER_MS = 40_000;
const MAX_TOASTS = 3;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function toggle(cur: ReadonlySet<string> | null, id: string): ReadonlySet<string> {
  const next = new Set(cur ?? []);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** what to say once a command's result arrives, and how to undo it */
interface Pending {
  label: string;
  undo: ((opId: string | undefined) => (() => void) | undefined) | null;
}

export function App({ client, initialRect }: { client: HubClient; initialRect?: { width: number; height: number } | undefined }) {
  const hub = useHub(client);
  /** Watch Later, or the list picked in the column */
  const [view, setView] = useState<PhoneView>({ kind: 'wl' });
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null);
  const [open, setOpen] = useState<{ video: PhoneVideo; view: PhoneView } | null>(null);
  const [picker, setPicker] = useState<{ mode: 'add' | 'move'; videos: PhoneVideo[]; view: PhoneView } | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [playing, setPlaying] = useState<string | null>(null);
  const pending = useRef(new Map<string, Pending>());
  const nextToast = useRef(0);

  const toast = useCallback((text: string, tone: Toast['tone'] = 'ok', undo?: () => void) => {
    const id = ++nextToast.current;
    setToasts((cur) => [...cur, { id, text, tone, ...(undo ? { undo } : {}) }].slice(-MAX_TOASTS));
    setTimeout(() => setToasts((cur) => cur.filter((t) => t.id !== id)), TOAST_MS);
  }, []);

  const reportSend = useCallback(
    (r: SendResult, p: Pending) => {
      if (r.ok) {
        pending.current.set(r.id, p);
        setTimeout(() => {
          if (pending.current.delete(r.id)) toast('No answer from the laptop', 'error');
        }, ANSWER_MS);
      } else toast(r.error === 'manager-closed' ? 'Manager closed on the laptop' : r.error === 'offline' ? "Can't reach the laptop" : 'The laptop refused that', 'error');
    },
    [toast],
  );

  const undoOp = useCallback(
    (opId: string | undefined) =>
      opId === undefined
        ? undefined
        : () => {
            void client.send('undo', { opId }).then((r) => reportSend(r, { label: 'Undone', undo: null }));
          },
    [client, reportSend],
  );

  useEffect(
    () =>
      client.onResult((r) => {
        const p = pending.current.get(r.commandId);
        if (p === undefined) return;
        pending.current.delete(r.commandId);
        if (r.state === 'rejected') toast(r.message ?? 'That did not work', 'error');
        else toast(p.label, 'ok', p.undo?.(r.opId));
      }),
    [client, toast],
  );

  if (hub.schemaError !== null) return <FullScreen title="Update needed" text={hub.schemaError} />;
  if (hub.connection === 'offline') return <FullScreen title="Can't reach the laptop" text="Is the phone plugged in and the laptop awake? Trying again…" />;
  if (hub.snapshot === null) {
    return hub.connection === 'connecting' ? <FullScreen title="Loading…" /> : <FullScreen title="Nothing here yet" text="Open Watch Later Manager in Brave on the laptop." />;
  }
  const s: Snapshot = hub.snapshot;
  const canWrite = hub.managerOpen;
  const listTitle = (id: string) => s.lists.find((l) => l.id === id)?.title ?? 'the list';
  const currentView: PhoneView = view;

  function remove(view: PhoneView, videos: PhoneVideo[]) {
    const entryIds = videos.map((v) => v.entryId);
    const n = videos.length;
    if (view.kind === 'wl') void client.send('remove', { entryIds }).then((r) => reportSend(r, { label: `${plural(n, 'video')} removed`, undo: undoOp }));
    else void client.send('remove-from-list', { listId: view.id, entryIds }).then((r) => reportSend(r, { label: `${plural(n, 'video')} removed from ${listTitle(view.id)}`, undo: undoOp }));
  }
  function markWatched(videos: PhoneVideo[], on: boolean) {
    const videoIds = videos.map((v) => v.videoId);
    const back = () => void client.send('mark-watched', { videoIds, on: !on }).then((r) => reportSend(r, { label: 'Undone', undo: null }));
    void client.send('mark-watched', { videoIds, on }).then((r) => reportSend(r, { label: `Marked ${videoIds.length} ${on ? 'watched' : 'unwatched'}`, undo: () => back }));
  }
  function toList(mode: 'add' | 'move', videos: PhoneVideo[], listId: string) {
    const n = videos.length;
    const label = mode === 'move' ? `Moved ${plural(n, 'video')} to ${listTitle(listId)}` : `Added ${plural(n, 'video')} to ${listTitle(listId)}`;
    void client.send('add-to-lists', { videoIds: videos.map((v) => v.videoId), listIds: [listId], move: mode === 'move' }).then((r) => reportSend(r, { label, undo: undoOp }));
  }

  function play(video: PhoneVideo) {
    setPlaying(video.videoId);
    void client.play(video.videoId).then((ok) => {
      setPlaying(null);
      toast(ok ? 'Playing on the laptop' : "Couldn't open it on the laptop", ok ? 'ok' : 'error');
    });
  }

  function onPanelAction(a: Action) {
    if (open === null) return;
    const { video, view } = open;
    if (a.kind === 'play') return play(video);
    setOpen(null);
    if (a.kind === 'remove') remove(view, [video]);
    else if (a.kind === 'watched') markWatched([video], a.on);
    else setPicker({ mode: a.mode, videos: [video], view });
  }

  const selectedVideos = (): PhoneVideo[] => {
    if (selection === null) return [];
    const all = currentView.kind === 'wl' ? s.wl.entries : (s.listEntries[currentView.id] ?? []);
    return all.filter((v) => selection.has(v.videoId));
  };

  const busy = s.pending.length;
  const status = !hub.managerOpen ? 'closed' : busy > 0 ? 'busy' : 'open';
  const go = (target: PhoneView) => {
    setSelection(null);
    setView(target);
  };
  function onQuick(video: PhoneVideo, a: QuickAction) {
    if (a === 'remove') remove(currentView, [video]);
    else if (a === 'watched') markWatched([video], !s.watched.includes(video.videoId));
    else setPicker({ mode: currentView.kind === 'wl' ? 'move' : 'add', videos: [video], view: currentView });
  }

  return (
    <div className="p-app">
      <main className="p-main">
        <div className="p-screen">
          <VideoScreen
              snapshot={s}
              view={currentView}
              client={client}
              managerOpen={hub.managerOpen}
              selection={selection}
              onOpen={(v) => setOpen({ video: v, view: currentView })}
              onPlay={play}
              playing={playing}
              onSelectView={go}
              status={
                <div className="p-status" data-status={status}>
                  <span className="p-status-dot">{status === 'busy' ? String(busy) : ''}</span>
                  <span className="p-status-text">{status === 'closed' ? 'View only' : status === 'busy' ? 'Working' : 'Live'}</span>
                </div>
              }
              onQuick={onQuick}
              onLongPress={(v) => setSelection(new Set([v.videoId]))}
              onToggle={(v) => setSelection((cur) => toggle(cur, v.videoId))}
              initialRect={initialRect}
            />
        </div>
        {selection !== null && (
          <BulkBar
            count={selection.size}
            inList={currentView.kind === 'list'}
            canWrite={canWrite}
            onRemove={() => {
              remove(currentView, selectedVideos());
              setSelection(null);
            }}
            onPick={() => {
              setPicker({ mode: currentView.kind === 'wl' ? 'move' : 'add', videos: selectedVideos(), view: currentView });
              setSelection(null);
            }}
            onWatched={() => {
              markWatched(selectedVideos(), true);
              setSelection(null);
            }}
            onCancel={() => setSelection(null)}
          />
        )}
        <Toasts toasts={toasts} />
      </main>
      {open !== null && <VideoPanel video={open.video} view={open.view} snapshot={s} canWrite={canWrite} onAction={onPanelAction} onClose={() => setOpen(null)} />}
      {picker !== null && (
        <ListPicker
          lists={s.lists.filter((l) => picker.view.kind !== 'list' || l.id !== picker.view.id)}
          mode={picker.mode}
          onPick={(id) => {
            toList(picker.mode, picker.videos, id);
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}
