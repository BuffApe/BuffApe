/// <reference lib="dom" />
// A scene's screenshot: the whole page, not the first screen, so what a flow pushes below the
// fold is in the picture a person reviews.
import type { Page } from 'playwright-core';

/**
 * The tallest a shot gets, in CSS pixels. A page longer than this is cut here and the report's
 * scene says so (`cut`): a run is never failed for it, and a shot stays a size a person can open.
 */
export const MAX_SHOT_HEIGHT = 8_000;

/** The most elements looked at for a scroller: a bound on the work, not a limit people meet. */
const MAX_LOOKED_AT = 20_000;

/**
 * Runs inside the page (Playwright sends its source): how much taller than the window the tallest
 * scroller inside the page is, and how tall the page itself is. The frame every screen sits in
 * is a fixed-height box with a scroller in it, so the document alone never grows.
 */
export function measureScrollers(limit: number): { overflow: number; page: number } {
  let overflow = 0;
  const all = document.body?.querySelectorAll('*') ?? [];
  for (let i = 0; i < all.length && i < limit; i++) {
    const el = all[i] as Element;
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    const y = getComputedStyle(el).overflowY;
    if (y === 'auto' || y === 'scroll' || y === 'overlay')
      overflow = Math.max(overflow, el.scrollHeight - el.clientHeight);
  }
  const page = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);
  return { overflow, page };
}

/**
 * Screenshot `page` in full, to `path`, finished and not mid-animation. The page's own scrolling
 * is captured whole; a scroller inside the page is shown whole too, by making the window as much
 * taller as the tallest scroller holds beyond it (put back as it was afterwards, even when the
 * shot fails). Returns whether the shot was cut at `MAX_SHOT_HEIGHT`. Not covered: sideways
 * scrolling, a scroller inside an iframe, and a list that draws only the rows in view.
 */
export async function fullShot(page: Page, path: string): Promise<boolean> {
  const size = page.viewportSize();
  const { overflow } = await page.evaluate(measureScrollers, MAX_LOOKED_AT);
  const wanted = size ? size.height + overflow : 0;
  const grown = size !== null && overflow > 0;
  try {
    if (grown)
      await page.setViewportSize({ width: size.width, height: Math.min(wanted, MAX_SHOT_HEIGHT) });
    // Measured again: the page may have reflowed at its new height.
    const height = Math.max(grown ? wanted : 0, (await page.evaluate(measureScrollers, 0)).page);
    const cut = height > MAX_SHOT_HEIGHT;
    await page.screenshot({
      path,
      animations: 'disabled',
      fullPage: true,
      ...(cut ? { clip: { x: 0, y: 0, width: size?.width ?? 0, height: MAX_SHOT_HEIGHT } } : {}),
    });
    return cut;
  } finally {
    if (grown) await page.setViewportSize(size);
  }
}
