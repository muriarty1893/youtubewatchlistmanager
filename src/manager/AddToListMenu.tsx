// "Add N videos to": tick lists (or name a new one) and add the videos; from Watch Later, the
// switch makes it a move (the removal waits until YouTube confirms the adds).
import { Button, Checkbox, Popover, Stack, Switch, Text, TextInput } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { useEffect, useId, useState, type ReactElement } from 'react';
import { WL_CAP, type AppState, type Controller, type ListTarget } from '../app/controller';
import { fmt } from './format';
import classes from './AddToListMenu.module.css';
import { listColor } from './theme';

export interface AddToListMenuProps {
  controller: Controller;
  state: AppState;
  videoIds: string[];
  opened: boolean;
  onChange: (opened: boolean) => void;
  /** offer "Also remove from Watch Later" (the Watch Later view) */
  canMove: boolean;
  /** the button that opens it */
  children: ReactElement;
  /** a triage session: its list changes share undo records */
  group?: string | undefined;
  /** after the videos were queued, with the names of the lists */
  onDone?: (names: string[]) => void;
}

const videos = (n: number) => `${fmt(n)} video${n === 1 ? '' : 's'}`;

export function AddToListMenu({ controller, state, videoIds, opened, onChange, canMove, children, group, onDone }: AddToListMenuProps) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [naming, setNaming] = useState(false);
  const [newName, setNewName] = useState('');
  const [move, setMove] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const headingId = useId();

  useEffect(() => {
    if (!opened) return;
    setTicked(new Set());
    setNaming(false);
    setNewName('');
    setMove(state.settings.moveByDefault);
    setError(null);
  }, [opened]);

  const inWl = canMove ? new Set(state.list?.entries.map((e) => e.videoId)) : new Set<string>();
  const freed = videoIds.filter((v) => inWl.has(v)).length;
  const drafts = state.drafts.filter((d) => d.creatingOpId === undefined);

  const targets: Array<{ target: ListTarget; name: string }> = [
    ...state.lists.filter((l) => ticked.has(l.id)).map((l) => ({ target: { listId: l.id }, name: l.title })),
    ...drafts.filter((d) => ticked.has(d.id)).map((d) => ({ target: { draftId: d.id }, name: d.name })),
    ...(naming && newName.trim() !== '' ? [{ target: { newName }, name: newName.trim() }] : []),
  ];
  const moving = move && freed > 0;
  const verb = moving ? 'Move to' : 'Add to';
  const confirmLabel = targets.length === 0 ? `${verb} …` : targets.length === 1 ? `${verb} ${targets[0]!.name}` : `${verb} ${fmt(targets.length)} lists`;

  const toggle = (id: string) =>
    setTicked((t) => {
      const next = new Set(t);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const confirm = async () => {
    setSending(true);
    try {
      const r = await controller.addToLists(
        videoIds,
        targets.map((t) => t.target),
        { removeFromWatchLater: moving, ...(group !== undefined ? { group } : {}) },
      );
      if ('error' in r) setError(r.error);
      else {
        onChange(false);
        onDone?.(targets.map((t) => t.name));
      }
    } finally {
      setSending(false);
    }
  };

  const heading = `Add ${videos(videoIds.length)} to`;
  return (
    <Popover opened={opened} onChange={onChange} width={300} position="top" shadow="xl" radius="lg" trapFocus withArrow>
      <Popover.Target>{children}</Popover.Target>
      <Popover.Dropdown role="dialog" aria-labelledby={headingId} onKeyDown={(e) => e.stopPropagation()}>
        <Stack gap="sm">
          <Text fw={700} size="sm" id={headingId}>
            {heading}
          </Text>
          <Stack gap={6} className={classes.lists}>
            {state.lists.map((l, i) => (
              <Checkbox
                key={l.id}
                checked={ticked.has(l.id)}
                onChange={() => toggle(l.id)}
                disabled={l.pending === 'deleting'}
                label={
                  <span className={classes.item}>
                    <span className={classes.swatch} style={{ background: listColor(i) }} />
                    <span className={classes.name}>{l.title}</span>
                    <span className={classes.count}>{l.count === null ? '' : fmt(l.count)}</span>
                  </span>
                }
              />
            ))}
            {drafts.map((d) => (
              <Checkbox
                key={d.id}
                checked={ticked.has(d.id)}
                onChange={() => toggle(d.id)}
                label={
                  <span className={classes.item}>
                    <span className={classes.swatch} style={{ border: '1px dashed var(--wlm-text3)' }} />
                    <span className={classes.name} style={{ fontStyle: 'italic' }}>
                      {d.name}
                    </span>
                  </span>
                }
              />
            ))}
          </Stack>
          {naming ? (
            <TextInput
              size="xs"
              autoFocus
              aria-label="New list name"
              placeholder="New list name"
              value={newName}
              error={error}
              onChange={(e) => {
                setNewName(e.currentTarget.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && targets.length > 0) void confirm();
              }}
            />
          ) : (
            <Button variant="subtle" color="gray" size="compact-sm" leftSection={<IconPlus size={14} />} onClick={() => setNaming(true)} style={{ alignSelf: 'flex-start' }}>
              New list…
            </Button>
          )}
          {canMove && freed > 0 && (
            <Switch
              size="sm"
              label="Also remove from Watch Later"
              description={`Frees ${fmt(freed)} of your ${fmt(WL_CAP)} places`}
              checked={move}
              onChange={(e) => setMove(e.currentTarget.checked)}
            />
          )}
          {error !== null && !naming && (
            <Text size="xs" c="red">
              {error}
            </Text>
          )}
          <Button onClick={() => void confirm()} disabled={targets.length === 0 || sending} loading={sending}>
            {confirmLabel}
          </Button>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
