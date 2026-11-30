import { adminConsole } from '@buffcore/admin-shell/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * The playground admin console. `ape dev` gives it its port (from `APE_ADMIN_URL`, 4301 here).
 * A busy port is an error because the API checks the configured port.
 */
export default defineConfig({
  // BuffCore's service worker for pages on this device, and the home screen's manifest.
  plugins: [react(), adminConsole({ name: 'Playground admin' })],
  server: { strictPort: true },
});
