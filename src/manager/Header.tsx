import { ActionIcon, Badge, Button, Kbd, Progress, Text, TextInput, ThemeIcon, Tooltip } from '@mantine/core';
import { IconActivity, IconKeyboard, IconListDetails, IconRefresh, IconSearch, IconSettings } from '@tabler/icons-react';
import type { RefObject } from 'react';
import { WL_CAP, type AppState, type Controller } from '../app/controller';
import { fmt, syncedAgo } from './format';
import { useNow } from './useController';
import classes from './Header.module.css';

export interface HeaderProps {
  controller: Controller;
  state: AppState;
  onActivity: () => void;
  onSettings: () => void;
  onShortcuts: () => void;
  searchRef: RefObject<HTMLInputElement | null>;
}

function CapacityMeter({ total }: { total: number }) {
  const full = total > WL_CAP * 0.9;
  return (
    <div className={classes.meter} data-testid="capacity" data-full={String(full)}>
      <Text size="xs" c="dimmed" style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span>{`${fmt(total)} of ${fmt(WL_CAP)}`}</span>
        <span>{`${fmt(Math.max(0, WL_CAP - total))} free`}</span>
      </Text>
      <Progress value={(total / WL_CAP) * 100} size={5} color={full ? 'var(--wlm-amber)' : 'teal'} aria-label="Watch Later capacity" />
    </div>
  );
}

function SyncStatus({ controller, state }: { controller: Controller; state: AppState }) {
  const now = useNow();
  const { phase, loaded, total, error } = state.sync;
  let text: string;
  const lists = state.listSync;
  if (phase === 'loading') text = `Loading ${fmt(loaded)} of ${fmt(total)}`;
  else if (phase === 'error') text = "Couldn't sync";
  else if (lists !== null) text = `Checking lists ${fmt(Math.min(lists.done + 1, lists.total))} of ${fmt(lists.total)}`;
  else text = state.list ? syncedAgo(state.list.syncedAt, now) : '';
  return (
    <div className={classes.sync}>
      <Text size="xs" c={phase === 'error' ? 'red' : 'dimmed'} title={error?.message}>
        {text}
      </Text>
      {phase === 'loading' && total > 0 && <Progress value={(loaded / total) * 100} size={4} w={60} aria-label="Loading progress" />}
      <Tooltip label="Refresh">
        <ActionIcon variant="subtle" color="gray" aria-label="Refresh" onClick={() => void controller.refresh(true)}>
          <IconRefresh size={16} />
        </ActionIcon>
      </Tooltip>
    </div>
  );
}

export function Header({ controller, state, onActivity, onSettings, onShortcuts, searchRef }: HeaderProps) {
  const attention = state.operations.filter((o) => o.status === 'failed' || o.status === 'partial' || o.status === 'paused').length;
  return (
    <header className={classes.header}>
      <div className={classes.brand}>
        <ThemeIcon size={28} radius="md" color="teal" aria-hidden>
          <IconListDetails size={16} />
        </ThemeIcon>
        Watch Later
      </div>
      <TextInput
        ref={searchRef}
        aria-label="Search"
        placeholder="Search titles and channels"
        value={state.query.search}
        onChange={(e) => controller.setQuery({ search: e.currentTarget.value })}
        leftSection={<IconSearch size={16} />}
        rightSection={<Kbd size="xs">/</Kbd>}
        w={420}
      />
      <div className={classes.spacer} />
      {state.list !== null ? <CapacityMeter total={state.list.totalCount} /> : <div className={classes.meter} />}
      <SyncStatus controller={controller} state={state} />
      <Tooltip label="Keyboard shortcuts (?)">
        <ActionIcon variant="subtle" color="gray" size="lg" aria-label="Keyboard shortcuts" onClick={onShortcuts}>
          <IconKeyboard size={18} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label="Settings">
        <ActionIcon variant="subtle" color="gray" size="lg" aria-label="Settings" onClick={onSettings}>
          <IconSettings size={18} />
        </ActionIcon>
      </Tooltip>
      <Button
        variant="default"
        leftSection={<IconActivity size={16} />}
        rightSection={attention > 0 ? <Badge size="sm" circle>{attention}</Badge> : null}
        onClick={onActivity}
      >
        Activity
      </Button>
    </header>
  );
}
