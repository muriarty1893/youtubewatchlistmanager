// Home: how full Watch Later is, then rows of videos to pick from (spec §7).

import { IconChevronRight, IconPlayerPlayFilled } from '@tabler/icons-react';
import { fmt, formatDuration, thumbFor } from '../manager/format';
import { LIST_COLORS } from '../manager/theme';
import type { PhoneVideo, Snapshot } from '../phonelink/protocol';
import type { PhoneView } from './views';
import { totalTime } from '../view/query';

const WL_LIMIT = 5000;

export interface HomeScreenProps {
  snapshot: Snapshot;
  /** the view says where the video's actions apply: Watch Later, or the list its row came from */
  onOpenVideo(v: PhoneVideo, view: PhoneView): void;
  onOpenList(id: string): void;
  /** a tap on a card's thumbnail plays it on the laptop */
  onPlay(v: PhoneVideo): void;
  playing?: string | null;
}

function Card({ v, onOpen, onPlay, playing }: { v: PhoneVideo; onOpen(): void; onPlay(): void; playing: boolean }) {
  return (
    <div className="p-card">
      <button type="button" className={'p-card-thumb' + (playing ? ' p-sending' : '')} aria-label={`Play ${v.title}`} onClick={onPlay}>
        {v.available ? <img src={thumbFor(v.videoId, v.thumbnailUrl)} alt="" loading="lazy" decoding="async" /> : <span className="p-thumb-empty" />}
        <span className="p-play-badge" aria-hidden="true">
          <IconPlayerPlayFilled size={22} />
        </span>
        {v.durationSec !== null && <span className="p-dur">{formatDuration(v.durationSec)}</span>}
      </button>
      <button type="button" className="p-card-title" aria-label={v.title} onClick={onOpen}>
        {v.title}
      </button>
    </div>
  );
}

export function HomeScreen({ snapshot: s, onOpenVideo, onOpenList, onPlay, playing = null }: HomeScreenProps) {
  const h = s.home;
  const byId = new Map(s.wl.entries.map((v) => [v.videoId, v]));
  const resolve = (ids: string[], pool: Map<string, PhoneVideo> = byId) => ids.flatMap((id) => pool.get(id) ?? byId.get(id) ?? []);
  const shelf = (key: string, title: React.ReactNode, videos: PhoneVideo[], view: PhoneView = { kind: 'wl' }) =>
    videos.length === 0 ? null : (
      <section key={key} className="p-shelf">
        <div className="p-shelf-head">{title}</div>
        <div className="p-shelf-row">
          {videos.map((v) => (
            <Card key={v.videoId} v={v} onOpen={() => onOpenVideo(v, view)} onPlay={() => onPlay(v)} playing={playing === v.videoId} />
          ))}
        </div>
      </section>
    );
  // a Watch Later video shows in the first of these rows it fits, not in all of them
  const shown = new Set<string>();
  const once = (videos: PhoneVideo[]) => videos.filter((v) => !shown.has(v.videoId) && (shown.add(v.videoId), true));
  const pct = Math.round((100 * h.wlCount) / WL_LIMIT);
  return (
    <div className="p-home">
      <div className="p-home-head">
        <span className="p-title">Watch Later</span>
        <span className="p-summary">{`${fmt(h.wlCount)} videos · ${totalTime(h.wlSeconds)} waiting · ${pct}% full`}</span>
      </div>
      {shelf('continue', <span className="p-shelf-title">Continue</span>, once(resolve(h.continueWatching)))}
      {shelf('quick', <span className="p-shelf-title">Short</span>, once(resolve(h.quick)))}
      {shelf('recent', <span className="p-shelf-title">Recently added</span>, once(resolve(h.recent)))}
      {h.lists.map((t) => {
        const pool = new Map((s.listEntries[t.id] ?? []).map((v) => [v.videoId, v]));
        return shelf(
          't-' + t.id,
          <button type="button" className="p-shelf-link" onClick={() => onOpenList(t.id)}>
            <span className="p-dot" style={{ background: LIST_COLORS[t.color % LIST_COLORS.length] }} />
            <span className="p-shelf-title">{t.title}</span>
            <IconChevronRight size={18} />
          </button>,
          resolve(t.thumbs, pool),
          { kind: 'list', id: t.id },
        );
      })}
    </div>
  );
}
