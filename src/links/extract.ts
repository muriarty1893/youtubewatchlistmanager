// Pulls YouTube video ids out of dropped or pasted text.

const ID = /^[A-Za-z0-9_-]{11}$/;
const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);

function idFromUrl(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (host === 'youtu.be') {
    const id = url.pathname.slice(1).split('/')[0] ?? '';
    return ID.test(id) ? id : null;
  }
  if (!YT_HOSTS.has(host)) return null;
  if (url.pathname === '/watch') {
    const v = url.searchParams.get('v') ?? '';
    return ID.test(v) ? v : null;
  }
  const m = /^\/(shorts|embed)\/([^/?#]+)/.exec(url.pathname);
  return m && ID.test(m[2]!) ? m[2]! : null;
}

export function extractVideoIds(text: string): { ids: string[]; notYouTube: string[] } {
  const ids: string[] = [];
  const notYouTube: string[] = [];
  for (const token of text.split(/\s+/)) {
    if (token === '') continue;
    const looksLikeUrl = token.startsWith('http') || token.includes('.');
    if (!looksLikeUrl) continue;
    let id: string | null = null;
    try {
      id = idFromUrl(new URL(token.startsWith('http') ? token : `https://${token}`));
    } catch {
      id = null;
    }
    if (id === null) notYouTube.push(token);
    else if (!ids.includes(id)) ids.push(id);
  }
  return { ids, notYouTube };
}
