/// <reference lib="dom" />
// The browser the snapshot drives: Playwright's own headless Chromium through playwright-core.
// Never the installed Chrome or Edge: each run there started a fresh profile, and on Windows a
// fresh profile's sign-in check counted as failed logons and locked the person's account out.

import { createRequire } from 'node:module';
import {
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  chromium,
  type Page,
  type Request,
} from 'playwright-core';
import { accessDenied } from './access-denied.ts';
import type { Size } from './checks.ts';
import { collectLoadedGarbage } from './loaded-garbage.ts';
import type { MediaState } from './media-ready.ts';
import { waitForScene } from './scene-ready.ts';
import { SnapshotAccessRefused } from './snapshot-refused.ts';

export { animationsDone, sceneFrames, waitForScene } from './scene-ready.ts';

/**
 * The one command that installs the browser, anywhere (a product has no playwright-core of its
 * own): the version this CLI runs, since each version drives its own Chromium build.
 */
export const INSTALL_BROWSER = `pnpm dlx playwright-core@${
  (createRequire(import.meta.url)('playwright-core/package.json') as { version: string }).version
} install chromium-headless-shell`;

/** Launch Playwright's headless Chromium (its `chromium-headless-shell`), without a window. */
export async function launchBrowser(): Promise<Browser> {
  try {
    // The snapshot only opens this computer's dev server: a machine-wide proxy must not mediate
    // localhost (a proxy that refuses loopback makes every module fetch fail with 502).
    return await chromium.launch({ headless: true, timeout: 30_000, args: ['--no-proxy-server'] });
  } catch (error) {
    if (accessDenied(error)) throw new SnapshotAccessRefused('prototype.browserAccess');
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `ape prototype snapshot uses Playwright's Chromium, which isn't installed here. Install it once with \`${INSTALL_BROWSER}\` and run it again.\n  ${message.split('\n')[0]}`,
    );
  }
}

/** A run shares one browser; simultaneous retries replace a disconnected browser only once. */
export function browserSession() {
  let current = launchBrowser();
  return {
    async get() {
      const pending = current;
      const browser = await pending;
      if (browser.isConnected()) return browser;
      if (current === pending) current = launchBrowser();
      return current;
    },
    async relaunch() {
      await (await current).close();
      current = launchBrowser();
    },
    async close() {
      const browser = await current.catch(() => undefined);
      await browser?.close();
    },
  };
}

/** Only failures while creating or loading a page qualify for a scene retry. */
export class PageLoadError extends Error {}

const REFUSED = 'net::ERR_CONNECTION_REFUSED';
export class ConnectionRefused extends PageLoadError {
  readonly url: string;

  constructor(url: string) {
    super(REFUSED);
    this.url = url;
  }
}

/** Playwright's words for a page, context or browser that went away (a crash, a reload). */
const GONE = [
  'Target page, context or browser has been closed',
  'Target crashed',
  'Page crashed',
  'Execution context was destroyed',
  'Browser has been closed',
];

/** Whether a check failed because its page went away under it: a load failure, retried. */
export const pageGone = (error: unknown): boolean =>
  error instanceof Error && GONE.some((words) => error.message.includes(words));

/**
 * How a scene page is opened: at a frame's size, one CSS pixel per screenshot pixel. Times show
 * in UTC, so the same scene looks the same whoever takes the snapshot, wherever they are. Motion
 * is reduced, as for a person who asks for it: things don't travel into place.
 */
export function pageOptions(frame: Size): BrowserContextOptions {
  return { viewport: frame, deviceScaleFactor: 1, timezoneId: 'UTC', reducedMotion: 'reduce' };
}

/** A page for one scene, opened as `pageOptions` says. */
export async function openPage(browser: Browser, frame: Size, timeout = 120_000): Promise<Page> {
  let context: BrowserContext | undefined;
  try {
    context = await browser.newContext(pageOptions(frame));
    // tsx names functions with `__name`; functions sent to the page need it there too.
    await context.addInitScript({ content: 'globalThis.__name = (fn) => fn;' });
    const page = await context.newPage();
    page.setDefaultTimeout(timeout);
    return page;
  } catch (error) {
    await context?.close().catch(() => {});
    throw new PageLoadError(String(error), { cause: error });
  }
}

/** A script or module of the page failed to load: a busy dev server dropping a request. */
class ModuleLost extends Error {}

/**
 * Open the page (or load it again) and wait until it has drawn. A page whose script or module
 * fails to load never draws, so that ends the wait at once, not at the timeout.
 */
async function show(
  page: Page,
  url: string,
  locale: string,
  again: boolean,
  mediaWait?: number,
  onMedia?: (media: MediaState) => void,
): Promise<boolean> {
  let lose = (_: Error) => {};
  const lost = new Promise<never>((_, reject) => {
    lose = reject;
  });
  const watch = (request: Request) => {
    const errorText = request.failure()?.errorText;
    if (errorText === REFUSED) {
      lose(new ConnectionRefused(request.url()));
      return;
    }
    // A request cut off by a navigation (ERR_ABORTED) is not a lost module.
    if (request.resourceType() === 'script' && errorText !== 'net::ERR_ABORTED')
      lose(new ModuleLost(`${request.url()}: ${errorText}`));
  };
  let over = false;
  const live = () => !over;
  page.on('requestfailed', watch);
  const drawing = (async () => {
    try {
      await collectLoadedGarbage(page);
      await (again ? page.reload({ waitUntil: 'load' }) : page.goto(url, { waitUntil: 'load' }));
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.startsWith(`page.${again ? 'reload' : 'goto'}: ${REFUSED}`)
      )
        throw new ConnectionRefused(url);
      throw error;
    }
    return waitForScene(page, locale, {
      live,
      onMedia,
      ...(mediaWait === undefined ? {} : { mediaWait }),
    });
  })();
  // Whichever loses the race must not end the run as an unhandled rejection.
  drawing.catch(() => {});
  lost.catch(() => {});
  try {
    return await Promise.race([drawing, lost]);
  } finally {
    over = true;
    page.off('requestfailed', watch);
  }
}

/**
 * Show a scene page and wait until it has drawn. A scene that frames a scene page (a console
 * scene with the app's `/_scene` inside, e.g. a `DeviceFrame`) waits for that page too. A page
 * whose module fails to load (a busy dev server drops requests under load) is loaded again once.
 * True when a font or picture was still loading after `mediaWait` (`MEDIA_WAIT` unset).
 */
export async function openScene(
  page: Page,
  url: string,
  locale: string,
  mediaWait?: number,
  onMedia?: (media: MediaState) => void,
): Promise<boolean> {
  try {
    try {
      return await show(page, url, locale, false, mediaWait, onMedia);
    } catch (error) {
      if (!(error instanceof ModuleLost)) throw error;
      return await show(page, url, locale, true, mediaWait, onMedia);
    }
  } catch (error) {
    // A bad iframe address is the scene's own mistake, not a load to try again.
    if (error instanceof TypeError || error instanceof ConnectionRefused) throw error;
    throw new PageLoadError(String(error), { cause: error });
  }
}
