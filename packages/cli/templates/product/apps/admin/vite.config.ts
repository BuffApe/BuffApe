import { adminConsole } from '@buffcore/admin-shell/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * {{name}}'s admin console. `ape dev` gives it its port (from `APE_ADMIN_URL` in `.env`,
 * {{block}}01 to start). A busy port is an error, never another port: the API allows only that origin.
 */
export default defineConfig({
  // BuffCore's service worker for pages on this device, and the home screen's manifest.
  plugins: [react(), adminConsole({ name: '{{name}} admin' })],
  // One copy of React and the query cache, also when BuffCore's packages are linked (`ape link`).
  resolve: { dedupe: ['react', 'react-dom', '@tanstack/react-query'] },
  server: { strictPort: true },
});
