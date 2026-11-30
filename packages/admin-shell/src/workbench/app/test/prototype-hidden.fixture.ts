import type { launchBrowser } from '../../../../../cli/src/commands/prototype/browser.ts';

type Page = Awaited<ReturnType<Awaited<ReturnType<typeof launchBrowser>>['newPage']>>;

/** An embedder can suppress paint without sending visibilitychange. Fake clock stalls studio timers. */
export async function hiddenPane(page: Page, initiallyOccluded: boolean, reportsHidden = false) {
  await page.addInitScript(
    ({ occluded, hidden }) => {
      const pane = {
        occluded,
        hidden,
        timers: false,
        frames: new Map<number, FrameRequestCallback>(),
      };
      Object.assign(window, { f116Pane: pane });
      Object.defineProperty(document, 'hidden', { get: () => pane.hidden });
      Object.defineProperty(document, 'visibilityState', {
        get: () => (pane.hidden ? 'hidden' : 'visible'),
      });
      const raf = window.requestAnimationFrame;
      const cancel = window.cancelAnimationFrame;
      window.requestAnimationFrame = (callback) => {
        const id = raf((time) => {
          if (pane.occluded) pane.frames.set(id, callback);
          else callback(time);
        });
        return id;
      };
      window.cancelAnimationFrame = (id) => {
        if (typeof id === 'number') pane.frames.delete(id);
        cancel(id);
      };
      const interval = window.setInterval;
      window.setInterval = ((callback: TimerHandler, delay?: number, ...args: unknown[]) =>
        interval(() => {
          if (!pane.timers && typeof callback === 'function') callback(...args);
        }, delay)) as typeof window.setInterval;
      // The app may be frozen altogether; the studio's timeouts are delayed by the test clock.
      const pending = new Map<number, () => void>();
      if (window.parent !== window) {
        const timeout = window.setTimeout;
        const clear = window.clearTimeout;
        window.setTimeout = ((callback: TimerHandler, delay?: number, ...args: unknown[]) => {
          if (typeof callback !== 'function') return timeout(callback, delay);
          const id = timeout(() => {
            if (pane.timers) pending.set(id, () => callback(...args));
            else callback(...args);
          }, delay);
          return id;
        }) as typeof window.setTimeout;
        window.clearTimeout = (id) => {
          if (typeof id === 'number') pending.delete(id);
          if (id !== null) clear(id);
        };
      }
      window.addEventListener('f116:show', (event) => {
        const { paint, visibility } = (
          event as CustomEvent<{ paint: boolean; visibility: boolean }>
        ).detail;
        pane.occluded = !paint;
        pane.hidden = pane.timers = false;
        if (!pane.occluded) {
          for (const callback of pane.frames.values()) raf(callback);
          pane.frames.clear();
        }
        for (const callback of pending.values()) callback();
        pending.clear();
        if (visibility) document.dispatchEvent(new Event('visibilitychange'));
      });
    },
    { occluded: initiallyOccluded, hidden: reportsHidden },
  );
}

export async function stallPane(page: Page) {
  for (const frame of page.frames())
    await frame.evaluate(() => {
      const pane = (window as unknown as { f116Pane: { occluded: boolean; timers: boolean } })
        .f116Pane;
      pane.occluded = pane.timers = true;
    });
}

export async function showPane(page: Page, paint = true, visibility = true) {
  for (const frame of page.frames())
    await frame.evaluate(
      (detail) => window.dispatchEvent(new CustomEvent('f116:show', { detail })),
      { paint, visibility },
    );
}
