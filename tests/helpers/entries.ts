import type { Entry } from '../../src/youtube/types';

/** Builds entries in YouTube order (position = index). */
export function E(videoIds: string[], over: Partial<Entry>[] = []): Entry[] {
  return videoIds.map((videoId, position) => ({
    entryId: `set-${videoId}`,
    videoId,
    position,
    title: `Title ${videoId}`,
    channelName: 'Chan',
    channelId: 'UC',
    durationSec: 300,
    publishedText: '1 yıl önce',
    progressPct: null,
    thumbnailUrl: null,
    isShort: false,
    available: true,
    ...over[position],
  }));
}
