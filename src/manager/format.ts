export const fmt = (n: number) => n.toLocaleString('en-US');

export function formatDuration(sec: number | null): string {
  if (sec === null) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function syncedAgo(syncedAt: number, now: number): string {
  const sec = Math.max(0, Math.round((now - syncedAt) / 1000));
  if (sec < 60) return 'Synced just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `Synced ${min} min ago`;
  return `Synced ${Math.round(min / 60)} h ago`;
}

/**
 * Thumbnail for a size: 'mq' prefers the URL YouTube listed, 'hq' asks YouTube for the large one.
 * An inline image (previews) is used as it is at every size.
 */
export function thumbFor(videoId: string, url: string | null, size: 'mq' | 'hq' = 'mq'): string {
  if (url?.startsWith('data:')) return url;
  if (size === 'hq') return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  return url ?? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
}

export const watchUrl = (videoId: string) => `https://www.youtube.com/watch?v=${videoId}`;
