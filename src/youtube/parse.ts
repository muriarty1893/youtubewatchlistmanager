// Strict parsers for YouTube's internal (InnerTube) responses for the Watch Later page.
// Anything unexpected throws YouTubeFormatChanged with the failing path; nothing is guessed.

import { WlmError, formatChanged } from './errors';
import type { EditOutcome, Entry, ParsedPage } from './types';

type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export function at(root: unknown, path: ReadonlyArray<string | number>): unknown {
  let cur: unknown = root;
  for (const key of path) {
    if (typeof key === 'number') {
      if (!Array.isArray(cur)) return undefined;
      cur = cur[key];
    } else {
      if (!isObj(cur)) return undefined;
      cur = cur[key];
    }
  }
  return cur;
}

/** Text of a YouTube text node: `runs` joined, `simpleText`, or view-model `content`. */
export function textOf(node: unknown): string | null {
  if (!isObj(node)) return null;
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (Array.isArray(node.runs)) {
    return node.runs.map((r) => (isObj(r) && typeof r.text === 'string' ? r.text : '')).join('');
  }
  if (typeof node.content === 'string') return node.content;
  return null;
}

/** Depth-first search for the first object matching `pred`. */
function deepFind(root: unknown, pred: (o: Obj) => boolean): Obj | null {
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (Array.isArray(cur)) {
      for (let i = cur.length - 1; i >= 0; i--) stack.push(cur[i]);
    } else if (isObj(cur)) {
      if (pred(cur)) return cur;
      const values = Object.values(cur);
      for (let i = values.length - 1; i >= 0; i--) stack.push(values[i]);
    }
  }
  return null;
}

export function assertLoggedIn(json: unknown): void {
  if (at(json, ['responseContext', 'mainAppWebResponseContext', 'loggedOut']) === true) {
    throw new WlmError('NotLoggedIn', 'YouTube reports that you are logged out.');
  }
}

export function parseCountText(text: string): number {
  const digits = text.replace(/[^0-9]/g, '');
  if (digits === '') throw formatChanged('countText', `no number in "${text}"`);
  return Number(digits);
}

const FIRST_PAGE_SECTIONS = [
  'contents', 'twoColumnBrowseResultsRenderer', 'tabs', 0, 'tabRenderer', 'content', 'sectionListRenderer', 'contents',
] as const;

export interface BrowsePageOptions {
  /** the page's own browseId, for its "show unavailable videos" menu item (default VLWL) */
  browseId?: string;
  /** a playlist page with no video list is an empty playlist (Watch Later: a changed format) */
  allowEmpty?: boolean;
}

export function parseBrowsePage(json: unknown, startPosition: number, o: BrowsePageOptions = {}): ParsedPage {
  assertLoggedIn(json);
  // Continuation responses also carry a stub of the page's `contents`, so check for the
  // appended items first.
  if (
    isObj(json) &&
    Array.isArray(json.onResponseReceivedActions) &&
    json.onResponseReceivedActions.some((a) => Array.isArray(at(a, ['appendContinuationItemsAction', 'continuationItems'])))
  ) {
    return parseContinuationPage(json, startPosition);
  }
  if (isObj(json) && isObj(at(json, ['contents', 'twoColumnBrowseResultsRenderer']))) {
    return parseFirstPage(json, startPosition, o.browseId ?? 'VLWL', o.allowEmpty === true);
  }
  throw formatChanged('root', 'neither a playlist page nor a continuation');
}

