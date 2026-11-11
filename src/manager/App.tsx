import { Button } from '@mantine/core';
import { IconChevronDown, IconPlaylistAdd } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { WL_CAP, type AddResult, type Controller } from '../app/controller';
import type { HistoryRecord, Row, Source } from '../app/types';
import { NO_FILTERS, isFiltered, type ViewQuery } from '../view/query';
import { descendants, parentOf } from '../lists/tree';
import { dividerToken, withDividers, type ViewItem } from '../order/order';
import { DIVIDER_DRAG_TYPE } from './DividerLine';
import { ROW_DRAG_TYPE } from './dnd';
import { AddToListMenu } from './AddToListMenu';
import type { Transport } from '../youtube/transport';
import { ActivityDrawer } from './ActivityDrawer';
import classes from './App.module.css';
import { Banners } from './Banners';
import { BulkBar } from './BulkBar';
import { ConfirmModal } from './ConfirmModal';
import { isLinkDrag } from './dnd';
import { DropOverlay } from './DropOverlay';
import { EmptyState, LoadingVideos } from './EmptyState';
import { Dashboard } from './Dashboard';
import type { BookmarkLink } from './dashboard';
import { fmt, watchUrl } from './format';
import { copyText } from './clipboard';
import type { RowActions } from './VideoActions';
import { NoteModal } from './NoteModal';
import { VideoMenu } from './VideoMenu';
import { isTypingTarget } from './keyboard';
import { duplicatesOf, marksByVideo, removingIds } from './listMarks';
import { Header } from './Header';
import { SettingsModal } from './SettingsModal';
import { ShortcutsModal } from './ShortcutsModal';
import { ListHeader } from './ListHeader';
import { DeleteListModal, MoveListModal, NameModal, RenameListModal } from './ListModals';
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

type Confirm =
  | { kind: 'remove'; ids: string[] }
  | { kind: 'undo'; record: HistoryRecord }
  | { kind: 'remove-list'; listId: string; name: string; ids: string[] }
  | { kind: 'undo-create'; record: HistoryRecord };

