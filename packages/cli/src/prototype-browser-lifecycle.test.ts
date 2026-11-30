import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { describe, expect, it, vi } from 'vitest';
import * as browserDriver from './commands/prototype/browser.ts';
import { launchBrowser, openPage, openScene, PageLoadError } from './commands/prototype/browser.ts';
import { snapAll, takeSnapshot } from './commands/prototype/snapshot.ts';
import { browserFixture, chromiumInstalled, smallScenes } from './test/prototype-browser.ts';

describe.skipIf(!chromiumInstalled)('snapshot browser lifecycle in Chromium', () => {
  const site = browserFixture();

  describe('a module that fails to load', () => {
    /** The page's one module fails its first `drop` requests, as a busy dev server's does. */
    const open = async (drop: number) => {
      const requests = { count: 0 };
      const browser = await launchBrowser();
      const page = await openPage(browser, { width: 400, height: 300 }, 20_000);
      await page.route('**/m.js', (route) =>
        ++requests.count <= drop ? route.abort('failed') : route.continue(),
      );
      const shown = openScene(page, `${site.url}/_scene?key=module`, 'en');
      return { browser, page, shown, requests };
    };

    it('loads the page again once, and the look is taken', async () => {
      const { browser, page, shown, requests } = await open(1);
      try {
        await shown;
        expect(await page.textContent('#root')).toBe('Drawn');
        expect(requests.count).toBe(2);
      } finally {
        await browser.close();
      }
    }, 60_000);

    it('is reported when it fails again, after one reload, without waiting for the timeout', async () => {
      const { browser, shown, requests } = await open(2);
      try {
        const started = Date.now();
        await expect(shown).rejects.toBeInstanceOf(PageLoadError);
        expect(requests.count).toBe(2);
        expect(Date.now() - started).toBeLessThan(15_000);
      } finally {
        await browser.close();
      }
    }, 60_000);
  });

  it('warms each used surface once before any scene, outside the report', async () => {
    const pages = vi.spyOn(browserDriver, 'openPage');
    const opened = vi.spyOn(browserDriver, 'openScene');
    const run = await site.run('warm');
    const report = await takeSnapshot({
      scenes: smallScenes(['app', 'app', 'admin']),
      locales: ['en'],
      urls: run.urls,
      commit: 'warm',
      dir: site.dir,
    });
    expect(pages.mock.calls.slice(0, 2).map((call) => call[2])).toEqual([undefined, undefined]);
    expect(pages.mock.calls.slice(2).every((call) => call[2] === undefined)).toBe(true);
    expect(
      opened.mock.calls
        .slice(0, 2)
        .map((call) => new URL(call[1]).searchParams.get('key'))
        .sort(),
    ).toEqual(['fu1-0', 'fu1-2']);
    const warmPages = await Promise.all(pages.mock.results.slice(0, 2).map((r) => r.value));
    expect(warmPages.every((page: Page) => page.isClosed())).toBe(true);
    expect(pages.mock.calls).toHaveLength(5);
    expect(report.scenes.map((s) => s.key)).toEqual(['fu1-0', 'fu1-1', 'fu1-2']);
    expect(report.scenes.flatMap((s) => Object.values(s.screenshots))).toHaveLength(9);
    expect(JSON.parse(await readFile(join(run.out, 'report.json'), 'utf8'))).toEqual(report);
  }, 120_000);

  it.each([
    ['a cold first load', 1, [undefined, undefined], false],
    ['a warm-up that never draws', 2, [undefined, undefined], true],
  ] as const)(
    'goes on after %s, in a fresh page, and never fails the run',
    async (_case, failures, waits, said) => {
      const original = browserDriver.openScene;
      let loads = 0;
      vi.spyOn(browserDriver, 'openScene').mockImplementation(async (page, ...args) => {
        if (++loads <= failures) throw new PageLoadError('blank first load');
        return original(page, ...args);
      });
      const pages = vi.spyOn(browserDriver, 'openPage');
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const result = await snapAll(smallScenes().scenes, await site.run(`warm-${failures}`));
      expect(result).toHaveLength(1);
      expect(pages.mock.calls.slice(0, 2).map((call) => call[2])).toEqual(waits);
      expect(
        log.mock.calls.some(([line]) => String(line).includes('didn’t draw while warming')),
      ).toBe(said);
    },
    60_000,
  );

  it('relaunches only after the interval has finished, preserving scene order and closing browsers', async () => {
    const original = browserDriver.openPage;
    const browsers: Browser[] = [];
    const active = new Set<Page>();
    const closedWith: number[] = [];
    vi.spyOn(browserDriver, 'openPage').mockImplementation(async (...args) => {
      if (!browsers.includes(args[0])) {
        browsers.push(args[0]);
        args[0].once('disconnected', () => closedWith.push(active.size));
      }
      const page = await original(...args);
      active.add(page);
      page.context().once('close', () => active.delete(page));
      return page;
    });
    const sceneBrowsers: Browser[] = [];
    const opened = browserDriver.openScene;
    vi.spyOn(browserDriver, 'openScene').mockImplementation(async (page, ...args) => {
      sceneBrowsers.push(page.context().browser() as Browser);
      return opened(page, ...args);
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const run = await site.run('relaunch');
    const scenes = smallScenes(['app', 'app', 'app', 'app', 'app']).scenes;
    const results = await snapAll(scenes, run, 2);
    expect(browsers).toHaveLength(3);
    // One warm page, then two photographed looks per scene, in groups of two scenes.
    expect(sceneBrowsers.slice(0, 5).every((b) => b === browsers[0])).toBe(true);
    expect(sceneBrowsers.slice(5, 9).every((b) => b === browsers[1])).toBe(true);
    expect(sceneBrowsers.slice(9).every((b) => b === browsers[2])).toBe(true);
    expect(closedWith).toEqual([0, 0, 0]);
    expect(results.map((r) => r.screenshots.neutral)).toEqual(
      scenes.map((s) => `relaunch/${s.key}.neutral.png`),
    );
    expect(log.mock.calls.filter(([line]) => String(line).includes('Relaunching'))).toEqual([
      ['  Relaunching Chromium after 2 scenes…'],
      ['  Relaunching Chromium after 4 scenes…'],
    ]);
  }, 120_000);

  it.each(['refused', 'closed page', 'closed browser', 'navigation timeout', 'drawn timeout'])(
    'retries a %s once in a fresh page and marks the scene line',
    async (failure) => {
      const original = browserDriver.openScene;
      const pages: Page[] = [];
      let loads = 0;
      vi.spyOn(browserDriver, 'openScene').mockImplementation(async (page, url, locale) => {
        loads++;
        if (loads === 2) {
          pages.push(page);
          if (failure === 'closed page') await page.close();
          if (failure === 'closed browser') await page.context().browser()?.close();
          if (failure === 'refused')
            await page.route('**/*', (route) => route.abort('connectionrefused'));
          if (failure.endsWith('timeout')) {
            page.setDefaultTimeout(100);
            await page.route('**/*', (route) =>
              failure === 'drawn timeout'
                ? route.fulfill({
                    contentType: 'text/html',
                    body: '<html><div id="root"></div></html>',
                  })
                : undefined,
            );
          }
        } else if (loads === 3) pages.push(page);
        return original(page, url, locale);
      });
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const result = await snapAll(smallScenes().scenes, await site.run(`retry-${failure}`));
      expect(result).toHaveLength(1);
      expect(pages).toHaveLength(2);
      expect(pages[0]?.context()).not.toBe(pages[1]?.context());
      expect(pages.every((p) => p.isClosed())).toBe(true);
      expect(loads).toBe(4); // warm, failed load, then two successful photographed looks
      const retry = failure === 'refused' ? 'retried after the server came back' : 'retried once';
      expect(log.mock.calls.at(-1)).toEqual([`  FU1 0: remade (${retry})`]);
    },
    60_000,
  );

  it('fails after two load attempts, naming the scene and leaving no report', async () => {
    const original = browserDriver.openScene;
    const pages: Page[] = [];
    let loads = 0;
    vi.spyOn(browserDriver, 'openScene').mockImplementation(async (page, ...args) => {
      if (++loads > 1) {
        pages.push(page);
        await page.close();
      }
      return original(page, ...args);
    });
    const run = await site.run('failed');
    await expect(
      takeSnapshot({
        scenes: smallScenes(),
        locales: ['en'],
        urls: run.urls,
        commit: 'failed',
        dir: site.dir,
      }),
    ).rejects.toThrow(/Scene "fu1-0" failed \(retried once\)/);
    expect(loads).toBe(3); // one warm-up and exactly two scene attempts
    expect(pages.every((p) => p.isClosed())).toBe(true);
    expect(existsSync(join(run.out, 'report.json'))).toBe(false);
  }, 60_000);

  it('retries a scene once when its page goes away during a check', async () => {
    const original = browserDriver.openPage;
    let opened = 0;
    vi.spyOn(browserDriver, 'openPage').mockImplementation(async (...args) => {
      const page = await original(...args);
      // The scene's first page (after the warm-up) loses its target while it is photographed.
      if (++opened === 2)
        vi.spyOn(page, 'screenshot').mockRejectedValue(
          new Error('page.screenshot: Target page, context or browser has been closed'),
        );
      return page;
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const result = await snapAll(smallScenes().scenes, await site.run('gone-in-check'));
    expect(result).toHaveLength(1);
    expect(opened).toBe(3); // warm-up, the lost page, the retry
    expect(log.mock.calls.at(-1)).toEqual(['  FU1 0: remade (retried once)']);
  }, 60_000);

  it('does not retry errors from checks or screenshots', async () => {
    const original = browserDriver.openPage;
    const pages = vi.spyOn(browserDriver, 'openPage').mockImplementation(async (...args) => {
      const page = await original(...args);
      vi.spyOn(page, 'screenshot').mockRejectedValue(new Error('screenshot failed'));
      return page;
    });
    await expect(snapAll(smallScenes().scenes, await site.run('check-error'))).rejects.toThrow(
      'screenshot failed',
    );
    expect(pages.mock.calls).toHaveLength(2);
  }, 60_000);
});
