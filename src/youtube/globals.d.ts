export {};

declare global {
  /** when the extension was built (absent in tests and previews) */
  const __WLM_BUILD__: string | undefined;
  /** the version, as in package.json and the manifest (absent in tests and previews) */
  const __WLM_VERSION__: string | undefined;
  /** the git commit it was built from (absent in tests and previews) */
  const __WLM_COMMIT__: string | undefined;
  interface Window {
    ytcfg?: { get(key: string): unknown };
    __wlmConnector?: boolean;
    __wlmManager?: boolean;
  }
}