export function App({ controller, transport, initialRect }: AppProps) {
  const state = useController(controller);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const entries = controller.visible();
  const view: ViewMode = state.settings.view;
  const setView = (v: ViewMode) => controller.setSettings({ view: v });
  const [panel, setPanel] = useState<'settings' | 'shortcuts' | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [selfTest, setSelfTest] = useState<SelfTestKind | null>(null);
  /** triage walks a fixed snapshot of what was on screen when it started */
  const [triage, setTriage] = useState<{ entries: Row[]; source: Source } | null>(null);
  const [dropping, setDropping] = useState(false);
  const dragDepth = useRef(0);
  const [addResult, setAddResult] = useState<{ text: string; problem: boolean } | null>(null);
  const [listDialog, setListDialog] = useState<'rename' | 'delete' | 'move' | null>(null);
  /** naming a new bookmark line (where it goes), or renaming one */
  const [nameDialog, setNameDialog] = useState<{ kind: 'add'; place: 'top' | { before: string } } | { kind: 'rename'; id: string } | null>(null);
  const [jump, setJump] = useState<{ id: string; n: number } | null>(null);
  /** the videos whose note and tags are being edited */
  const [noteFor, setNoteFor] = useState<Array<{ videoId: string; title: string }> | null>(null);
  /** the right-click menu: where, and on which videos */
  const [menuAt, setMenuAt] = useState<{ x: number; y: number; rows: Row[] } | null>(null);
  const [addMenu, setAddMenu] = useState(false);
  const closeAddResult = useCallback(() => setAddResult(null), []);

  useEffect(() => rootRef.current?.focus(), []);

  const requestRemove = (ids: string[]) => {
    if (ids.length === 0) return;
    if (ids.length === 1) controller.remove(ids);
    else setConfirm({ kind: 'remove', ids });
  };

  /** Removing from a list: more than one asks first, like Watch Later. */
  const requestRemoveFromList = (ids: string[]) => {
    const src = state.source;
    if (src.kind !== 'list' || ids.length === 0) return;
    if (ids.length === 1) controller.removeFromList(src.id, ids);
    else setConfirm({ kind: 'remove-list', listId: src.id, name: state.lists.find((l) => l.id === src.id)?.title ?? 'the list', ids });
  };

  /** Delete: from what is open (Watch Later or the list). */
  const requestRemoveSelected = (ids: string[]) => (state.source.kind === 'list' ? requestRemoveFromList(ids) : requestRemove(ids));

  /** Undoing an add removes videos again: more than one asks first, like any bulk removal. */
  const requestUndo = (opId?: string) => {
    const target = controller.undoTarget(opId);
    if (target === null) {
      controller.undo(opId);
      return;
    }
    if (target.kind === 'add' && target.items.length > 1) setConfirm({ kind: 'undo', record: target });
    // undoing a new list deletes the playlist on YouTube: always ask
    else if (target.kind === 'list-create') setConfirm({ kind: 'undo-create', record: target });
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
    requestRemove: requestRemoveSelected,
    requestUndo,
    openAddToList: state.listsEnabled ? () => setAddMenu(true) : undefined,
    openShortcuts: () => setPanel('shortcuts'),
    searchRef,
    addDivider: () => addDivider(),
    openNote: () => {
      const rows = targetRows(focusedId);
      if (rows.length > 0) setNoteFor(rows.map((r) => ({ videoId: r.videoId, title: r.title })));
    },
    openMenu: () => {
      if (focusedId === null) return;
      const el = rootRef.current?.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(focusedId)}"]`);
      const r = el?.getBoundingClientRect();
      const rows = targetRows(focusedId);
      if (rows.length > 0) setMenuAt({ x: r ? r.left + 24 : 200, y: r ? r.top + 24 : 200, rows });
    },
    markWatched: (videoIds: string[]) => controller.markWatched(videoIds),
    blocked:
      confirm !== null || activityOpen || selfTest !== null || triage !== null || listDialog !== null || addMenu || panel !== null || nameDialog !== null || noteFor !== null || menuAt !== null,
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
  const dupes = useMemo(() => duplicatesOf(state), [state.list, state.lists, state.listData, state.pendingRemoval, state.operations]); // eslint-disable-line react-hooks/exhaustive-deps
  const removing = useMemo(() => removingIds(state), [state.source, state.pendingRemoval, state.operations]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bookmark lines show in the custom order; videos and lines can be dragged when nothing is filtered
  const q = state.query;
  const srcNow = state.source;
  const showDividers = srcNow.kind !== 'draft' && q.sort === 'custom' && !q.desc;
  const order = srcNow.kind === 'wl' ? state.customOrder : srcNow.kind === 'list' ? (state.listOrders[srcNow.id] ?? []) : [];
  const orderKey = useCallback((r: Row) => (srcNow.kind === 'wl' ? r.videoId : r.entryId), [srcNow.kind]);
  const filtered = isFiltered(q);
  const items = useMemo<Array<ViewItem<Row>>>(
    () => (showDividers ? withDividers(entries, order, orderKey, state.dividers, !filtered) : entries.map((row, index) => ({ kind: 'row', row, index }))),
    [showDividers, entries, order, orderKey, state.dividers, filtered],
  );
  const bookmarks = showDividers ? items.flatMap((it) => (it.kind === 'divider' ? [{ id: it.id, name: it.name }] : [])) : undefined;
  const canReorder = !filtered && !q.desc && srcNow.kind !== 'draft' && (q.sort === 'custom' || (srcNow.kind === 'list' && q.sort === 'youtube'));

  /** Something of ours dropped in the view: before an entry, a bookmark (`div:<id>`), or at the end (null). */
  const onDropAt = (data: DataTransfer, key: string | null) => {
    const s = controller.getState().source;
    const rows = controller.visible();
    const entryOf = (k: string) => rows.find((r) => r.entryId === k);
    const place = (k: string | null): 'bottom' | { before: string } | null => {
      if (k === null) return 'bottom';
      if (k.startsWith('div:')) return { before: dividerToken(k.slice(4)) };
      const row = entryOf(k);
      return row === undefined || row.adding ? null : { before: orderKey(row) };
    };
    const dividerId = data.getData(DIVIDER_DRAG_TYPE);
    if (dividerId) {
      const to = place(key);
      if (to !== null) controller.moveDivider(dividerId, to);
      return;
    }
    let videoIds: string[] = [];
    try {
      videoIds = JSON.parse(data.getData(ROW_DRAG_TYPE)) as string[];
    } catch {
      return;
    }
    const to = place(key);
    if (to === null || s.kind === 'draft' || s.kind === 'home') return;
    if (s.kind === 'wl') {
      if (typeof to === 'object' && videoIds.includes(to.before)) return;
      controller.move(videoIds, to);
      return;
    }
    const moved = videoIds.map((v) => rows.find((x) => x.videoId === v && !x.adding)?.entryId).filter((x): x is string => x !== undefined);
    if (typeof to === 'object' && moved.includes(to.before)) return;
    if (controller.getState().query.sort === 'youtube') {
      if (typeof to === 'object' && to.before.startsWith('§')) return;
      controller.moveInList(s.id, moved, to);
    } else controller.moveInListOrder(s.id, moved, to);
  };

  /** Home's links: open a view, with a sort or filters when given (other filters off then). */
  const openFromHome = (source: Source, q?: Partial<ViewQuery>) => {
    void controller.openSource(source);
    if (q !== undefined) controller.setQuery({ ...NO_FILTERS, ...q });
  };
  const openBookmark = (b: BookmarkLink) => {
    void controller.openSource(b.source);
    controller.setQuery({ ...NO_FILTERS, sort: 'custom', desc: false });
    setJump((j) => ({ id: b.id, n: (j?.n ?? 0) + 1 }));
  };

  /** What an action on `entryId` covers: the selection when the video is in it, else the video. */
  function targetRows(entryId: string | null): Row[] {
    const rows = controller.visible().filter((r) => !r.adding);
    const sel = controller.getState().selection.ids;
    if (entryId !== null && sel.has(entryId)) return rows.filter((r) => sel.has(r.entryId));
    if (entryId === null) return sel.size > 0 ? rows.filter((r) => sel.has(r.entryId)) : [];
    return rows.filter((r) => r.entryId === entryId);
  }

  /** Moves videos to the top or bottom of the open view's order. */
  const moveRows = (rows: Row[], to: 'top' | 'bottom') => {
    const s = controller.getState().source;
    if (s.kind === 'list') {
      const ids = rows.map((r) => r.entryId);
      if (controller.getState().query.sort === 'youtube') controller.moveInList(s.id, ids, to);
      else controller.moveInListOrder(s.id, ids, to);
    } else if (s.kind === 'wl') controller.move(rows.map((r) => r.videoId), to);
  };

  /** Right-click on a video: the menu at the pointer. */
  const onContextMenu = (e: ReactMouseEvent<HTMLElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-entry-id]');
    const entryId = el?.dataset.entryId;
    if (!entryId || entryId.startsWith('adding:')) return;
    const rows = targetRows(entryId);
    if (rows.length === 0) return;
    e.preventDefault();
    setFocusedId(entryId);
    setMenuAt({ x: e.clientX, y: e.clientY, rows });
  };

  /** A new bookmark line: above the first selected video, else the focused one, else at the top. */
  function addDivider() {
    if (!showDividers) {
      setAddResult({ text: 'Bookmark lines live in Custom order — switch the sort to Custom order (ascending) first.', problem: true });
      return;
    }
    const first = entries.find((r) => state.selection.ids.has(r.entryId) && !r.adding) ?? entries.find((r) => r.entryId === focusedId && !r.adding);
    setNameDialog({ kind: 'add', place: first ? { before: orderKey(first) } : 'top' });
  }
  const openTitle = srcNow.kind === 'list' ? (state.lists.find((l) => l.id === srcNow.id)?.title ?? 'the list') : 'Watch Later';
  const actions = useMemo<RowActions | undefined>(() => {
    if (srcNow.kind === 'draft') return undefined;
    const listId = srcNow.kind === 'list' ? srcNow.id : null;
    return {
      onWatched: (videoId) => controller.markWatched([videoId]),
      onCopyLink: (videoId) => {
        void copyText(watchUrl(videoId)).then((ok) => setAddResult(ok ? { text: 'Link copied', problem: false } : { text: "Couldn't copy the link", problem: true }));
      },
      onDelete: (entryId) => {
        if (listId === null) controller.remove([entryId]);
        else controller.removeFromList(listId, [entryId]);
      },
      deleteFrom: openTitle,
      onNote: (videoId) => {
        const r = controller.visible().find((x) => x.videoId === videoId);
        setNoteFor([{ videoId, title: r?.title ?? videoId }]);
      },
    };
  }, [controller, srcNow, openTitle]);
  const renameDivider = useCallback((id: string) => setNameDialog({ kind: 'rename', id }), []);
  const deleteDivider = useCallback((id: string) => controller.deleteDivider(id), [controller]);

  const viewProps = {
    controller,
    state,
    entries,
    items,
    marks,
    removing,
    focusedId,
    onFocusRow: focusRow,
    initialRect,
    canReorder,
    onDropAt,
    onRenameDivider: renameDivider,
    onDeleteDivider: deleteDivider,
    actions,
    dupes,
    jump,
  };

  const selectedIds = [...state.selection.ids];
  const videoIdsOf = (entryIds: string[]) => {
    const byId = new Map(state.list?.entries.map((e) => [e.entryId, e.videoId]) ?? []);
    return entryIds.map((id) => byId.get(id)).filter((v): v is string => v !== undefined);
  };

  const confirmCount = confirm === null ? 0 : confirm.kind === 'undo' || confirm.kind === 'undo-create' ? confirm.record.items.length : confirm.ids.length;

  const src = state.source;
  const openList = src.kind === 'list' ? state.lists.find((l) => l.id === src.id) : undefined;
  const openDraft = src.kind === 'draft' ? state.drafts.find((d) => d.id === src.id) : undefined;
  const closeListDialog = () => {
    setListDialog(null);
    rootRef.current?.focus();
  };

  // nothing to show yet: placeholders while loading, else what to do next (nothing while it failed)
  const loading = src.kind === 'wl' ? state.list === null && state.sync.phase !== 'error' : src.kind === 'list' && state.listLoading === src.id;
  const hasData = src.kind === 'wl' ? state.list !== null : src.kind === 'draft' || src.kind === 'home' || state.listData[src.id] !== undefined;
  const emptyKind = !hasData ? null : isFiltered(state.query) ? 'no-matches' : src.kind === 'wl' ? 'watch-later' : 'list';

  // the selection as rows of what is open
  const selectedRows = entries.filter((e) => state.selection.ids.has(e.entryId));
  const selectedVideoIds = src.kind === 'wl' ? videoIdsOf(selectedIds) : selectedRows.map((r) => r.videoId);
  const selectedInWl = selectedRows.map((r) => r.wlEntryId).filter((id): id is string => id !== null);
  const selectedOutsideWl = selectedRows.filter((r) => r.wlEntryId === null && !r.adding).map((r) => r.videoId);
  const moveSelected = (to: 'top' | 'bottom') => {
    if (src.kind === 'list') {
      if (state.query.sort === 'youtube') controller.moveInList(src.id, listEntryIds, to);
      else controller.moveInListOrder(src.id, listEntryIds, to);
    } else controller.move(videoIdsOf(selectedIds), to);
  };
  const ids = new Set(state.lists.map((l) => l.id));
  const moveTargets = openList
    ? (() => {
        const inside = descendants(state.listLayout, openList.id, ids);
        return state.lists.filter((l) => l.id !== openList.id && !inside.has(l.id)).map((l) => ({ id: l.id, title: l.title }));
      })()
    : [];
  const listEntryIds = selectedRows.filter((r) => !r.adding).map((r) => r.entryId);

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
      <Header
        controller={controller}
        state={state}
        onActivity={() => setActivityOpen((o) => !o)}
        onSettings={() => setPanel('settings')}
        onShortcuts={() => setPanel('shortcuts')}
        searchRef={searchRef}
      />
      <div className={classes.body}>
        <aside className={classes.sidebar} aria-label="Sidebar">
          <Sidebar controller={controller} state={state} />
        </aside>
        <main className={classes.main} onContextMenu={onContextMenu}>
          <Banners controller={controller} state={state} />
          {src.kind === 'home' ? (
            <Dashboard controller={controller} state={state} onOpen={openFromHome} onBookmark={openBookmark} />
          ) : (
            <>
              <ListHeader
                state={state}
                controller={controller}
                onMove={() => setListDialog('move')}
                onRename={() => setListDialog('rename')}
                onDelete={() => (openDraft ? controller.deleteDraft(openDraft.id) : setListDialog('delete'))}
              />
              <Toolbar
                controller={controller}
                state={state}
                matching={entries.length}
                view={view}
                onView={setView}
                onTriage={() => setTriage({ entries: controller.visible().filter((r) => !r.adding), source: state.source })}
                bookmarks={bookmarks}
                shown={entries}
                onJump={(id) => setJump((j) => ({ id, n: (j?.n ?? 0) + 1 }))}
                onAddDivider={src.kind !== 'draft' && hasData ? addDivider : undefined}
              />
              {loading ? (
                <LoadingVideos view={view} />
              ) : entries.length > 0 ? (
                view === 'grid' ? <VideoGrid {...viewProps} /> : <VideoList {...viewProps} />
              ) : emptyKind !== null ? (
                <EmptyState
                  kind={emptyKind}
                  onClearFilters={() => controller.setQuery(NO_FILTERS)}
                />
              ) : null}
            </>
          )}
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
        mode={src.kind === 'list' ? 'list' : 'wl'}
        inWatchLater={selectedInWl.length}
        onSelectAll={() => controller.selectAllMatching()}
        onRemove={() => (src.kind === 'list' ? requestRemoveFromList(listEntryIds) : requestRemove(selectedIds))}
        onRemoveFromWatchLater={() => requestRemove(selectedInWl)}
        addableToWatchLater={selectedOutsideWl.length}
        onAddToWatchLater={() => controller.addBack(selectedOutsideWl)}
        allWatched={selectedVideoIds.length > 0 && selectedVideoIds.every((v) => state.watched.has(v))}
        onMarkWatched={() => controller.markWatched(selectedVideoIds)}
        onMoveTop={() => moveSelected('top')}
        onMoveBottom={() => moveSelected('bottom')}
        onClear={() => controller.clearSelection()}
        addToList={
          state.listsEnabled ? (
            <AddToListMenu
              controller={controller}
              state={state}
              videoIds={selectedVideoIds}
              opened={addMenu}
              onChange={(o) => {
                setAddMenu(o);
                if (!o) rootRef.current?.focus();
              }}
              canMove={src.kind === 'wl'}
              onDone={() => controller.clearSelection()}
            >
              <Button variant="subtle" color="gray" leftSection={<IconPlaylistAdd size={15} />} rightSection={<IconChevronDown size={13} />} onClick={() => setAddMenu((o) => !o)}>
                Add to list
              </Button>
            </AddToListMenu>
          ) : undefined
        }
      />
      {dropping && <DropOverlay listName={openList?.title} />}
      {triage !== null && (
        <TriageView
          controller={controller}
          state={state}
          entries={triage.entries}
          source={triage.source}
          marks={marks}
          total={triage.source.kind === 'list' ? (state.listData[triage.source.id]?.totalCount ?? triage.entries.length) : (state.list?.totalCount ?? 0)}
          onProblem={(text) => setAddResult({ text, problem: true })}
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
      <SettingsModal
        opened={panel === 'settings'}
        onClose={() => {
          setPanel(null);
          rootRef.current?.focus();
        }}
        controller={controller}
        state={state}
        onShortcuts={() => setPanel('shortcuts')}
      />
      <ShortcutsModal
        opened={panel === 'shortcuts'}
        onClose={() => {
          setPanel(null);
          rootRef.current?.focus();
        }}
        lists={state.listsEnabled}
      />
      <RenameListModal
        opened={listDialog === 'rename' && (openList !== undefined || openDraft !== undefined)}
        current={openList?.title ?? openDraft?.name ?? ''}
        onRename={(name) => (openList ? controller.renameList(openList.id, name) : openDraft ? controller.renameDraft(openDraft.id, name) : null)}
        onClose={closeListDialog}
      />
      <DeleteListModal
        opened={listDialog === 'delete' && openList !== undefined}
        name={openList?.title ?? ''}
        impact={openList ? controller.deleteImpact(openList.id) : { total: 0 }}
        onDelete={() => {
          if (openList) controller.deleteList(openList.id);
          closeListDialog();
        }}
        onClose={closeListDialog}
      />
      <NoteModal
        videos={noteFor}
        state={state}
        controller={controller}
        onClose={() => {
          setNoteFor(null);
          rootRef.current?.focus();
        }}
      />
      <VideoMenu
        at={menuAt}
        state={state}
        onClose={() => {
          setMenuAt(null);
          rootRef.current?.focus();
        }}
        onOpen={(r) => window.open(watchUrl(r.videoId), '_blank', 'noopener')}
        onCopy={(rows) => {
          void copyText(rows.map((r) => watchUrl(r.videoId)).join('\n')).then((ok) =>
            setAddResult(ok ? { text: rows.length === 1 ? 'Link copied' : `${fmt(rows.length)} links copied`, problem: false } : { text: "Couldn't copy", problem: true }),
          );
        }}
        onWatched={(rows, on) => controller.markWatched(rows.map((r) => r.videoId), on)}
        onNote={(rows) => setNoteFor(rows.map((r) => ({ videoId: r.videoId, title: r.title })))}
        onAddToList={(rows, listId, move) => {
          void controller.addToLists(rows.map((r) => r.videoId), [{ listId }], { removeFromWatchLater: move }).then((r) => {
            if ('error' in r) setAddResult({ text: r.error, problem: true });
          });
        }}
        onBookmark={showDividers ? (r) => setNameDialog({ kind: 'add', place: { before: orderKey(r) } }) : undefined}
        onMove={src.kind === 'wl' || src.kind === 'list' ? moveRows : undefined}
        onRemove={(rows) => requestRemoveSelected(rows.map((r) => r.entryId))}
        removeFrom={openTitle}
      />
      <MoveListModal
        opened={listDialog === 'move' && openList !== undefined}
        name={openList?.title ?? ''}
        targets={moveTargets}
        current={openList ? parentOf(state.listLayout, openList.id, ids) : null}
        onMove={(parent) => openList && controller.nestList(openList.id, parent)}
        onClose={closeListDialog}
      />
      <NameModal
        opened={nameDialog !== null}
        title={nameDialog?.kind === 'rename' ? 'Rename bookmark' : 'New bookmark line'}
        label="Name"
        initial={nameDialog?.kind === 'rename' ? (state.dividers[nameDialog.id] ?? '') : ''}
        saveLabel={nameDialog?.kind === 'rename' ? 'Save' : 'Add'}
        onSave={(name) => {
          if (nameDialog?.kind === 'rename') controller.renameDivider(nameDialog.id, name);
          else if (nameDialog?.kind === 'add') controller.addDivider(name, nameDialog.place);
        }}
        onClose={() => {
          setNameDialog(null);
          rootRef.current?.focus();
        }}
      />
      <ConfirmModal
        opened={confirm !== null}
        title={
          confirm?.kind === 'undo-create'
            ? `Delete “${confirm.record.list?.title ?? 'the list'}”?`
            : `Remove ${fmt(confirmCount)} videos from ${confirm?.kind === 'remove-list' ? confirm.name : 'Watch Later'}?`
        }
        body={
          confirm?.kind === 'undo-create'
            ? 'This deletes the playlist on YouTube. A backup is saved first.'
            : confirm?.kind === 'undo'
            ? `This undoes “${confirm.record.label}”. A backup of your list is saved first.`
            : confirm?.kind === 'remove-list'
              ? 'A backup of the list is saved first.'
              : 'A backup of your list is saved first.'
        }
        confirmLabel={confirm?.kind === 'undo-create' ? 'Delete list' : 'Remove'}
        onConfirm={() => {
          if (confirm?.kind === 'remove') controller.remove(confirm.ids);
          else if (confirm?.kind === 'remove-list') controller.removeFromList(confirm.listId, confirm.ids);
          else if (confirm?.kind === 'undo' || confirm?.kind === 'undo-create') controller.undo(confirm.record.opId);
          closeConfirm();
        }}
        onCancel={closeConfirm}
      />
    </div>
  );
}
