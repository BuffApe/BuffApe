import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineScenes, FRAME_SIZES } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import type { Browser, Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as driver from './commands/prototype/browser.ts';
import { type Run, snapScene } from './commands/prototype/scene.ts';
import {
  renderScene,
  requireNoErrorOverlay,
  SceneTimeoutError,
} from './commands/prototype/scene-render.ts';
import { snapAll } from './commands/prototype/snapshot-runner.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

async function inspector(page: Page) {
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'error-overlay';
    host.attachShadow({ mode: 'open' }).innerHTML = '<p>Development error</p>';
    document.body.append(host);
  });
}

describe('snapshot overlay look and frame boundaries in Chromium', () => {
  let browser: Browser;
  let server: Server;
  let url: string;
  let dir: string;
  let next = 0;
  const visited: string[] = [];
  beforeAll(async () => {
    browser = await driver.launchBrowser();
    dir = await mkdtemp(join(tmpdir(), 'ape-overlay-edges-'));
    server = createServer((request, response) => {
      const target = new URL(request.url ?? '/', 'http://localhost');
      if (target.pathname === '/pending') return;
      if (target.pathname === '/style.css') {
        response.setHeader('content-type', 'text/css');
        return response.end('body{margin:0;background:white;color:black;font:16px sans-serif}');
      }
      const key = target.searchParams.get('key');
      const mode = target.searchParams.get('mode');
      if (key === 'early') visited.push(mode ?? '');
      if (key === 'csp') response.setHeader('Content-Security-Policy', "style-src 'self'");
      const frame =
        key === 'frame'
          ? `<iframe src="/_scene?key=clean"></iframe>`
          : key === 'unrelated'
            ? '<iframe src="/embed"></iframe>'
            : key === 'pending'
              ? '<iframe src="/pending"></iframe>'
              : key === 'lazy'
                ? '<div style="height:99999px"></div><iframe loading="lazy" src="/_scene?key=clean"></iframe>'
                : '';
      const own =
        key === 'own'
          ? '<div id="error-toast">Product toast</div><div id="error-overlay">Product portal</div><div id="_expo-static-error">Product data</div>'
          : '';
      response.setHeader('content-type', 'text/html');
      response.end(`<!doctype html><html lang="en"><link rel="stylesheet" href="/style.css"><body>
        <div id="root"><p translate="no">Product</p>${frame}</div>${own}
        <script>
          if (${key === 'early' && mode === 'light'}) {
            const host = document.createElement('div'); host.id = 'error-overlay';
            host.attachShadow({mode:'open'}).innerHTML = '<p>Development error</p>';
            document.body.append(host);
          }
          if (${key === 'csp'}) {
            const host = document.createElement('div'); host.id = 'error-toast';
            host.attachShadow({mode:'open'}).innerHTML = '<button>Development toast</button>';
            document.body.append(host);
            const refresh = document.createElement('div'); refresh.className = '__expo_fast_refresh';
            refresh.innerHTML = '<svg width="24" height="24"></svg>'; document.body.append(refresh);
          }
        </script></body></html>`);
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    visited.length = 0;
  });
  afterAll(async () => {
    await browser?.close();
    server?.closeAllConnections();
    if (server) await new Promise<void>((done) => server.close(() => done()));
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  const scenes = (keys: string[]) =>
    defineScenes({
      scenes: keys.map((key) => ({ key, title: key, surface: 'app', view: 'V', props: {} })),
    }).scenes;
  async function run(): Promise<Run> {
    const out = join(dir, String(next++));
    await mkdir(out);
    const theme = { ...themes.neutral, color: { ...themes.neutral.color } };
    Object.defineProperty(theme.color, 'contrast', { enumerable: false }); // Exactly light then dark.
    return {
      looks: [theme],
      frames: FRAME_SIZES,
      product: 'neutral',
      first: 'en',
      locales: ['en'],
      intl: new Set(),
      urls: { app: url, admin: url },
      commit: 'test',
      out,
    };
  }

  it.each([false, true])(
    'rejects an inspector on the first look before any picture (photosOnly=%s)',
    async (photosOnly) => {
      const scene = scenes(['early'])[0];
      if (!scene) throw Error('Missing scene');
      const target = { ...(await run()), photosOnly };
      // Establish that only the first of these two looks contains the inspector.
      const live = await driver.openPage(browser, { width: 390, height: 844 });
      try {
        for (const mode of ['light', 'dark']) {
          await driver.openScene(live, `${url}/_scene?key=early&mode=${mode}`, 'en');
          expect(await live.locator('#error-overlay').count()).toBe(mode === 'light' ? 1 : 0);
        }
      } finally {
        await live.context().close();
      }
      visited.length = 0;
      await expect(snapScene(browser, scene, target, new AbortController().signal)).rejects.toThrow(
        'A development error overlay was showing.',
      );
      expect(visited).toEqual(['light']);
      expect(await readdir(target.out)).toEqual([]);
    },
  );

  it('rejects an inspector which appears during an earlier look before navigating away', async () => {
    const open = driver.openPage;
    vi.spyOn(driver, 'openPage').mockImplementation(async (...args) => {
      const page = await open(...args);
      const shot = page.screenshot.bind(page);
      vi.spyOn(page, 'screenshot').mockImplementation(async (options) => {
        const bytes = await shot(options);
        if (new URL(page.url()).searchParams.get('mode') === 'light') await inspector(page);
        return bytes;
      });
      return page;
    });
    const scene = scenes(['late'])[0];
    if (!scene) throw Error('Missing scene');
    await expect(
      snapScene(browser, scene, await run(), new AbortController().signal),
    ).rejects.toThrow('A development error overlay was showing.');
  });

  it.each(['lazy', 'pending'])('does not wait for an uncommitted %s embed', async (key) => {
    await expect(
      renderScene(browser, { width: 390, height: 844 }, key, 5000, async (page) => {
        await page.goto(`${url}/_scene?key=${key}`, { waitUntil: 'domcontentloaded' });
        expect(page.frames().length).toBeGreaterThan(1);
        return 'drawn';
      }),
    ).resolves.toBe('drawn');
  });

  it('does not evaluate an unrelated committed embed', async () => {
    await renderScene(
      browser,
      { width: 390, height: 844 },
      'unrelated',
      undefined,
      async (page) => {
        await page.goto(`${url}/_scene?key=unrelated`);
        const child = page.frames()[1];
        if (!child) throw Error('Missing frame');
        const read = vi.spyOn(child, 'evaluate').mockRejectedValue(Error('Unrelated embed'));
        await requireNoErrorOverlay(page);
        expect(read).not.toHaveBeenCalled();
      },
    );
  });

  it('bounds a committed scene frame which stops answering', async () => {
    await expect(
      renderScene(browser, { width: 390, height: 844 }, 'frame', 5000, async (page) => {
        await page.goto(`${url}/_scene?key=frame`);
        const child = page.frames()[1];
        if (!child) throw Error('Missing frame');
        vi.spyOn(child, 'evaluate').mockImplementation(() => new Promise(() => {}));
        return 'drawn';
      }),
    ).resolves.toBe('drawn');
  });

  it('keeps the main-frame check within the scene deadline', async () => {
    await expect(
      renderScene(browser, { width: 390, height: 844 }, 'main', 1500, async (page) => {
        await page.goto(`${url}/_scene?key=clean`);
        vi.spyOn(page.mainFrame(), 'evaluate').mockImplementation(() => new Promise(() => {}));
      }),
    ).rejects.toBeInstanceOf(SceneTimeoutError);
  });

  it.each(['Execution context was destroyed', 'Frame was detached'])(
    'skips a frame lost during its read: %s',
    async (error) => {
      await renderScene(browser, { width: 390, height: 844 }, 'frame', undefined, async (page) => {
        await page.goto(`${url}/_scene?key=frame`);
        const child = page.frames()[1];
        if (!child) throw Error('Missing frame');
        vi.spyOn(child, 'evaluate').mockRejectedValue(Error(error));
        await requireNoErrorOverlay(page);
      });
    },
  );

  it('skips a real detached frame even if it was in the frame list', async () => {
    await renderScene(browser, { width: 390, height: 844 }, 'frame', undefined, async (page) => {
      await page.goto(`${url}/_scene?key=frame`);
      const frames = page.frames();
      await page.locator('iframe').evaluate((node) => node.remove());
      vi.spyOn(page, 'frames').mockReturnValue(frames);
      expect(frames[1]?.isDetached()).toBe(true);
      await requireNoErrorOverlay(page);
    });
  });

  it('keeps an unexpected inspector read failure in its scene and draws the next scene', async () => {
    const open = driver.openPage;
    vi.spyOn(driver, 'openPage').mockImplementation(async (...args) => {
      const page = await open(...args);
      const read = page.mainFrame().evaluate.bind(page.mainFrame());
      vi.spyOn(page.mainFrame(), 'evaluate').mockImplementation(async (...values) => {
        if (page.url().includes('key=bad-read') && String(values[0]).includes('querySelector'))
          throw Error('Inspector read unavailable');
        return read(...values);
      });
      return page;
    });
    const results = await snapAll(
      scenes(['bad-read', 'clean']),
      { ...(await run()), warmScenes: new Set() },
      undefined,
      { pages: 1 },
    );
    expect(results[0]?.problems).toEqual([expect.objectContaining({ check: 'render' })]);
    expect(results[1]?.problems).toEqual([]);
    expect(Object.keys(results[1]?.screenshots ?? {})).toHaveLength(2);
  });

  it('keeps product-owned elements with similar ids visible and passing', async () => {
    await renderScene(browser, { width: 390, height: 844 }, 'own', undefined, async (page) => {
      await page.goto(`${url}/_scene?key=own`);
      expect(await page.locator('#error-toast').isVisible()).toBe(true);
      expect(await page.locator('#error-overlay').isVisible()).toBe(true);
      expect(await page.locator('#_expo-static-error').isVisible()).toBe(true);
    });
  });

  it('hides both development adornments under strict style-src CSP without adding an error', async () => {
    await renderScene(browser, { width: 390, height: 844 }, 'csp', undefined, async (page) => {
      await page.goto(`${url}/_scene?key=csp`);
      expect(await page.locator('#error-toast button').isVisible()).toBe(false);
      expect(await page.locator('.__expo_fast_refresh').isVisible()).toBe(false);
    });
  });

  it.each([
    ['en', 'A development error overlay was showing.'],
    ['es', 'Se estaba mostrando una superposición de error de desarrollo.'],
  ])('explains an inspector failure in %s', async (locale, message) => {
    vi.stubEnv('LC_ALL', locale);
    await expect(
      renderScene(browser, { width: 390, height: 844 }, 'message', undefined, async (page) => {
        await page.goto(`${url}/_scene?key=clean`);
        await inspector(page);
      }),
    ).rejects.toThrow(message);
  });
});
