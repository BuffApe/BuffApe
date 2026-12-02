// Types for vite.js. The plugin's hooks are Vite's; a Vite config takes it as a plugin.
export const SERVICE_WORKER: '/firebase-messaging-sw.js';
export const MANIFEST: '/manifest.webmanifest';
export const FONT_LIST: 'buffcore-fonts';

/** The design system's font files (`design/fonts/` beside the product's `buffcore.config.ts`). */
export function designFontFiles(from: string): string[];

/**
 * Serves BuffCore's files at the console's root, in development and in the build: Firebase's
 * service worker for pages on this device, a web app manifest for the home screen, and the design
 * system's font files (`/_fonts/`), listed in the page for the console to load.
 */
export function adminConsole(options: { name: string }): { name: string };
