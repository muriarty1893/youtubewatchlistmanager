import { Button, Kbd, Progress, Text, type ButtonProps } from '@mantine/core';
import { IconArrowLeft, IconCheck, IconExternalLink, IconTrash } from '@tabler/icons-react';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Controller } from '../app/controller';
import type { Entry } from '../youtube/types';
import { fmt, formatDuration, thumbFor, watchUrl } from './format';
import classes from './TriageView.module.css';

/** removals go out in batches of this size, and when triage ends */
const BATCH = 10;

function Action({ children, kbd, onClick, ...props }: ButtonProps & { children: ReactNode; kbd: string; onClick: () => void }) {
  return (
    <Button
      size="md"
      justify="space-between"
      rightSection={<Kbd size="xs">{kbd}</Kbd>}
      onClick={onClick}
      // a click leaves the focus on the triage layer, so held keys can't repeat the button
      onMouseDown={(e) => e.preventDefault()}
      {...props}
    >
      {children}
    </Button>
  );
}

/** One video at a time over a fixed snapshot of the filtered list (spec §5.6). */
export function TriageView({ controller, entries, total, onExit }: { controller: Controller; entries: Entry[]; total: number; onExit: () => void }) {
  const [index, setIndex] = useState(0);
  const [decisions, setDecisions] = useState<ReadonlyMap<string, 'keep' | 'remove'>>(new Map());
  const [message, setMessage] = useState<string | null>(null);
  const unsent = useRef<string[]>([]);
  /** entries already sent for removal: changing their decision here is no longer possible */
  const sent = useRef(new Set<string>());
  const rootRef = useRef<HTMLDivElement>(null);
  // all batches of one triage session share one backup
  const backupGroup = useRef(`triage-${Date.now()}-${Math.random().toString(36).slice(2)}`);

  useEffect(() => rootRef.current?.focus(), []);

  const flush = () => {
    const ids = unsent.current;
    if (ids.length === 0) return;
    unsent.current = [];
    const op = controller.remove(ids, `Triage: remove ${fmt(ids.length)} video${ids.length === 1 ? '' : 's'}`, { backupGroup: backupGroup.current });
    if (op) for (const id of ids) sent.current.add(id);
  };

  const decide = (entry: Entry, decision: 'keep' | 'remove') => {
    const wasSent = sent.current.has(entry.entryId);
    if (decision === 'keep' && wasSent) {
      // the removal is on its way: it stays a removal until it's undone from Activity
      setMessage('Already sent — use Undo in Activity');
    } else {
      setMessage(null);
      if (decision === 'remove' && !wasSent && !unsent.current.includes(entry.entryId)) unsent.current.push(entry.entryId);
      if (decision === 'keep') unsent.current = unsent.current.filter((id) => id !== entry.entryId);
      setDecisions((m) => new Map(m).set(entry.entryId, decision));
    }
    if (unsent.current.length >= BATCH) flush();
    const next = index + 1;
    if (next >= entries.length) flush();
    setIndex(next);
  };

  const back = () => {
    setIndex((i) => Math.max(0, i - 1));
    setMessage(null);
  };

  const exit = () => {
    flush();
    onExit();
  };

  const current = entries[index];
  const open = (e: Entry) => window.open(watchUrl(e.videoId), '_blank', 'noopener');

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape') return exit();
    // Enter or Space on a focused button presses that button (once: a held key must not repeat it)
    if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).closest('button')) {
      if (e.repeat) e.preventDefault();
      return;
    }
    if (current === undefined) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    switch (key) {
      case 'd':
      case 'Backspace':
        e.preventDefault();
        if (e.repeat) break; // a held key removes one video, not a run of them
        decide(current, 'remove');
        break;
      case 'k':
      case ' ':
        e.preventDefault();
        decide(current, 'keep');
        break;
      case 'ArrowLeft':
        back();
        break;
      case 'o':
        open(current);
        break;
    }
  };

  const kept = [...decisions.values()].filter((d) => d === 'keep').length;
  const removed = decisions.size - kept;
  const tally = `Kept ${fmt(kept)} · Removed ${fmt(removed)}`;
  const position = Math.min(index + 1, entries.length);

  return (
    <div className={classes.layer} role="dialog" aria-label="Triage" tabIndex={0} ref={rootRef} onKeyDown={onKeyDown}>
      <div className={classes.top}>
        <span className={classes.what}>
          Triage<span>{`${fmt(entries.length)} videos`}</span>
        </span>
        <div className={classes.spacer} />
        <div className={classes.progress}>
          <div className={classes.progressText}>
            <span>{`${fmt(position)} of ${fmt(entries.length)}`}</span>
            <span>{`${fmt(entries.length - index)} left`}</span>
          </div>
          <Progress value={entries.length === 0 ? 100 : (index / entries.length) * 100} size={5} aria-label="Triage progress" />
        </div>
        <Button variant="default" rightSection={<Kbd size="xs">Esc</Kbd>} onClick={exit}>
          Exit
        </Button>
      </div>

      {current === undefined ? (
        <div className={classes.end}>
          <Text size="xl" fw={700}>
            {tally}
          </Text>
          <Button size="md" onClick={exit} style={{ justifySelf: 'center' }}>
            Done
          </Button>
        </div>
      ) : (
        <>
          <div className={classes.body}>
            <div className={classes.thumb} data-thumb>
              {current.available ? (
                <img src={thumbFor(current.videoId, current.thumbnailUrl, 'hq')} alt="" draggable={false} />
              ) : (
                <div className={classes.placeholder}>{current.title}</div>
              )}
              {current.durationSec !== null && <span className={classes.duration}>{formatDuration(current.durationSec)}</span>}
              {current.progressPct !== null && <span className={classes.bar} style={{ width: `${current.progressPct}%` }} />}
            </div>
            <div className={classes.info}>
              <h2 className={classes.title}>{current.title}</h2>
              <Text c="dimmed" mt={-8}>
                {current.channelName ?? '—'}
              </Text>
              <div className={classes.facts}>
                <div className={classes.fact}>
                  <small>Length</small>
                  <b>{current.durationSec === null ? '—' : formatDuration(current.durationSec)}</b>
                </div>
                <div className={classes.fact}>
                  <small>Published</small>
                  <b>{current.publishedText ?? '—'}</b>
                </div>
                <div className={classes.fact}>
                  <small>Watched</small>
                  <b>{current.progressPct === null ? 'Not started' : `${current.progressPct}%`}</b>
                </div>
                <div className={classes.fact}>
                  <small>In Watch Later</small>
                  <b>{`#${fmt(current.position + 1)} of ${fmt(total)}`}</b>
                </div>
              </div>
              {decisions.get(current.entryId) && (
                <Text size="sm" c="dimmed">{`Decided: ${decisions.get(current.entryId) === 'keep' ? 'keep' : 'remove'}`}</Text>
              )}
              <div className={classes.actions}>
                <Action kbd="K" variant="light" leftSection={<IconCheck size={16} />} onClick={() => decide(current, 'keep')}>
                  Keep
                </Action>
                <Action kbd="D" variant="light" color="red" leftSection={<IconTrash size={16} />} onClick={() => decide(current, 'remove')}>
                  Remove from Watch Later
                </Action>
                <div className={classes.pair}>
                  <Action kbd="←" variant="subtle" color="gray" leftSection={<IconArrowLeft size={16} />} onClick={back} disabled={index === 0}>
                    Back
                  </Action>
                  <Action kbd="O" variant="subtle" color="gray" leftSection={<IconExternalLink size={16} />} onClick={() => open(current)}>
                    Open
                  </Action>
                </div>
              </div>
              {message && (
                <Text size="sm" c="yellow">
                  {message}
                </Text>
              )}
            </div>
          </div>
          <div className={classes.foot}>
            <span>{tally}</span>
            <div className={classes.spacer} />
            <Text size="xs" c="dimmed">
              Removals are sent 10 at a time, and when you exit.
            </Text>
          </div>
        </>
      )}
    </div>
  );
}
