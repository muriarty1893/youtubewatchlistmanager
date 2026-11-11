export {};

declare global {
  /** when the extension was built (absent in tests and previews) */
  const __WLM_BUILD__: string | undefined;
  interface Window {
    ytcfg?: { get(key: string): unknown };
    __wlmConnector?: boolean;
    __wlmManager?: boolean;
  }
}
