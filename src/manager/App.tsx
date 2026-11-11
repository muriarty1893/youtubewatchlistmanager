import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { WL_CAP, type AddResult, type Controller } from '../app/controller';
import type { HistoryRecord } from '../app/types';
import type { Entry } from '../youtube/types';
import type { Transport } from '../youtube/transport';
import { ActivityDrawer } from './ActivityDrawer';
import classes from './App.module.css';
import { Banners } from './Banners';
import { BulkBar } from './BulkBar';
import { ConfirmModal } from './ConfirmModal';
import { isLinkDrag } from './dnd';
import { DropOverlay } from './DropOverlay';
import { fmt } from './format';
import { isTypingTarget } from './keyboard';
import { marksByVideo, removingIds } from './listMarks';
import { Header } from './Header';
import { ListHeader } from './ListHeader';
import { DeleteListModal, RenameListModal } from './ListModals';
import { NoticeToast } from './NoticeToast';
import { SelfTestModal, type SelfTestKind } from './SelfTestModal';
import { Toast } from './Toast';
import { Sidebar } from './Sidebar';
import { Toolbar, type ViewMode } from './Toolbar';
import { TriageView } from './TriageView';
import { useController } from './useController';
import { useShortcuts } from './useShortcuts';
import { VideoGrid } from './VideoGrid';
import { VideoList } from './VideoList';
import toastClasses from './Toasts.module.css';

export interface AppProps {
  controller: Controller;
  /** the live connection, for the connection test (absent in previews) */
  transport?: Transport | undefined;
  /** fixed viewport for tests (no layout in happy-dom) */
  initialRect?: { width: number; height: number } | undefined;
}

type Confirm = { kind: 'remove'; ids: string[] } | { kind: 'undo'; record: HistoryRecord };

