// Types for vite.js. The plugin's hooks are Vite's; a Vite config takes it as a plugin.
export const SERVICE_WORKER: '/firebase-messaging-sw.js';
export const MANIFEST: '/manifest.webmanifest';
export const FONT_LIST: 'buffcore-fonts';

/** The design system's font files (`design/fonts/` beside the product's `buffcore.config.ts`). */
export function designFontFiles(from: string): string[];

/** The product's `root` setting, read from the text of its `buffcore.config.ts`. */
export function productRoot(text: string): string | undefined;

/** Where the console opens: `/app` when a package answers the product's root, `/` otherwise. */
export function consoleStart(from: string): '/' | '/app';

/**
 * Serves BuffCore's files at the console's root, in development and in the build: Firebase's
 * service worker for pages on this device, a web app manifest for the home screen, and the design
 * system's font files (`/_fonts/`), listed in the page for the console to load.
 */
export function adminConsole(options: { name: string }): { name: string };

/** The development server's own first parts, never sent to the API. */
export const DEV_SERVER_PARTS: readonly string[];

/**
 * The page door in development: each declared page path (`APE_PAGE_PATHS`) proxied to the API;
 * when a package answers the root, every path but the console's first parts (`APE_CONSOLE_PATHS`,
 * whatever their case) and the development server's own.
 */
export function pageProxy(
  paths: string | undefined,
  api: string | undefined,
  consolePaths?: string | undefined,
): Record<string, { target: string }> | undefined;
