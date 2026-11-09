import { Text } from '@mantine/core';
import { useRef } from 'react';
import type { Controller } from '../app/controller';
import { fmt } from '../ui/format';
import { useController } from '../ui/useController';
import type { Transport } from '../youtube/transport';
import classes from './App.module.css';
import { Header } from './Header';

export interface AppProps {
  controller: Controller;
  /** the live connection, for the connection test (absent in previews) */
  transport?: Transport | undefined;
  /** fixed viewport for tests (no layout in happy-dom) */
  initialRect?: { width: number; height: number } | undefined;
}

export function App({ controller }: AppProps) {
  const state = useController(controller);
  const searchRef = useRef<HTMLInputElement>(null);
  const entries = controller.visible();
  return (
    <div className={classes.app}>
      <Header controller={controller} state={state} onActivity={() => {}} searchRef={searchRef} />
      <div className={classes.body}>
        <aside className={classes.sidebar} aria-label="Sidebar" />
        <main className={classes.main}>
          <Text p="lg" c="dimmed">
            {`${fmt(entries.length)} videos`}
          </Text>
        </main>
      </div>
    </div>
  );
}
