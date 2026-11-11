// Home: the landing page. What's new, what's half-watched, pinned lists, bookmarks and tidy-up
// suggestions, each one click from the full view.
import { ActionIcon, Anchor, Button, Progress, Text, Title, Tooltip, UnstyledButton } from '@mantine/core';
import {
  IconArchive,
  IconArrowRight,
  IconBookmark,
  IconClock,
  IconEye,
  IconEyeCheck,
  IconHourglass,
  IconPin,
  IconPinFilled,
  IconPlayerPlay,
  IconPlaylist,
  IconSparkles,
} from '@tabler/icons-react';
import { useMemo, type ReactNode } from 'react';
import { WL_CAP, type AppState, type Controller } from '../app/controller';
import type { Source } from '../app/types';
import { totalTime, type ViewQuery } from '../view/query';
import type { Entry } from '../youtube/types';
import classes from './Dashboard.module.css';
import { dashboardOf, type BookmarkLink, type ListTile } from './dashboard';
import { fmt, formatDuration, thumbFor, watchUrl } from './format';
import { listColor } from './theme';

export interface DashboardProps {
  controller: Controller;
  state: AppState;
  /** opens a view, with a sort or filters set */
  onOpen: (source: Source, query?: Partial<ViewQuery>) => void;
  onBookmark: (b: BookmarkLink) => void;
}

function Section({ title, icon, action, children }: { title: string; icon: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={classes.section} aria-label={title}>
      <div className={classes.sectionHead}>
        <span className={classes.sectionIcon} aria-hidden>
          {icon}
        </span>
        <Title order={3} className={classes.sectionTitle}>
          {title}
        </Title>
        <div className={classes.spacer} />
        {action}
      </div>
      {children}
    </section>
  );
}

function SeeAll({ onClick, label = 'See all' }: { onClick: () => void; label?: string }) {
  return (
    <Button variant="subtle" color="gray" size="compact-sm" rightSection={<IconArrowRight size={14} />} onClick={onClick}>
      {label}
    </Button>
  );
}

function VideoRow({ e, watched, onWatched }: { e: Entry; watched: boolean; onWatched: () => void }) {
  return (
    <li className={classes.video} data-watched={watched}>
      <a className={classes.thumb} href={watchUrl(e.videoId)} target="_blank" rel="noreferrer" aria-label={`Play ${e.title}`}>
        {e.available ? <img src={thumbFor(e.videoId, e.thumbnailUrl)} loading="lazy" alt="" /> : <span className={classes.noThumb}>?</span>}
        <span className={classes.play} aria-hidden>
          <IconPlayerPlay size={18} />
        </span>
        {e.durationSec !== null && <span className={classes.duration}>{formatDuration(e.durationSec)}</span>}
        {e.progressPct !== null && <span className={classes.progress} style={{ width: `${e.progressPct}%` }} />}
      </a>
      <div className={classes.videoText}>
        <Anchor href={watchUrl(e.videoId)} target="_blank" rel="noreferrer" className={classes.videoTitle} lineClamp={2} underline="hover" title={e.title}>
          {e.title}
        </Anchor>
        <Text size="xs" c="dimmed" truncate>
          {e.channelName ?? '—'}
          {e.progressPct !== null && e.progressPct > 0 ? ` · ${e.progressPct}% watched` : ''}
        </Text>
      </div>
      <Tooltip label={watched ? 'Watched — click to unmark' : 'Mark as watched'} openDelay={400}>
        <ActionIcon
          className={classes.videoEye}
          variant={watched ? 'light' : 'subtle'}
          color={watched ? 'teal' : 'gray'}
          size="md"
          aria-label={watched ? `Mark as not watched: ${e.title}` : `Mark as watched: ${e.title}`}
          aria-pressed={watched}
          onClick={onWatched}
        >
          {watched ? <IconEyeCheck size={16} /> : <IconEye size={16} />}
        </ActionIcon>
      </Tooltip>
    </li>
  );
}

function VideoStack({ entries, state, controller, empty }: { entries: Entry[]; state: AppState; controller: Controller; empty: string }) {
  if (entries.length === 0)
    return (
      <Text c="dimmed" size="sm" className={classes.stackEmpty}>
        {empty}
      </Text>
    );
  return (
    <ul className={classes.stack}>
      {entries.map((e) => (
        <VideoRow key={e.videoId} e={e} watched={state.watched.has(e.videoId)} onWatched={() => controller.markWatched([e.videoId])} />
      ))}
    </ul>
  );
}

