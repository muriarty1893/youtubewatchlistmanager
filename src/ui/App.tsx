import type { Controller } from '../app/controller';
import { CSS } from './styles';
import { TopBar } from './TopBar';
import { useController } from './useController';
import { VideoList } from './VideoList';

export interface AppProps {
  controller: Controller;
  /** fixed viewport for tests (no layout in happy-dom) */
  initialRect?: { width: number; height: number };
}

export function App({ controller, initialRect }: AppProps) {
  const state = useController(controller);
  const entries = controller.visible();
  return (
    <div className="wlm-app">
      <style>{CSS}</style>
      <TopBar controller={controller} state={state} />
      <VideoList controller={controller} state={state} entries={entries} initialRect={initialRect} />
    </div>
  );
}