function parseFirstPage(json: Obj, startPosition: number, browseId: string, allowEmpty: boolean): ParsedPage {
  const sections = at(json, FIRST_PAGE_SECTIONS);
  const lists: Obj[] = [];
  for (const section of Array.isArray(sections) ? sections : []) {
    const inner = at(section, ['itemSectionRenderer', 'contents']);
    if (!Array.isArray(inner)) continue;
    for (const item of inner) {
      if (isObj(item) && isObj(item.playlistVideoListRenderer)) lists.push(item.playlistVideoListRenderer);
    }
  }
  if (lists.length === 0 && allowEmpty && isObj(at(json, ['metadata', 'playlistMetadataRenderer']))) {
    return {
      entries: [],
      continuation: null,
      totalCount: readTotalCount(json) ?? 0,
      showUnavailableParams: findShowUnavailableParams(json, browseId),
      hiddenUnavailableNotice: findHiddenNotice(json),
    };
  }
  if (!Array.isArray(sections)) throw formatChanged(FIRST_PAGE_SECTIONS.join('.'));
  if (lists.length !== 1) throw formatChanged('playlistVideoListRenderer', `expected 1, found ${lists.length}`);
  const items = lists[0]!.contents;
  if (!Array.isArray(items)) throw formatChanged('playlistVideoListRenderer.contents');

  const { entries, continuation } = parseItems(items, startPosition);
  return {
    entries,
    continuation,
    totalCount: findTotalCount(json),
    showUnavailableParams: findShowUnavailableParams(json, browseId),
    hiddenUnavailableNotice: findHiddenNotice(json),
  };
}

function parseContinuationPage(json: Obj, startPosition: number): ParsedPage {
  const actions = json.onResponseReceivedActions as unknown[];
  const action = actions.find((a) => Array.isArray(at(a, ['appendContinuationItemsAction', 'continuationItems'])));
  if (action === undefined) {
    throw formatChanged('onResponseReceivedActions[*].appendContinuationItemsAction.continuationItems');
  }
  const items = at(action, ['appendContinuationItemsAction', 'continuationItems']) as unknown[];
  const { entries, continuation } = parseItems(items, startPosition);
  return { entries, continuation, totalCount: null, showUnavailableParams: null, hiddenUnavailableNotice: null };
}

function parseItems(items: unknown[], startPosition: number): { entries: Entry[]; continuation: string | null } {
  const entries: Entry[] = [];
  let continuation: string | null = null;
  items.forEach((item, i) => {
    if (!isObj(item)) throw formatChanged(`items[${i}]`, 'not an object');
    if (isObj(item.playlistVideoRenderer)) {
      entries.push(parseVideo(item.playlistVideoRenderer, startPosition + entries.length, `items[${i}].playlistVideoRenderer`));
    } else if (isObj(item.continuationItemRenderer)) {
      const cmd = deepFind(item.continuationItemRenderer.continuationEndpoint, (o) =>
        isObj(o.continuationCommand) && typeof o.continuationCommand.token === 'string',
      );
      if (cmd === null) throw formatChanged(`items[${i}].continuationItemRenderer.continuationEndpoint`, 'no token');
      continuation = (cmd.continuationCommand as Obj).token as string;
    } else {
      throw formatChanged(`items[${i}].${Object.keys(item)[0] ?? '(empty)'}`, 'unknown item type');
    }
  });
  return { entries, continuation };
}

function requireString(r: Obj, key: string, path: string): string {
  const v = r[key];
  if (typeof v !== 'string' || v === '') throw formatChanged(`${path}.${key}`);
  return v;
}

function parseVideo(r: Obj, position: number, path: string): Entry {
  const videoId = requireString(r, 'videoId', path);
  const entryId = requireString(r, 'setVideoId', path);
  const title = textOf(r.title);
  if (!title) throw formatChanged(`${path}.title`);

  const byline = at(r, ['shortBylineText', 'runs', 0]);
  const channelName = isObj(byline) && typeof byline.text === 'string' ? byline.text : null;
  const channelIdRaw = at(byline, ['navigationEndpoint', 'browseEndpoint', 'browseId']);
  const channelId = typeof channelIdRaw === 'string' ? channelIdRaw : null;

  const lengthRaw = r.lengthSeconds;
  const lengthNum = typeof lengthRaw === 'string' || typeof lengthRaw === 'number' ? Number(lengthRaw) : NaN;
  const durationSec = Number.isFinite(lengthNum) ? lengthNum : null;

  const infoRuns = at(r, ['videoInfo', 'runs']);
  let publishedText: string | null = null;
  if (Array.isArray(infoRuns)) {
    const texts = infoRuns
      .map((run) => (isObj(run) && typeof run.text === 'string' ? run.text.trim() : ''))
      .filter((t) => t !== '' && t !== '•');
    if (texts.length >= 2) publishedText = texts[texts.length - 1]!;
  }

  const overlays = Array.isArray(r.thumbnailOverlays) ? r.thumbnailOverlays : [];
  let progressPct: number | null = null;
  let isShort = false;
  for (const o of overlays) {
    const pct = at(o, ['thumbnailOverlayResumePlaybackRenderer', 'percentDurationWatched']);
    if (typeof pct === 'number') progressPct = pct;
    if (at(o, ['thumbnailOverlayTimeStatusRenderer', 'style']) === 'SHORTS') isShort = true;
  }

  const thumbs = at(r, ['thumbnail', 'thumbnails']);
  let thumbnailUrl: string | null = null;
  if (Array.isArray(thumbs) && thumbs.length > 0) {
    const url = at(thumbs[thumbs.length - 1], ['url']);
    if (typeof url === 'string') thumbnailUrl = url;
  }

  return {
    entryId,
    videoId,
    position,
    title,
    channelName,
    channelId,
    durationSec,
    publishedText,
    progressPct,
    thumbnailUrl,
    isShort,
    // Playable entries carry isPlayable: true; private/deleted ones omit the field.
    available: r.isPlayable === true,
  };
}

