/** One entry in the Watch Later playlist (spec §2.2). */
export interface Entry {
  /** YouTube's per-entry id (setVideoId); used for removal. */
  entryId: string;
  videoId: string;
  /** Index in YouTube's WL order (0 = first). */
  position: number;
  title: string;
  channelName: string | null;
  channelId: string | null;
  /** null for live / unavailable */
  durationSec: number | null;
  /** Relative only, e.g. "3 years ago". */
  publishedText: string | null;
  /** Watch progress, if YouTube reports it. */
  progressPct: number | null;
  thumbnailUrl: string | null;
  isShort: boolean;
  /** false for deleted / private videos */
  available: boolean;
}

export interface ParsedPage {
  entries: Entry[];
  continuation: string | null;
  /** Required on the first page; null on continuation pages. */
  totalCount: number | null;
  showUnavailableParams: string | null;
  hiddenUnavailableNotice: string | null;
}

export interface EditOutcome {
  ok: boolean;
  status: string;
  /** videoId → setVideoId, when YouTube reports it for added videos. */
  addedSetVideoIds: Record<string, string>;
}
