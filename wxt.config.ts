import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Watch Later Manager',
    description: 'A better interface for your YouTube Watch Later list.',
    permissions: ['scripting', 'storage', 'unlimitedStorage'],
    host_permissions: ['https://www.youtube.com/*'],
    action: { default_title: 'Open Watch Later Manager' },
  },
});
