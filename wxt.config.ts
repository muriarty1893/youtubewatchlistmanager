import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'wxt';

/** The version (package.json, also the manifest's) and the commit it was built from ("+changes": not committed yet). */
const VERSION = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
function commit(): string {
  try {
    const hash = execSync('git rev-parse --short HEAD').toString().trim();
    const dirty = execSync('git status --porcelain').toString().trim() !== '';
    return dirty ? `${hash}+changes` : hash;
  } catch {
    return 'unknown';
  }
}

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // when this build was made, shown in Settings (to tell machines' builds apart)
  vite: () => ({
    define: {
      __WLM_BUILD__: JSON.stringify(new Date().toISOString()),
      __WLM_VERSION__: JSON.stringify(VERSION),
      __WLM_COMMIT__: JSON.stringify(commit()),
    },
  }),
  manifest: {
    name: 'Watch Later Manager',
    // A fixed extension ID on every computer, so Chrome sync shares one storage between them
    // (an unpacked extension's ID otherwise depends on the folder it was loaded from).
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAolVJ/4TqEgg3k2ps0uMIAbD6PBteS9T/c945TxYDHp92ruuRl6U//6DfUIbwrSA6LGJIJIWOwoESChBQGbHyZ93ku0LkpRAp1PYnri32tsjOTpaUNXamsBw3ZJAm/AgsbJrxq0h8VYaWjU9cvvXwDnCQJjy98EKpiQy43daVoPhGMAvgDGbw4PTTWtjRHL67V2aODsFqA0o/7l+AsCb1ZYgREPOHbZpcjKoMAXohyQn3K4j0O9JkUb1kJDNl8rIaFlhjr6f4vPM0B5zqYPcwtyMHSjbQ5CraTuq/8rh5DH9Sdu10d/MRpoXIBqhmYeGUYK3+2NGCRTVYnbJDqu+iwwIDAQAB',
    description: 'A better interface for your YouTube Watch Later list.',
    permissions: ['scripting', 'storage', 'unlimitedStorage', 'clipboardWrite'],
    host_permissions: ['https://www.youtube.com/*', 'http://127.0.0.1:8792/*'],
    action: { default_title: 'Open Watch Later Manager' },
    // The app runs as an extension page framed over the manager tab (see src/host/startHost.ts).
    web_accessible_resources: [{ resources: ['app.html', 'chunks/*', 'assets/*'], matches: ['https://www.youtube.com/*'] }],
  },
});