export function App({ controller, transport, initialRect }: AppProps) {
  const state = useController(controller);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const entries = controller.visible();
  const [view, setView] = useState<ViewMode>('grid');
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [selfTest, setSelfTest] = useState<SelfTestKind | null>(null);
  /** triage walks a fixed snapshot of what was on screen when it started */
  const [triage, setTriage] = useState<Entry[] | null>(null);
  const [dropping, setDropping] = useState(false);
  const dragDepth = useRef(0);
  const [addResult, setAddResult] = useState<{ text: string; problem: boolean } | null>(null);
  const [listDialog, setListDialog] = useState<'rename' | 'delete' | null>(null);
  const closeAddResult = useCallback(() => setAddResult(null), []);

  useEffect(() => rootRef.current?.focus(), []);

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

  const closeConfirm = () => {
    setConfirm(null);
    rootRef.current?.focus();
  };

  const { onKeyDown, resetExtend } = useShortcuts({
    controller,
    state,
    entries,
    focusedId,
    setFocusedId,
    requestRemove,
    requestUndo,
    searchRef,
    blocked: confirm !== null || activityOpen || selfTest !== null || triage !== null || listDialog !== null,
  });

  /** a click moves the keyboard focus to that card or row */
  const focusRow = useCallback(
    (entryId: string) => {
      resetExtend();
      setFocusedId(entryId);
    },
    [resetExtend],
  );

  const addText = (text: string) => {
    const r: AddResult = controller.addFromText(text);
    if (r.overCapacity) setAddResult({ text: `Watch Later would exceed ${fmt(WL_CAP)} videos — nothing added.`, problem: true });
    else if (r.queued.length + r.alreadyPresent.length + r.notYouTube.length === 0) setAddResult({ text: 'No YouTube links found.', problem: true });
    else {
      setAddResult({
        text: `Added to queue: ${fmt(r.queued.length)} · Already in Watch Later: ${fmt(r.alreadyPresent.length)} · Not YouTube links: ${fmt(r.notYouTube.length)}`,
        problem: false,
      });
    }
  };

  // Dropping or pasting YouTube links anywhere adds them (our own row drags are not links).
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

  const marks = useMemo(() => marksByVideo(state), [state.lists, state.listData]); // eslint-disable-line react-hooks/exhaustive-deps
  const removing = useMemo(() => removingIds(state), [state.source, state.pendingRemoval, state.operations]); // eslint-disable-line react-hooks/exhaustive-deps
  const addBack = useCallback(
    (videoId: string) => {
      controller.addBack([videoId]);
    },
    [controller],
  );
  const onAddBack = state.source.kind === 'list' ? addBack : undefined;
  const viewProps = { controller, state, entries, marks, removing, onAddBack, focusedId, onFocusRow: focusRow, initialRect };

  const selectedIds = [...state.selection.ids];
  const videoIdsOf = (entryIds: string[]) => {
    const byId = new Map(state.list?.entries.map((e) => [e.entryId, e.videoId]) ?? []);
    return entryIds.map((id) => byId.get(id)).filter((v): v is string => v !== undefined);
  };

  const confirmCount = confirm === null ? 0 : confirm.kind === 'remove' ? confirm.ids.length : confirm.record.items.length;

  const src = state.source;
  const openList = src.kind === 'list' ? state.lists.find((l) => l.id === src.id) : undefined;
  const openDraft = src.kind === 'draft' ? state.drafts.find((d) => d.id === src.id) : undefined;
  const closeListDialog = () => {
    setListDialog(null);
    rootRef.current?.focus();
  };

  return (
    <div
      className={classes.app}
      ref={rootRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onPaste={onPaste}
      data-app
    >
      <Header controller={controller} state={state} onActivity={() => setActivityOpen((o) => !o)} searchRef={searchRef} />
      <div className={classes.body}>
        <aside className={classes.sidebar} aria-label="Sidebar">
          <Sidebar controller={controller} state={state} />
        </aside>
        <main className={classes.main}>
          <Banners controller={controller} state={state} />
          <ListHeader
            state={state}
            onRename={() => setListDialog('rename')}
            onDelete={() => (openDraft ? controller.deleteDraft(openDraft.id) : setListDialog('delete'))}
          />
          <Toolbar controller={controller} state={state} matching={entries.length} view={view} onView={setView} onTriage={() => setTriage(controller.visible())} />
          {view === 'grid' ? <VideoGrid {...viewProps} /> : <VideoList {...viewProps} />}
        </main>
      </div>
      <div className={toastClasses.stack} data-toasts data-raised={selectedIds.length > 0 && triage === null}>
        <NoticeToast controller={controller} state={state} onUndo={requestUndo} />
        {addResult && <Toast data-add-result text={addResult.text} tone={addResult.problem ? 'red' : 'teal'} onClose={closeAddResult} />}
      </div>
      <BulkBar
        count={triage === null ? selectedIds.length : 0}
        matching={entries.length}
        allMatchingSelected={entries.every((e) => state.selection.ids.has(e.entryId))}
        onSelectAll={() => controller.selectAllMatching()}
        onRemove={() => requestRemove(selectedIds)}
        onMoveTop={() => controller.move(videoIdsOf(selectedIds), 'top')}
        onMoveBottom={() => controller.move(videoIdsOf(selectedIds), 'bottom')}
        onClear={() => controller.clearSelection()}
      />
      {dropping && <DropOverlay />}
      {triage !== null && (
        <TriageView
          controller={controller}
          entries={triage}
          total={state.list?.totalCount ?? 0}
          onExit={() => {
            setTriage(null);
            rootRef.current?.focus();
          }}
        />
      )}
      <ActivityDrawer
        opened={activityOpen}
        onClose={() => {
          setActivityOpen(false);
          rootRef.current?.focus();
        }}
        controller={controller}
        state={state}
        onUndo={requestUndo}
        onRunSelfTest={transport ? () => setSelfTest('watch-later') : undefined}
        onRunPlaylistTest={transport ? () => setSelfTest('playlist') : undefined}
      />
      {transport && (
        <SelfTestModal opened={selfTest !== null} kind={selfTest ?? 'watch-later'} onClose={() => setSelfTest(null)} transport={transport} controller={controller} />
      )}
      <RenameListModal
        opened={listDialog === 'rename' && (openList !== undefined || openDraft !== undefined)}
        current={openList?.title ?? openDraft?.name ?? ''}
        onRename={(name) => (openList ? controller.renameList(openList.id, name) : openDraft ? controller.renameDraft(openDraft.id, name) : null)}
        onClose={closeListDialog}
      />
      <DeleteListModal
        opened={listDialog === 'delete' && openList !== undefined}
        name={openList?.title ?? ''}
        impact={openList ? controller.deleteImpact(openList.id) : { total: 0, notInWatchLater: 0 }}
        onDelete={() => {
          if (openList) controller.deleteList(openList.id);
          closeListDialog();
        }}
        onClose={closeListDialog}
      />
      <ConfirmModal
        opened={confirm !== null}
        title={`Remove ${fmt(confirmCount)} videos from Watch Later?`}
        body={
          confirm?.kind === 'undo'
            ? `This undoes “${confirm.record.label}”. A backup of your list is saved first.`
            : 'A backup of your list is saved first.'
        }
        confirmLabel="Remove"
        onConfirm={() => {
          if (confirm?.kind === 'remove') controller.remove(confirm.ids);
          else if (confirm?.kind === 'undo') controller.undo(confirm.record.opId);
          closeConfirm();
        }}
        onCancel={closeConfirm}
      />
    </div>
  );
}
