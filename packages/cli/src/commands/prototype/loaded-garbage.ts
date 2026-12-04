import type { Page } from 'playwright-core';

/**
 * On Linux, Chromium keeps each loaded response in a shared-memory file of about 2 MB, which it
 * reserves on disk (Playwright moves it from /dev/shm to /tmp), until the page's garbage is
 * collected. Its scripts' heap stays small, so no collection comes: a console page served as
 * about 1,250 separate modules held about 1.2 GB per full load, in the renderer that every
 * context shares, until the disk was full and loads failed with net::ERR_INSUFFICIENT_RESOURCES.
 * Collecting before each full load (about 60 ms) keeps that to the page being replaced.
 */
export async function collectLoadedGarbage(page: Page, platform = process.platform) {
  if (platform !== 'linux') return;
  // Only an aid: a page that cannot collect still loads.
  try {
    const session = await page.context().newCDPSession(page);
    await session
      .send('HeapProfiler.collectGarbage')
      .finally(() => session.detach().catch(() => {}));
  } catch {}
}
