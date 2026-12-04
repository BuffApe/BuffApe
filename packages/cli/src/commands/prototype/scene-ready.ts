/// <reference lib="dom" />
import type { Frame, Page } from 'playwright-core';
import { MEDIA_WAIT, type MediaState, mediaReady } from './media-ready.ts';

/**
 * Runs inside the page (Playwright sends its source): paints two frames, then resolves when the
 * animations have finished, so a sheet fading in is not caught half way, or after `timeout` ms.
 * An animation that never ends (a spinner) is not waited for. Chromium paints no frame in a framed
 * page from another origin while it is off screen, so the wait for a paint ends after a second.
 */
export async function animationsDone(timeout: number): Promise<void> {
  const frames = () =>
    new Promise((done) => {
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, 1_000);
    });
  const end = performance.now() + timeout;
  await frames();
  while (performance.now() < end) {
    const running = document
      .getAnimations()
      .filter(
        (a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity,
      );
    if (running.length === 0) return;
    const wait = Math.max(end - performance.now(), 0);
    await Promise.race([
      Promise.allSettled(running.map((a) => a.finished)),
      new Promise((done) => setTimeout(done, wait)),
    ]);
    await frames();
  }
}

/** Set on `<html>` when the view took the focus back on purpose (`unfocused`). */
export const SCENE_FOCUS_KEPT = 'data-scene-focus-kept';

/**
 * Runs inside the page, after `animationsDone` has painted two frames (so the view's mount effects
 * and autofocus have had their chance): blur whatever has focus, and again after each frame until
 * nothing does, for up to `timeout` ms. A field that autofocuses late (Expo's router can commit the
 * root before the view) then shows no focus ring on any path. An element that takes the focus back
 * after its blur does so on purpose (a sheet that focuses its field): it keeps the focus, as a plain
 * load shows it, and `<html>` is marked with `data-scene-focus-kept`. True when nothing has focus.
 */
export async function unfocused(timeout: number): Promise<boolean> {
  const frames = () =>
    new Promise((done) => {
      requestAnimationFrame(() => requestAnimationFrame(done));
      setTimeout(done, 1_000);
    });
  const end = performance.now() + timeout;
  const focused = () => {
    const active = document.activeElement;
    return active && active !== document.body && active !== document.documentElement
      ? (active as HTMLElement)
      : undefined;
  };
  // The same name as SCENE_FOCUS_KEPT: Playwright sends this function as text.
  document.documentElement.removeAttribute('data-scene-focus-kept');
  let blurred: HTMLElement | undefined;
  for (let active = focused(); active; active = focused()) {
    if (active === blurred) {
      document.documentElement.setAttribute('data-scene-focus-kept', '');
      return false;
    }
    if (performance.now() > end) return false;
    active.blur();
    blurred = active;
    await frames();
  }
  return true;
}

/** How long `unfocused` keeps blurring a field that takes the focus back. */
const FOCUS_WAIT = 1_000;

/** The longest `openScene` waits for animations to finish. */
const ANIMATION_WAIT = 2_000;

/** How long a scene page waits: for its animations, and for its fonts and pictures. */
type Waits = {
  animationWait: number;
  mediaWait: number;
  readyWait?: number | undefined;
  onMedia?: ((media: MediaState) => void) | undefined;
};

/**
 * Wait until a scene page in this frame has drawn: the view rendered in the asked language, the
 * fonts and pictures loaded (`mediaReady`), two frames painted, and animations finished within
 * their allowance, and then nothing focused (`unfocused`), so a field that autofocuses shows no
 * focus ring. True when fonts or pictures were still loading as their allowance ran out.
 */
async function drawn(
  frame: Frame,
  locale: string,
  live: () => boolean,
  { animationWait, mediaWait, readyWait, onMedia }: Waits,
): Promise<boolean> {
  // A lazy view still loading (`data-prototype-pending`) has not drawn yet.
  await frame.waitForFunction(
    (lang) => {
      const root = document.getElementById('root');
      return (
        document.documentElement.lang === lang &&
        !!root &&
        root.childElementCount > 0 &&
        !root.querySelector('[data-prototype-pending]')
      );
    },
    locale,
    readyWait === undefined ? undefined : { timeout: readyWait },
  );
  // An attempt that lost its page (a module failed, the page loaded again) does nothing more.
  if (!live()) return false;
  await frame.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const media = await frame.evaluate(mediaReady, mediaWait);
  onMedia?.(media);
  await frame.evaluate(animationsDone, animationWait);
  await frame.evaluate(unfocused, FOCUS_WAIT);
  return !media.ready;
}

/** The console can show an app scene in an iframe of its own. */
export async function sceneFrames(page: Page, locale: string) {
  const frames = await Promise.all(
    (await page.$$('iframe')).map(async (iframe, index) => {
      const src = new URL((await iframe.getAttribute('src')) ?? '', page.url());
      if (src.pathname !== '/_scene') return;
      const frame = await iframe.contentFrame();
      if (frame) return { frame, index, locale: src.searchParams.get('locale') ?? locale };
    }),
  );
  return frames.filter((entry) => entry !== undefined);
}

/**
 * Wait for the current scene and its framed scenes to finish drawing. True when a font or picture
 * was still loading as its allowance ran out: the page is shot as it is.
 */
export async function waitForScene(
  page: Page,
  locale: string,
  {
    live = () => true,
    animationWait = ANIMATION_WAIT,
    mediaWait = MEDIA_WAIT,
    readyWait,
    unframed = false,
    onMedia,
  }: {
    live?: () => boolean;
    animationWait?: number;
    mediaWait?: number;
    readyWait?: number;
    unframed?: boolean;
    onMedia?: Waits['onMedia'];
  } = {},
): Promise<boolean> {
  const waits = { animationWait, mediaWait, readyWait, onMedia };
  let late = await drawn(page.mainFrame(), locale, live, waits);
  const children = await sceneFrames(page, locale);
  if (unframed && children.length) throw new Error('Framed scene appeared while settling a look');
  for (const entry of children)
    if (await drawn(entry.frame, entry.locale, live, waits)) late = true;
  return late;
}
