/// <reference lib="dom" />
import {
  SCENE_LOOK_ATTR,
  SCENE_LOOK_CHANGE,
  SCENE_LOOK_REUSABLE,
} from '@buffcore/contracts/prototype';
import type { Page } from 'playwright-core';
import { openScene, sceneFrames, waitForScene } from './browser.ts';
import { MEDIA_WAIT, type MediaState } from './media-ready.ts';
import { SCENE_FOCUS_KEPT } from './scene-ready.ts';

const LOOK_WAIT = 5_000;

/** Counts a look drawn by a full load instead of in place, or a scene drawn again fresh. */
export type FallbackCounter = (kind: 'look' | 'scene') => void;

/** The attempt may have had side effects. Discard its context before replaying the scene. */
export class LookMoveFailed extends Error {}

/**
 * The head's stylesheets, by element: one added or removed by a look would stay on the kept page.
 * A sheet's text may change, since a styling library (Unistyles) rewrites its one sheet for the
 * look on screen; the proof's equal pictures cover that.
 */
function headStyles() {
  return [...document.head.querySelectorAll('style, link[rel="stylesheet"]')]
    .map((node) => (node.cloneNode(false) as Element).outerHTML)
    .join('\n');
}

/** False means the current document was left untouched. */
async function moveLook(
  page: Page,
  url: string,
  locale: string,
  mediaWait?: number,
  onMove?: () => void,
) {
  try {
    if ((await sceneFrames(page, locale)).length) return false;
    const eligible = await page.evaluate(
      ({ url, attr, reusable, kept }) => {
        const html = document.documentElement;
        const current = new URL(location.href);
        const next = new URL(url);
        return (
          current.origin === next.origin &&
          current.pathname === next.pathname &&
          current.searchParams.get('key') === next.searchParams.get('key') &&
          html.getAttribute(attr) === location.search &&
          html.hasAttribute(reusable) &&
          (document.activeElement === document.body ||
            document.activeElement === html ||
            html.hasAttribute(kept))
        );
      },
      { url, attr: SCENE_LOOK_ATTR, reusable: SCENE_LOOK_REUSABLE, kept: SCENE_FOCUS_KEPT },
    );
    if (!eligible) return false;
    const styles = await page.evaluate(headStyles);
    onMove?.();
    await page.evaluate(
      ({ url, event, attr }) => {
        document.documentElement.removeAttribute(attr);
        history.replaceState(history.state, '', url);
        window.dispatchEvent(new Event(event));
      },
      { url, event: SCENE_LOOK_CHANGE, attr: SCENE_LOOK_ATTR },
    );
    await page.waitForFunction(
      ({ attr, search }) =>
        location.search === search && document.documentElement.getAttribute(attr) === search,
      { attr: SCENE_LOOK_ATTR, search: new URL(url).search },
      { timeout: LOOK_WAIT },
    );
    const late = await waitForScene(page, locale, {
      unframed: true,
      readyWait: LOOK_WAIT,
      ...(mediaWait === undefined ? {} : { mediaWait }),
    });
    if (late) throw new LookMoveFailed('Media was late after the move');
    if (styles !== (await page.evaluate(headStyles)))
      throw new LookMoveFailed('The move added or removed a stylesheet');
    return true;
  } catch (cause) {
    throw new LookMoveFailed(undefined, { cause });
  }
}

/**
 * A fresh navigation starts the scene; its later looks move in place. A picture is shot only once
 * `mediaReady` says all is ready, so warm media draws the same picture; only a media finding could
 * differ. So a later look loads fresh when the first look got one (late or failed), or when its
 * wait used more than half the later look's allowance (a cold load near the limit). A cold load
 * well within the allowance means a warm one is too, so the findings are equal.
 */
export function sceneLookLoader(
  page: Page,
  onFallback?: FallbackCounter,
  inPlace = true,
  onMove?: () => void,
) {
  let opened = false;
  let found = false;
  let elapsed = 0;
  const observe = (media: MediaState) => {
    found ||= !media.ready || media.failed;
    elapsed = Math.max(elapsed, media.elapsed);
  };
  return async (url: string, locale: string, mediaWait?: number) => {
    if (opened) {
      const warmSafe = !found && elapsed <= (mediaWait ?? MEDIA_WAIT) / 2;
      if (inPlace && warmSafe && (await moveLook(page, url, locale, mediaWait, onMove)))
        return false;
      onFallback?.('look');
    }
    const late = await openScene(page, url, locale, mediaWait, inPlace ? observe : undefined);
    opened = true;
    return late;
  };
}
