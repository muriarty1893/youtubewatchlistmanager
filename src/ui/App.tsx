import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import type { AddResult, Controller } from '../app/controller';
import type { HistoryRecord } from '../app/types';
import type { Entry } from '../youtube/types';
import { ActivityPanel } from './ActivityPanel';
import { Banners } from './Banners';
import { ConfirmDialog } from './ConfirmDialog';
import { DropOverlay, isLinkDrag } from './DropOverlay';
import { Filters } from './Filters';
import { fmt } from '../manager/format';
import { isTypingTarget } from '../manager/keyboard';
import { SelectionBar } from './SelectionBar';
import { CSS } from './styles';
import { TopBar } from './TopBar';
import { TriageView } from './TriageView';
import { useController } from '../manager/useController';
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
  /** where the current run of Shift+J/K started (null: the next one starts at the focused row) */
  const extendFrom = useRef<string | null>(null);
  /** a click moves the keyboard focus to that row */
  const focusRow = useCallback((entryId: string) => {
    extendFrom.current = null;
    setFocusedId(entryId);
  }, []);
  const [confirm, setConfirm] = useState<{ kind: 'remove'; ids: string[] } | { kind: 'undo'; record: HistoryRecord } | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [triage, setTriage] = useState<Entry[] | null>(null);
  const [dropping, setDropping] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const dragDepth = useRef(0);

  useEffect(() => {
    if (toast === null) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const addText = (text: string) => {
    const r: AddResult = controller.addFromText(text);
    if (r.overCapacity) setToast(`Watch Later would exceed ${fmt(5000)} videos — nothing added.`);
    else if (r.queued.length + r.alreadyPresent.length + r.notYouTube.length === 0) setToast('No YouTube links found.');
    else {
      setToast(
        `Added to queue: ${fmt(r.queued.length)} · Already in Watch Later: ${fmt(r.alreadyPresent.length)} · Not YouTube links: ${fmt(r.notYouTube.length)}`,
      );
    }
  };

  const onDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!isLinkDrag(e.dataTransfer?.types)) return;
    dragDepth.current++;
    setDropping(true);
  };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (isLinkDrag(e.dataTransfer?.types)) e.preventDefault();
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!isLinkDrag(e.dataTransfer?.types)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDropping(false);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!isLinkDrag(e.dataTransfer?.types)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDropping(false);
    addText(`${e.dataTransfer.getData('text/uri-list')}\n${e.dataTransfer.getData('text/plain')}`);
  };
  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    if (isTypingTarget(e.target)) return;
    const text = e.clipboardData.getData('text');
    if (text) {
      e.preventDefault();
      addText(text);
    }
  };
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
    else setConfirm({ kind: 'remove', ids });
  };

  /** Undoing an add removes videos again: more than one asks first, like any bulk removal. */
  const requestUndo = (opId?: string) => {
    const target = controller.undoTarget(opId);
    if (target === null) {
      controller.undo(opId);
      return;
    }
    if (target.kind === 'add' && target.items.length > 1) setConfirm({ kind: 'undo', record: target });
    else controller.undo(target.opId);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (isTypingTarget(e.target)) {
      if (e.key === 'Escape') (e.target as HTMLElement).blur();
      return;
    }
    if (confirm !== null) return;
    if (e.repeat && e.key === 'Delete') return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (e.ctrlKey || e.metaKey) {
      if (key === 'a') {
        e.preventDefault();
        controller.selectAllMatching();
      } else if (key === 'z') {
        e.preventDefault();
        requestUndo();
      }
      return;
    }
    const index = focusedId === null ? -1 : entries.findIndex((x) => x.entryId === focusedId);
    const moveFocus = (delta: number) => {
      const next = entries[Math.min(Math.max(index + delta, 0), entries.length - 1)];
      if (!next) return;
      if (e.shiftKey) {
        // a run whose start was unselected since (Esc, Clear, x) is over: start again here
        if (extendFrom.current !== null && !state.selection.ids.has(extendFrom.current)) extendFrom.current = null;
        extendFrom.current ??= focusedId ?? next.entryId;
        controller.dragSelect(state.selection, extendFrom.current, next.entryId);
      } else {
        extendFrom.current = null;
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
        extendFrom.current = null;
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
    <div
      className="wlm-app"
      ref={rootRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onPaste={onPaste}
    >
      <style>{CSS}</style>
      <TopBar
        controller={controller}
        state={state}
        onActivity={() => setActivityOpen((o) => !o)}
        onTriage={() => setTriage(controller.visible())}
      />
      <Banners controller={controller} state={state} />
      <Filters controller={controller} state={state} matching={entries.length} searchRef={searchRef} />
      <VideoList
        controller={controller}
        state={state}
        entries={entries}
        focusedId={focusedId}
        onFocusRow={focusRow}
        initialRect={initialRect}
      />
      <SelectionBar
        count={selectedIds.length}
        onRemove={() => requestRemove(selectedIds)}
        onMoveTop={() => controller.move(videoIdsOf(selectedIds), 'top')}
        onMoveBottom={() => controller.move(videoIdsOf(selectedIds), 'bottom')}
        onClear={() => controller.clearSelection()}
      />
      {activityOpen && (
        <ActivityPanel
          controller={controller}
          state={state}
          onClose={() => setActivityOpen(false)}
          onUndo={requestUndo}
          onRunSelfTest={onRunSelfTest}
        />
      )}
      {dropping && <DropOverlay />}
      {toast && <div className="toast">{toast}</div>}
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
      {confirm !== null && (
        <ConfirmDialog
          title={`Remove ${fmt(confirm.kind === 'remove' ? confirm.ids.length : confirm.record.items.length)} videos from Watch Later?`}
          body={
            confirm.kind === 'remove'
              ? 'A backup of your list is saved first.'
              : `This undoes “${confirm.record.label}”. A backup of your list is saved first.`
          }
          confirmLabel="Remove"
          onConfirm={() => {
            if (confirm.kind === 'remove') controller.remove(confirm.ids);
            else controller.undo(confirm.record.opId);
            setConfirm(null);
            rootRef.current?.focus();
          }}
          onCancel={() => {
            setConfirm(null);
            rootRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}
