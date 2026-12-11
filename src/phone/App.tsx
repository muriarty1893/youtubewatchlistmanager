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
import type { Action } from './CardSheet';
import type { QuickAction } from './VideoGrid';
import { VideoScreen } from './VideoScreen';
import { settled, withLocal, type LocalChange, type PhoneView } from './views';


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
  /** the change already shown on the phone, taken back if the laptop refuses it */
  local?: number;
}

/** an accepted change the laptop's snapshot never shows (YouTube failed it) stops hiding things after this */
const LOCAL_MS = 20_000;
/** a sideways swipe: this far, mostly sideways, this quick */
const SWIPE_PX = 80;
const SWIPE_MS = 800;

export function App({ client, initialRect }: { client: HubClient; initialRect?: { width: number; height: number } | undefined }) {
  const hub = useHub(client);
  /** Watch Later, or the list picked in the column */
  const [view, setView] = useState<PhoneView>({ kind: 'wl' });
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null);
  /** the card filled with its actions, by entry id */
  const [expanded, setExpanded] = useState<string | null>(null);
  const [picker, setPicker] = useState<{ mode: 'add' | 'move'; videos: PhoneVideo[]; view: PhoneView } | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [playing, setPlaying] = useState<string | null>(null);
  const pending = useRef(new Map<string, Pending>());
  const nextToast = useRef(0);
  // the phone's own changes, shown before the laptop's snapshot has them
  const [local, setLocal] = useState<LocalChange[]>([]);
  const nextLocal = useRef(0);
  const accepted = useRef(new Set<number>());
  const snapRef = useRef<Snapshot | null>(null);
  snapRef.current = hub.snapshot;
  const dropLocal = useCallback((key: number | undefined) => {
    if (key === undefined) return;
    accepted.current.delete(key);
    setLocal((cur) => cur.filter((c) => c.key !== key));
  }, []);
  // once the laptop's snapshot shows an accepted change, follow the laptop again
  useEffect(() => {
    const snap = hub.snapshot;
    if (snap === null) return;
    setLocal((cur) => {
      const next = cur.filter((c) => !(accepted.current.has(c.key) && settled(snap, c)));
      return next.length === cur.length ? cur : next;
    });
  }, [hub.snapshot]);
  const swipe = useRef<{ x: number; y: number; at: number } | null>(null);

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
          if (!pending.current.delete(r.id)) return;
          dropLocal(p.local);
          toast('No answer from the laptop', 'error');
        }, ANSWER_MS);
      } else {
        dropLocal(p.local);
        toast(r.error === 'manager-closed' ? 'Manager closed on the laptop' : r.error === 'offline' ? "Can't reach the laptop" : 'The laptop refused that', 'error');
      }
    },
    [toast, dropLocal],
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
        if (r.state === 'rejected') {
          dropLocal(p.local);
          toast(r.message ?? 'That did not work', 'error');
          return;
        }
        const key = p.local;
        if (key !== undefined) {
          accepted.current.add(key);
          const snap = snapRef.current;
          setLocal((cur) => (snap !== null && cur.some((c) => c.key === key && settled(snap, c)) ? cur.filter((c) => c.key !== key) : cur));
          setTimeout(() => dropLocal(key), LOCAL_MS);
        }
        const undo = p.undo?.(r.opId);
        // Undo shows the videos again at once
        toast(p.label, 'ok', undo && (() => (dropLocal(key), undo())));
      }),
    [client, toast, dropLocal],
  );

  if (hub.schemaError !== null) return <FullScreen title="Update needed" text={hub.schemaError} />;
  if (hub.connection === 'offline') return <FullScreen title="Can't reach the laptop" text="Is the phone plugged in and the laptop awake? Trying again…" />;
  if (hub.snapshot === null) {
    return hub.connection === 'connecting' ? <FullScreen title="Loading…" /> : <FullScreen title="Nothing here yet" text="Open Watch Later Manager in Brave on the laptop." />;
  }
  const laptop: Snapshot = hub.snapshot;
  const s: Snapshot = withLocal(laptop, local);
  /** shows a change at once; returns its key for the command's Pending */
  function show(hide: Record<string, string[]>, watched: Record<string, boolean> = {}): number {
    const key = ++nextLocal.current;
    setLocal((cur) => [...cur, { key, hide, watched }]);
    return key;
  }
  const canWrite = hub.managerOpen;
  const listTitle = (id: string) => s.lists.find((l) => l.id === id)?.title ?? 'the list';
  const currentView: PhoneView = view;

  function remove(view: PhoneView, videos: PhoneVideo[]) {
    const entryIds = videos.map((v) => v.entryId);
    const n = videos.length;
    const local = show({ [view.kind === 'wl' ? 'WL' : view.id]: entryIds });
    if (view.kind === 'wl') void client.send('remove', { entryIds }).then((r) => reportSend(r, { label: `${plural(n, 'video')} removed`, undo: undoOp, local }));
    else void client.send('remove-from-list', { listId: view.id, entryIds }).then((r) => reportSend(r, { label: `${plural(n, 'video')} removed from ${listTitle(view.id)}`, undo: undoOp, local }));
  }
  function markWatched(videos: PhoneVideo[], on: boolean) {
    const videoIds = videos.map((v) => v.videoId);
    // with a Watched list the laptop files a watched video there: out of Watch Later and the other lists
    const archive = s.lists.find((l) => l.archive);
    const hide: Record<string, string[]> = {};
    if (on && archive !== undefined) {
      const ids = new Set(videoIds);
      const out = (entries: PhoneVideo[]) => entries.filter((e) => ids.has(e.videoId)).map((e) => e.entryId);
      hide['WL'] = out(s.wl.entries);
      for (const [id, entries] of Object.entries(s.listEntries)) if (id !== archive.id) hide[id] = out(entries);
    }
    const local = show(hide, Object.fromEntries(videoIds.map((id) => [id, on])));
    const back = () => void client.send('mark-watched', { videoIds, on: !on }).then((r) => reportSend(r, { label: 'Undone', undo: null }));
    void client.send('mark-watched', { videoIds, on }).then((r) => reportSend(r, { label: `Marked ${videoIds.length} ${on ? 'watched' : 'unwatched'}`, undo: () => back, local }));
  }
  function toList(mode: 'add' | 'move', videos: PhoneVideo[], listId: string) {
    const n = videos.length;
    const label = mode === 'move' ? `Moved ${plural(n, 'video')} to ${listTitle(listId)}` : `Added ${plural(n, 'video')} to ${listTitle(listId)}`;
    // a move takes them out of Watch Later
    const local = mode === 'move' ? show({ WL: videos.map((v) => v.entryId) }) : undefined;
    void client
      .send('add-to-lists', { videoIds: videos.map((v) => v.videoId), listIds: [listId], move: mode === 'move' })
      .then((r) => reportSend(r, { label, undo: undoOp, ...(local !== undefined ? { local } : {}) }));
  }

  function play(video: PhoneVideo) {
    setPlaying(video.videoId);
    void client.play(video.videoId).then((ok) => {
      setPlaying(null);
      toast(ok ? 'Playing on the laptop' : "Couldn't open it on the laptop", ok ? 'ok' : 'error');
    });
  }

  function onCardAction(video: PhoneVideo, a: Action) {
    const view = currentView;
    setExpanded(null);
    if (a.kind === 'play') return play(video);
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
    setExpanded(null);
    setView(target);
  };
  function onQuick(video: PhoneVideo, a: QuickAction) {
    if (a === 'remove') remove(currentView, [video]);
    else if (a === 'watched') markWatched([video], !s.watched.includes(video.videoId));
    else setPicker({ mode: currentView.kind === 'wl' ? 'move' : 'add', videos: [video], view: currentView });
  }

  return (
    <div
      className="p-app"
      onPointerDownCapture={(e) => void (swipe.current = { x: e.clientX, y: e.clientY, at: Date.now() })}
      onPointerUpCapture={(e) => {
        const st = swipe.current;
        swipe.current = null;
        if (st === null || Date.now() - st.at > SWIPE_MS) return;
        const dx = e.clientX - st.x;
        const dy = e.clientY - st.y;
        if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > 2 * Math.abs(dy)) client.step(dx < 0 ? 'next' : 'prev');
      }}
    >
      <main className="p-main">
        <div className="p-screen">
          <VideoScreen
              snapshot={s}
              view={currentView}
              client={client}
              managerOpen={hub.managerOpen}
              selection={selection}
              onOpen={(v) => setExpanded(v.entryId)}
              expanded={expanded}
              onAction={onCardAction}
              onCloseSheet={() => setExpanded(null)}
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
              onLongPress={(v) => {
                setExpanded(null);
                setSelection(new Set([v.videoId]));
              }}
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
