export {};

declare global {
  interface Window {
    ytcfg?: { get(key: string): unknown };
    __wlmConnector?: boolean;
    __wlmManager?: boolean;
  }
}