function ListCard({ t, onOpen, onPin }: { t: ListTile; onOpen: () => void; onPin: () => void }) {
  return (
    <div className={classes.listCard} style={{ ['--list-color' as string]: listColor(t.index) }}>
      <UnstyledButton className={classes.listOpen} onClick={onOpen} aria-label={`Open ${t.title}`}>
        <div className={classes.mosaic} data-count={t.thumbs.length}>
          {t.thumbs.length === 0 ? (
            <IconPlaylist size={28} className={classes.mosaicEmpty} />
          ) : (
            t.thumbs.map((e) => <img key={e.entryId} src={thumbFor(e.videoId, e.thumbnailUrl)} loading="lazy" alt="" />)
          )}
        </div>
        <div className={classes.listText}>
          <span className={classes.listName}>{t.title}</span>
          <span className={classes.listMeta}>
            {t.count === null ? '—' : `${fmt(t.count)} video${t.count === 1 ? '' : 's'}`}
            {t.seconds !== null && t.seconds > 0 ? ` · ${totalTime(t.seconds)}` : ''}
          </span>
        </div>
      </UnstyledButton>
      <Tooltip label={t.pinned ? 'Unpin from Home' : 'Pin to Home'}>
        <ActionIcon className={classes.pin} data-on={t.pinned} variant="subtle" color={t.pinned ? 'teal' : 'gray'} aria-label={t.pinned ? `Unpin ${t.title}` : `Pin ${t.title}`} aria-pressed={t.pinned} onClick={onPin}>
          {t.pinned ? <IconPinFilled size={16} /> : <IconPin size={16} />}
        </ActionIcon>
      </Tooltip>
    </div>
  );
}