/** The first page's video count, or null when the page shows none (e.g. an empty playlist). */
export function readTotalCount(json: unknown): number | null {
  try {
    return isObj(json) ? findTotalCount(json) : null;
  } catch {
    return null;
  }
}

function findTotalCount(json: Obj): number {
  const sidebarItems = at(json, ['sidebar', 'playlistSidebarRenderer', 'items']);
  if (Array.isArray(sidebarItems)) {
    for (const item of sidebarItems) {
      const t = textOf(at(item, ['playlistSidebarPrimaryInfoRenderer', 'stats', 0]));
      if (t) return parseCountText(t);
    }
  }
  const headerText = textOf(at(json, ['header', 'playlistHeaderRenderer', 'numVideosText']));
  if (headerText) return parseCountText(headerText);

  const rows = at(json, [
    'header', 'pageHeaderRenderer', 'content', 'pageHeaderViewModel', 'metadata', 'contentMetadataViewModel', 'metadataRows',
  ]);
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const parts = at(row, ['metadataParts']);
      if (!Array.isArray(parts)) continue;
      for (const part of parts) {
        const c = at(part, ['text', 'content']);
        if (typeof c === 'string' && /^\d/.test(c.trim())) return parseCountText(c);
      }
    }
  }
  throw formatChanged('totalCount', 'no video count found on the first page');
}

/**
 * The "show unavailable videos" option is a menu item (in the header's and the sidebar's
 * menus) that re-browses the same page (e.g. VLWL) with params. Filter chips above the list
 * also browse it with params, so only menu items count.
 */
function findShowUnavailableParams(json: Obj, browseId: string): string | null {
  const endpointOf = (o: Obj) => at(o, ['menuNavigationItemRenderer', 'navigationEndpoint', 'browseEndpoint']);
  const hit = deepFind(json, (o) => {
    const be = endpointOf(o);
    return isObj(be) && be.browseId === browseId && typeof be.params === 'string';
  });
  return hit ? ((endpointOf(hit) as Obj).params as string) : null;
}

function findHiddenNotice(json: Obj): string | null {
  if (!Array.isArray(json.alerts)) return null;
  for (const alert of json.alerts) {
    if (!isObj(alert)) continue;
    for (const renderer of Object.values(alert)) {
      const t = textOf(at(renderer, ['text']));
      if (t) return t;
    }
  }
  return null;
}

export function parseEditResponse(json: unknown): EditOutcome {
  if (!isObj(json) || typeof json.status !== 'string') throw formatChanged('status');
  const addedSetVideoIds: Record<string, string> = {};
  if (Array.isArray(json.playlistEditResults)) {
    for (const r of json.playlistEditResults) {
      const d = at(r, ['playlistEditVideoAddedResultData']);
      if (isObj(d) && typeof d.videoId === 'string' && typeof d.setVideoId === 'string') {
        addedSetVideoIds[d.videoId] = d.setVideoId;
      }
    }
  }
  return { ok: json.status === 'STATUS_SUCCEEDED', status: json.status, addedSetVideoIds };
}
