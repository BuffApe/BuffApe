// Types for vite.js. The plugin's hooks are Vite's; a Vite config takes it as a plugin.
export const SERVICE_WORKER: '/firebase-messaging-sw.js';
export const MANIFEST: '/manifest.webmanifest';

/**
 * Serves BuffCore's files at the console's root, in development and in the build: Firebase's
 * service worker for pages on this device, and a web app manifest for the home screen.
 */
export function adminConsole(options: { name: string }): { name: string };