export function Dashboard({ controller, state, onOpen, onBookmark }: DashboardProps) {
  const d = useMemo(() => dashboardOf(state), [state]);
  const wlShare = Math.min(100, (d.wlCount / WL_CAP) * 100);
  const loading = state.list === null;
  const wl = (q?: Partial<ViewQuery>) => onOpen({ kind: 'wl' }, q);

  const tips: Array<{ n: number; text: string; go: () => void }> = [
    { n: d.cleanup.watchedInWl, text: 'watched but still in Watch Later', go: () => wl({ watched: 'only' }) },
    { n: d.cleanup.unavailable, text: 'unavailable (deleted or private)', go: () => wl({ unavailableOnly: true }) },
    { n: d.cleanup.shorts, text: 'Shorts', go: () => wl({ duration: 'shorts' }) },
    { n: d.cleanup.old, text: 'published over 2 years ago', go: () => wl({ sort: 'published', desc: true }) },
  ].filter((t) => t.n > 0);

  return (
    <div className={classes.page} data-dashboard>
      <div className={classes.hero}>
        <Title order={1} className={classes.heroTitle}>
          Home
        </Title>
        <Text c="dimmed" size="sm">
          {loading ? 'Loading your Watch Later…' : `${fmt(d.wlCount)} videos waiting · ${totalTime(d.wlSeconds)} of watching`}
        </Text>
      </div>

      <div className={classes.stats}>
        <UnstyledButton className={classes.stat} onClick={() => wl()}>
          <span className={classes.statLabel}>
            <IconClock size={15} aria-hidden /> Watch Later
          </span>
          <span className={classes.statValue}>{fmt(d.wlCount)}</span>
          <Progress value={wlShare} size="sm" color={wlShare > 90 ? 'red' : 'teal'} aria-label={`${fmt(d.wlCount)} of ${fmt(WL_CAP)}`} />
          <span className={classes.statNote}>{`${fmt(Math.max(0, WL_CAP - d.wlCount))} free of ${fmt(WL_CAP)}`}</span>
        </UnstyledButton>
        <div className={classes.stat}>
          <span className={classes.statLabel}>
            <IconHourglass size={15} aria-hidden /> Watch time
          </span>
          <span className={classes.statValue}>{totalTime(d.wlSeconds)}</span>
          <span className={classes.statNote}>{d.wlCount > 0 ? `about ${totalTime(d.wlSeconds / Math.max(1, d.wlCount))} a video` : 'in Watch Later'}</span>
        </div>
        <div className={classes.stat}>
          <span className={classes.statLabel}>
            <IconPlaylist size={15} aria-hidden /> Lists
          </span>
          <span className={classes.statValue}>{fmt(d.listCount)}</span>
          <span className={classes.statNote}>{`${fmt(d.bookmarks.length)} bookmark${d.bookmarks.length === 1 ? '' : 's'}`}</span>
        </div>
        <div className={classes.stat}>
          <span className={classes.statLabel}>
            <IconArchive size={15} aria-hidden /> Watched
          </span>
          <span className={classes.statValue}>{fmt(d.watchedCount)}</span>
          <span className={classes.statNote}>marked or archived</span>
        </div>
      </div>

      <div className={classes.columns}>
        <Section title="Recently added" icon={<IconSparkles size={16} />} action={<SeeAll onClick={() => wl({ sort: 'youtube', desc: false })} />}>
          <VideoStack entries={d.recent} state={state} controller={controller} empty={loading ? 'Loading…' : 'Nothing in Watch Later yet.'} />
        </Section>
        <Section title="Continue watching" icon={<IconPlayerPlay size={16} />}>
          <VideoStack entries={d.continueWatching} state={state} controller={controller} empty="Nothing half-watched right now." />
        </Section>
        <Section
          title="Got 10 minutes?"
          icon={<IconHourglass size={16} />}
          action={<SeeAll label="All short ones" onClick={() => wl({ duration: 'under20', sort: 'duration', desc: false })} />}
        >
          <VideoStack entries={d.quick} state={state} controller={controller} empty="No short videos waiting." />
        </Section>
      </div>

      {state.listsEnabled && (
        <Section title={d.anyPinned ? 'Pinned lists' : 'Your lists'} icon={<IconPin size={16} />}>
          {d.lists.length > 0 ? (
            <>
              <div className={classes.lists}>
                {d.lists.map((t) => (
                  <ListCard key={t.id} t={t} onOpen={() => onOpen({ kind: 'list', id: t.id })} onPin={() => controller.togglePinned(t.id)} />
                ))}
              </div>
              {!d.anyPinned && (
                <Text c="dimmed" size="xs" mt={8}>
                  Pin the lists you use most to keep them here.
                </Text>
              )}
            </>
          ) : (
            <Text c="dimmed" size="sm">
              No lists yet — make one with “New list”, or import your playlists from the side panel’s list menu.
            </Text>
          )}
        </Section>
      )}

      <div className={classes.pair}>
        <Section title="Bookmarks" icon={<IconBookmark size={16} />}>
          {d.bookmarks.length > 0 ? (
            <div className={classes.bookmarks}>
              {d.bookmarks.map((b) => (
                <UnstyledButton key={b.id} className={classes.bookmark} onClick={() => onBookmark(b)}>
                  <IconBookmark size={14} aria-hidden className={classes.bookmarkIcon} />
                  <span className={classes.bookmarkName}>{b.name}</span>
                  <span className={classes.bookmarkWhere}>
                    {b.index !== null && <span className={classes.dot} style={{ background: listColor(b.index) }} />}
                    {b.where}
                  </span>
                </UnstyledButton>
              ))}
            </div>
          ) : (
            <Text c="dimmed" size="sm">
              Press B in Custom order to drop a named line between videos; it shows up here.
            </Text>
          )}
        </Section>
        <Section title="Clean up" icon={<IconSparkles size={16} />}>
          {tips.length > 0 ? (
            <div className={classes.tips}>
              {tips.map((t) => (
                <UnstyledButton key={t.text} className={classes.tip} onClick={t.go}>
                  <span className={classes.tipCount}>{fmt(t.n)}</span>
                  <span className={classes.tipText}>{t.text}</span>
                  <IconArrowRight size={14} aria-hidden className={classes.tipArrow} />
                </UnstyledButton>
              ))}
            </div>
          ) : (
            <Text c="dimmed" size="sm">
              {loading ? 'Loading…' : 'Nothing to tidy up. Nice.'}
            </Text>
          )}
        </Section>
      </div>

    </div>
  );
}
