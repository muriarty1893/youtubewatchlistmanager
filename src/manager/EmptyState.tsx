// What the main area shows when there are no videos to show: while loading, placeholders in the
// view's own layout (so nothing jumps); otherwise a message that says what to do next.
import { Button, Skeleton, Text, ThemeIcon } from '@mantine/core';
import { IconFilterOff, IconInbox, IconPlaylistAdd } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import classes from './EmptyState.module.css';

export function LoadingVideos({ view }: { view: 'grid' | 'list' }) {
  return (
    <div className={view === 'grid' ? classes.gridLoading : classes.listLoading} role="status" aria-busy="true" aria-label="Loading videos">
      {Array.from({ length: view === 'grid' ? 8 : 10 }, (_, i) =>
        view === 'grid' ? (
          <div key={i} className={classes.card}>
            <Skeleton className={classes.thumb} radius="md" />
            <Skeleton height={13} width="85%" radius="sm" />
            <Skeleton height={11} width="55%" radius="sm" />
          </div>
        ) : (
          <div key={i} className={classes.row}>
            <Skeleton width={96} height={54} radius="sm" />
            <div className={classes.rowText}>
              <Skeleton height={13} width="60%" radius="sm" />
              <Skeleton height={11} width="30%" radius="sm" />
            </div>
          </div>
        ),
      )}
    </div>
  );
}

function Message({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className={classes.empty}>
      <ThemeIcon size={52} radius="xl" variant="light" color="gray" aria-hidden>
        {icon}
      </ThemeIcon>
      <Text fw={700} size="lg">
        {title}
      </Text>
      <Text c="dimmed" size="sm" maw={360} ta="center">
        {text}
      </Text>
      {action}
    </div>
  );
}

export type EmptyKind = 'watch-later' | 'no-matches' | 'list';

export function EmptyState({ kind, onClearFilters }: { kind: EmptyKind; onClearFilters: () => void }) {
  if (kind === 'no-matches') {
    return (
      <Message
        icon={<IconFilterOff size={26} />}
        title="No videos match these filters"
        text="Try another search, or clear the filters to see everything."
        action={
          <Button variant="light" onClick={onClearFilters}>
            Clear filters
          </Button>
        }
      />
    );
  }
  if (kind === 'list') {
    return <Message icon={<IconPlaylistAdd size={26} />} title="This list is empty" text="Add videos with L, or drag them here." />;
  }
  return <Message icon={<IconInbox size={26} />} title="Your Watch Later is empty" text="Drop or paste YouTube links anywhere to add them." />;
}
