import type { Browser, Page } from 'playwright-core';
import { openPage } from './browser.ts';
import type { Size } from './checks.ts';
import type { LoadContext } from './load-location.ts';
import { number, t } from './messages.ts';
import {
  SceneLoadError,
  SceneRenderError,
  SceneScriptError,
  SceneTimeoutError,
} from './scene-errors.ts';
import { watchSceneLoad } from './scene-load.ts';

export { SceneRenderError, SceneTimeoutError };

/** One scene's rendering (including warm-up) must finish within this limit. */
export const SCENE_TIMEOUT_MS = 30_000;
const MAX_TIMER_MS = 2_147_483_647;

const ADVICE_TIMEOUT_MS = 850;
type ReadAdvice = (timeLeft: () => number) => Promise<string[]>;
export type Advise = (read: ReadAdvice) => Promise<string[] | undefined>;

/** All looks and frames of a scene share this budget. Undefined discards partial advice. */
export function adviceBudget(): Advise {
  let remaining = ADVICE_TIMEOUT_MS;
  return async (read) => {
    if (remaining <= 0) return;
    const end = performance.now() + remaining;
    let expired = false;
    const timeLeft = () => (expired ? 0 : end - performance.now());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<undefined>((done) => {
      timer = setTimeout(() => {
        expired = true;
        done(undefined);
      }, remaining);
    });
    try {
      const hints = await Promise.race([read(timeLeft), timeout]);
      return timeLeft() > 0 ? hints : undefined;
    } catch {
      return timeLeft() > 0 ? [] : undefined;
    } finally {
      remaining = timeLeft();
      clearTimeout(timer);
    }
  };
}

export function sceneTimeoutSeconds(value: string): number {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds * 1000 > MAX_TIMER_MS)
    throw new Error(t('prototype.invalidSceneTimeout'));
  return seconds;
}

function renderDeadline(scene: string, timeout: number, signal?: AbortSignal) {
  let fail = (_error: unknown) => {};
  const failed = new Promise<never>((_, reject) => {
    fail = reject;
  });
  const message = (detail: string) => t('prototype.sceneFailed', { scene, detail, retry: '' });
  const timedOut = () => {
    const detail = t('prototype.sceneTimeout', { seconds: number(timeout / 1000) });
    fail(new SceneTimeoutError(message(detail)));
  };
  const abort = () => fail(signal?.reason);
  signal?.addEventListener('abort', abort, { once: true });
  let remaining = timeout;
  let started = performance.now();
  const startTimer = (): ReturnType<typeof setTimeout> =>
    remaining <= MAX_TIMER_MS
      ? setTimeout(timedOut, remaining)
      : setTimeout(() => {
          const now = performance.now();
          remaining -= now - started;
          started = now;
          timer = startTimer();
        }, MAX_TIMER_MS);
  let timer = startTimer();
  let closed = false;
  const readAdvice = adviceBudget();
  const advise: Advise = async (read) => {
    // Optional browser work has its own allowance and cannot spend the render budget.
    clearTimeout(timer);
    remaining -= performance.now() - started;
    if (remaining <= 0) {
      timedOut();
      return [];
    }
    try {
      return await readAdvice(read);
    } finally {
      started = performance.now();
      if (!closed) timer = startTimer();
    }
  };
  const onError = (error: Error) => {
    fail(
      error instanceof SceneLoadError
        ? error
        : error instanceof SceneScriptError
          ? new SceneScriptError(error.failure.file, error.failure.error, message(error.message))
          : new SceneRenderError(message(error.message)),
    );
  };
  const clear = () => {
    closed = true;
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  };
  return { failed, onError, advise, clear };
}

/** Snapshot pages only, including their app frames and every later navigation. */
async function withoutDevOverlays(page: Page) {
  await page.addInitScript(() => {
    if (window !== window.top && location.pathname !== '/_scene') return;
    // CSSOM sheets work with style-src 'self'; no inline-style refusal becomes a console error.
    const style = new CSSStyleSheet();
    style.replaceSync(
      'body > div#error-toast:empty, .__expo_fast_refresh:has(> svg) { display: none !important }',
    );
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, style];
  });
}

/** Bundlers can draw an error inspector without emitting a browser exception or console error. */
export async function requireNoErrorOverlay(page: Page) {
  await Promise.all(
    page.frames().map(async (frame) => {
      const main = frame === page.mainFrame();
      // Uncommitted, lazy and unrelated embeds have no scene inspector to read.
      if (frame.isDetached() || (!main && !/^https?:\/\/[^/]+\/_scene(?:[?#]|$)/.test(frame.url())))
        return;
      const inspect = async () => {
        try {
          const failed = await frame.evaluate(
            () =>
              Boolean(
                document.querySelector('script#_expo-static-error[type="application/json"]'),
              ) ||
              [
                ...document.querySelectorAll('body > div#error-overlay:empty, vite-error-overlay'),
              ].some((host) => host.shadowRoot !== null),
          );
          if (failed) throw new SceneRenderError(t('prototype.devOverlay'));
        } catch (error) {
          if (
            frame.isDetached() ||
            (error instanceof Error &&
              /Execution context was destroyed|Frame was detached/.test(error.message))
          )
            return;
          throw error instanceof SceneRenderError
            ? error
            : new SceneRenderError(t('prototype.renderFailed'));
        }
      };
      if (main) return inspect();
      // A committed frame can start navigating while we read it. Do not wait for its next document.
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          inspect(),
          new Promise<void>((done) => {
            timer = setTimeout(done, 250);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    }),
  );
}

/** Own the deadline and page so stalled browser work cannot outlive its scene. */
export async function renderScene<T>(
  browser: Browser,
  frame: Size,
  scene: string,
  timeout: number = SCENE_TIMEOUT_MS,
  work: (page: Page, advise: Advise) => Promise<T>,
  signal?: AbortSignal,
  context?: LoadContext,
): Promise<T> {
  signal?.throwIfAborted();
  const deadline = renderDeadline(scene, timeout, signal);
  let page: Page | undefined;
  let loading: ReturnType<typeof watchSceneLoad> | undefined;
  let over = false;
  const drawing = (async () => {
    page = await openPage(browser, frame);
    if (over) {
      await page.context().close();
      return undefined as T;
    }
    loading = watchSceneLoad(page, deadline.onError, context);
    try {
      await withoutDevOverlays(page);
      const result = await work(page, deadline.advise);
      await loading.settle();
      await requireNoErrorOverlay(page);
      return result;
    } catch (error) {
      await loading.settle();
      throw error;
    }
  })();
  try {
    return await Promise.race([drawing, deadline.failed]);
  } finally {
    over = true;
    deadline.clear();
    loading?.close();
    await page
      ?.context()
      .close()
      .catch(() => {});
  }
}
