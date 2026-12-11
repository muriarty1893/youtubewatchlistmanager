// A HubClient the tests drive by hand.
import type { Command, CommandResult, PhoneVideo, Snapshot } from '../../src/phonelink/protocol';
import type { HubClient, HubState } from '../../src/phone/hubClient';

export function video(videoId: string, over: Partial<PhoneVideo> = {}): PhoneVideo {
  return {
    entryId: `e-${videoId}`,
    videoId,
    position: 0,
    title: `Video ${videoId}`,
    channelName: 'Channel',
    channelId: 'UC1',
    durationSec: 300,
    publishedText: '1 year ago',
    progressPct: null,
    thumbnailUrl: null,
    isShort: false,
    available: true,
    copies: 1,
    ...over,
  };
}

export function snapshotWith(over: Partial<Snapshot> = {}): Snapshot {
  const entries = over.wl?.entries ?? [];
  return {
    schema: 1,
    version: 1,
    extVersion: '0.8.0',
    sentAt: 1,
    wl: { total: entries.length, entries },
    lists: [],
    listEntries: {},
    home: { wlCount: entries.length, wlSeconds: 0, listCount: 0, watchedCount: 0, recent: [], continueWatching: [], quick: [], lists: [] },
    watched: [],
    notes: {},
    pending: [],
    ...over,
  };
}

export function stubClient(initial: Partial<HubState> = {}) {
  let state: HubState = { connection: 'online', snapshot: null, managerOpen: true, schemaError: null, ...initial };
  const subs = new Set<() => void>();
  const resultSubs = new Set<(r: CommandResult) => void>();
  const sent: Array<Omit<Command, 'id'> & { id: string }> = [];
  const played: string[] = [];
  const steps: string[] = [];
  let n = 0;
  let sendAnswer: Awaited<ReturnType<HubClient['send']>> | null = null;
  const client: HubClient = {
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    get: () => state,
    async send(kind, args) {
      const id = (++n).toString(16).padStart(32, '0');
      sent.push({ id, kind, args } as Command);
      return sendAnswer ?? { ok: true, id };
    },
    onResult(fn) {
      resultSubs.add(fn);
      return () => resultSubs.delete(fn);
    },
    async play(videoId) {
      played.push(videoId);
      return true;
    },
    step(dir) {
      steps.push(dir);
    },
    close() {},
  };
  return {
    client,
    sent,
    played,
    steps,
    set(patch: Partial<HubState>) {
      state = { ...state, ...patch };
      subs.forEach((f) => f());
    },
    result(r: CommandResult) {
      resultSubs.forEach((f) => f(r));
    },
    answerSendWith(a: Awaited<ReturnType<HubClient['send']>>) {
      sendAnswer = a;
    },
  };
}
