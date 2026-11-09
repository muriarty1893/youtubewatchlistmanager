import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import type { Controller } from '../app/controller';
import type { Transport } from '../youtube/transport';
import { App } from './App';
import { cssVariablesResolver, theme } from './theme';

export interface ManagerRootProps {
  controller: Controller;
  transport?: Transport | undefined;
  /** 'test' turns off Mantine transitions and portals */
  env?: 'default' | 'test';
  initialRect?: { width: number; height: number } | undefined;
}

export function ManagerRoot({ controller, transport, env = 'default', initialRect }: ManagerRootProps) {
  return (
    <MantineProvider theme={theme} cssVariablesResolver={cssVariablesResolver} forceColorScheme="dark" env={env}>
      <Notifications position="bottom-right" />
      <App controller={controller} transport={transport} initialRect={initialRect} />
    </MantineProvider>
  );
}

/** Shown instead of the app when it can't reach YouTube's page. */
export function BootError({ message }: { message: string }) {
  return (
    <MantineProvider theme={theme} cssVariablesResolver={cssVariablesResolver} forceColorScheme="dark">
      <div style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', background: 'var(--wlm-bg)', padding: 24 }}>
        <div role="alert" style={{ maxWidth: 480, color: 'var(--wlm-text)', fontSize: 15 }}>
          {message}
        </div>
      </div>
    </MantineProvider>
  );
}
