import { useSyncExternalStore } from 'react';
import type { HubClient, HubState } from './hubClient';

export function useHub(client: HubClient): HubState {
  return useSyncExternalStore(client.subscribe, client.get);
}
