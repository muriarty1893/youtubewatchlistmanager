import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AppState, Controller } from '../app/controller';

export function useController(c: Controller): AppState {
  return useSyncExternalStore(c.subscribe, c.getState);
}

/** Current time, refreshed every `everyMs` (for "synced N min ago"). */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
