import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Controller } from '../app/controller';
import type { Entry } from '../youtube/types';
import { ActivityPanel } from './ActivityPanel';
import { Banners } from './Banners';
import { ConfirmDialog } from './ConfirmDialog';
import { Filters } from './Filters';
import { fmt } from './format';
import { isTypingTarget } from './keyboard';
import { SelectionBar } from './SelectionBar';
import { CSS } from './styles';
import { TopBar } from './TopBar';
import { TriageView } from './TriageView';
import { useController } from './useController';
import { VideoList } from './VideoList';

export interface AppProps {
  controller: Controller;
  /** fixed viewport for tests (no layout in happy-dom) */
  initialRect?: { width: number; height: number };
  /** opens the Plan 1 connection test (provided by the content script) */
  onRunSelfTest?: () => void;
}

export function App({ controller, initialRect, onRunSelfTest }: AppProps) {
  const state = useController(controller);
  const entries = controller.visible();
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [confirmIds, setConfirmIds] = useState<string[] | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [triage, setTriage] = useState<Entry[] | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => rootRef.current?.focus(), []);

  const selectedIds = [...state.selection.ids];
  const videoIdsOf = (entryIds: string[]) => {
    const byId = new Map(state.list?.entries.map((e) => [e.entryId, e.videoId]) ?? []);
    return entryIds.map((id) => byId.get(id)).filter((v): v is string => v !== undefined);
  };

  const requestRemove = (ids: string[]) => {
    if (ids.length === 0) return;
    if (ids.length === 1) controller.remove(ids);
    else setConfirmIds(ids);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (isTypingTarget(e.target)) {
      if (e.key === 'Escape') (e.target as HTMLElement).blur();
      return;
    }
    if (confirmIds !== null) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (e.ctrlKey || e.metaKey) {
      if (key === 'a') {
        e.preventDefault();
        controller.selectAllMatching();
      } else if (key === 'z') {
        e.preventDefault();
        controller.undo();
      }
      return;
    }
    const index = focusedId === null ? -1 : entries.findIndex((x) => x.entryId === focusedId);
    const moveFocus = (delta: number) => {
      const next = entries[Math.min(Math.max(index + delta, 0), entries.length - 1)];
      if (!next) return;
      if (e.shiftKey) {
        if (state.selection.anchor === null && focusedId !== null) controller.toggle(focusedId);
        controller.selectRange(next.entryId);
      }
      setFocusedId(next.entryId);
    };
    switch (key) {
      case 'j':
        e.preventDefault();
        moveFocus(1);
        break;
      case 'k':
        e.preventDefault();
        moveFocus(-1);
        break;
      case 'x':
        if (focusedId !== null) controller.toggle(focusedId);
        break;
      case 'Escape':
        controller.clearSelection();
        break;
      case 'Delete':
        requestRemove(selectedIds);
        break;
      case '/':
        e.preventDefault();
        searchRef.current?.focus();
        break;
    }
  };

  return (
    <div className="wlm-app" ref={rootRef} tabIndex={0} onKeyDown={onKeyDown}>
      <style>{CSS}</style>
      <TopBar
        controller={controller}
        state={state}
        onActivity={() => setActivityOpen((o) => !o)}
        onTriage={() => setTriage(controller.visible())}
      />
      <Banners controller={controller} state={state} />
      <Filters controller={controller} state={state} matching={entries.length} searchRef={searchRef} />
      <VideoList controller={controller} state={state} entries={entries} focusedId={focusedId} initialRect={initialRect} />
      <SelectionBar
        count={selectedIds.length}
        onRemove={() => requestRemove(selectedIds)}
        onMoveTop={() => controller.move(videoIdsOf(selectedIds), 'top')}
        onMoveBottom={() => controller.move(videoIdsOf(selectedIds), 'bottom')}
        onClear={() => controller.clearSelection()}
      />
      {activityOpen && (
        <ActivityPanel controller={controller} state={state} onClose={() => setActivityOpen(false)} onRunSelfTest={onRunSelfTest} />
      )}
      {triage !== null && (
        <TriageView
          controller={controller}
          entries={triage}
          onExit={() => {
            setTriage(null);
            rootRef.current?.focus();
          }}
        />
      )}
      {confirmIds !== null && (
        <ConfirmDialog
          title={`Remove ${fmt(confirmIds.length)} videos from Watch Later?`}
          body="A backup of your list is saved first."
          confirmLabel="Remove"
          onConfirm={() => {
            controller.remove(confirmIds);
            setConfirmIds(null);
            rootRef.current?.focus();
          }}
          onCancel={() => {
            setConfirmIds(null);
            rootRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}
