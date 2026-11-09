import { useCallback, useRef, useState } from 'react';
import type { Controller } from '../app/controller';
import { useController } from './useController';
import type { Transport } from '../youtube/transport';
import classes from './App.module.css';
import { Header } from './Header';
import { Sidebar } from './Sidebar';
import { Toolbar, type ViewMode } from './Toolbar';
import { VideoGrid } from './VideoGrid';
import { VideoList } from './VideoList';

export interface AppProps {
  controller: Controller;
  /** the live connection, for the connection test (absent in previews) */
  transport?: Transport | undefined;
  /** fixed viewport for tests (no layout in happy-dom) */
  initialRect?: { width: number; height: number } | undefined;
}

export function App({ controller, initialRect }: AppProps) {
  const state = useController(controller);
  const searchRef = useRef<HTMLInputElement>(null);
  const entries = controller.visible();
  const [view, setView] = useState<ViewMode>('grid');
  const [focusedId, setFocusedId] = useState<string | null>(null);
  /** a click moves the keyboard focus to that card or row */
  const focusRow = useCallback((entryId: string) => setFocusedId(entryId), []);
  return (
    <div className={classes.app}>
      <Header controller={controller} state={state} onActivity={() => {}} searchRef={searchRef} />
      <div className={classes.body}>
        <aside className={classes.sidebar} aria-label="Sidebar">
          <Sidebar controller={controller} state={state} />
        </aside>
        <main className={classes.main}>
          <Toolbar controller={controller} state={state} matching={entries.length} view={view} onView={setView} onTriage={() => {}} />
          {view === 'grid' ? (
            <VideoGrid controller={controller} state={state} entries={entries} focusedId={focusedId} onFocusRow={focusRow} initialRect={initialRect} />
          ) : (
            <VideoList controller={controller} state={state} entries={entries} focusedId={focusedId} onFocusRow={focusRow} initialRect={initialRect} />
          )}
        </main>
      </div>
    </div>
  );
}
