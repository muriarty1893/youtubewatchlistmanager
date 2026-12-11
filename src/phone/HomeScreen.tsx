// Home: how full Watch Later is, then rows of videos to pick from (spec §7).

import { IconChevronRight } from '@tabler/icons-react';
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
}

function Card({ v, onOpen }: { v: PhoneVideo; onOpen(): void }) {
  return (
    <button type="button" className="p-card" aria-label={v.title} onClick={onOpen}>
      <span className="p-card-thumb">
        {v.available ? <img src={thumbFor(v.videoId, v.thumbnailUrl)} alt="" loading="lazy" decoding="async" /> : <span className="p-thumb-empty" />}
        {v.durationSec !== null && <span className="p-dur">{formatDuration(v.durationSec)}</span>}
      </span>
      <span className="p-card-title">{v.title}</span>
    </button>
  );
}

export function HomeScreen({ snapshot: s, onOpenVideo, onOpenList }: HomeScreenProps) {
  const h = s.home;
  const byId = new Map(s.wl.entries.map((v) => [v.videoId, v]));
  const resolve = (ids: string[], pool: Map<string, PhoneVideo> = byId) => ids.flatMap((id) => pool.get(id) ?? byId.get(id) ?? []);
  const shelf = (key: string, title: React.ReactNode, videos: PhoneVideo[], view: PhoneView = { kind: 'wl' }) =>
    videos.length === 0 ? null : (
      <section key={key} className="p-shelf">
        <div className="p-shelf-head">{title}</div>
        <div className="p-shelf-row">
          {videos.map((v) => (
            <Card key={v.videoId} v={v} onOpen={() => onOpenVideo(v, view)} />
          ))}
        </div>
      </section>
    );
  const pct = Math.round((100 * h.wlCount) / WL_LIMIT);
  return (
    <div className="p-home">
      <div className="p-home-head">
        <span className="p-title">Watch Later</span>
        <span className="p-summary">{`${fmt(h.wlCount)} videos · ${totalTime(h.wlSeconds)} waiting · ${pct}% full`}</span>
      </div>
      {shelf('continue', <span className="p-shelf-title">Continue</span>, resolve(h.continueWatching))}
      {shelf('quick', <span className="p-shelf-title">Short</span>, resolve(h.quick))}
      {shelf('recent', <span className="p-shelf-title">Recently added</span>, resolve(h.recent))}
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
