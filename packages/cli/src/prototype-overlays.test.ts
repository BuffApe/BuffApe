import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineScenes, FRAME_SIZES } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { launchBrowser, openPage, openScene } from './commands/prototype/browser.ts';
import { fullShot } from './commands/prototype/full-shot.ts';
import { measure } from './commands/prototype/measure.ts';
import { readText } from './commands/prototype/readable.ts';
import { type Run, snapScene } from './commands/prototype/scene.ts';
import { renderScene, SceneRenderError } from './commands/prototype/scene-render.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

// The installed Expo 57 roots: renderInShadowRoot.ts and DevLoadingView.web.tsx.
// Deliberately bad geometry/text makes any inclusion in drawn checks observable too.
const overlays = {
  toast: `<div id="error-toast"></div><script>
    document.getElementById('error-toast').attachShadow({mode:'open'}).innerHTML =
      '<button style="position:fixed;bottom:8px;left:8px;width:500px;height:20px;color:#aaa;background:white">Development toast</button>';
  </script>`,
  refresh: `<div class="__expo_fast_refresh __expo_fast_refresh_show" style="position:fixed;bottom:8px;left:8px;width:500px;height:20px;background:white;overflow:hidden">
    <svg width="24" height="24"><rect width="24" height="24" fill="red" /></svg>
    <button style="width:600px;height:20px;color:#aaa">Development refresh</button></div>`,
};
const fatal = {
  expo: '<div id="error-overlay"></div>',
  static: '<script id="_expo-static-error" type="application/json">{"logs":[]}</script>',
  vite: '<vite-error-overlay></vite-error-overlay>',
};

function html(url: URL) {
  const key = url.searchParams.get('key') ?? 'clean';
  const overlay = overlays[key as keyof typeof overlays] ?? fatal[key as keyof typeof fatal] ?? '';
  const root = url.searchParams.has('blank') ? '' : '<p translate="no">Product</p>';
  return `<!doctype html><html lang="${url.searchParams.get('locale') ?? 'en'}"><style>
    body {margin:0;background:white;color:black;font:16px sans-serif}
  </style><body><div id="root">${root}</div>${overlay}<script>
    console.warn('A warning still passes');
    const host = document.querySelector('#error-overlay, vite-error-overlay');
    if (host) host.attachShadow({mode:'open'}).innerHTML =
      '<div style="position:fixed;inset:0;background:red">Fatal error</div>';
    if (${JSON.stringify(url.searchParams.get('error'))} === 'console') console.error('Overlay error');
    if (${JSON.stringify(url.searchParams.get('error'))} === 'throw') throw Error('Overlay exception');
  </script></body></html>`;
}

describe('snapshot development overlays in headless Chromium', () => {
  let browser: Browser;
  let server: Server;
  let url: string;
  let dir: string;
  beforeAll(async () => {
    browser = await launchBrowser();
    dir = await mkdtemp(join(tmpdir(), 'ape-overlays-'));
    server = createServer((request, response) => {
      const target = new URL(request.url ?? '/', 'http://localhost');
      response.setHeader('content-type', 'text/html');
      if (target.searchParams.get('key') === 'frame')
        return response.end(`<!doctype html><html lang="en"><body style="margin:0"><div id="root">
          <iframe src="/_scene?key=${target.searchParams.get('child')}&locale=en" style="width:390px;height:844px;border:0"></iframe>
        </div></body></html>`);
      response.end(html(target));
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await browser?.close();
    if (server) await new Promise<void>((done) => server.close(() => done()));
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it.each(['toast', 'refresh'] as const)(
    'keeps %s live, but excludes it from actual screenshots and all drawn checks',
    async (key) => {
      const selector = key === 'toast' ? '#error-toast button' : '.__expo_fast_refresh';
      const live = await openPage(browser, { width: 390, height: 844 });
      try {
        await openScene(live, `${url}/_scene?key=${key}&locale=en`, 'en');
        expect(await live.locator(selector).isVisible()).toBe(true);
        const withOverlay = await live.screenshot();
        await openScene(live, `${url}/_scene?key=clean&locale=en`, 'en');
        const baseline = await live.screenshot();
        expect(withOverlay.equals(baseline)).toBe(false);

        const out = join(dir, key);
        await mkdir(out);
        const scene = defineScenes({
          scenes: [{ key, title: key, surface: 'app', view: 'V', props: {} }],
        }).scenes[0];
        if (!scene) throw new Error('Missing scene fixture');
        const run: Run = {
          looks: [themes.neutral],
          frames: FRAME_SIZES,
          product: 'neutral',
          locales: ['en', 'en-XA'],
          first: 'en',
          intl: new Set(),
          urls: { app: url, admin: url },
          commit: key,
          out,
        };
        const result = await snapScene(browser, scene, run, new AbortController().signal);
        expect(result.problems).toEqual([]);
        const shot = Object.values(result.screenshots)[0]?.split('/').at(-1);
        if (!shot) throw new Error('Missing screenshot');
        expect((await readFile(join(out, shot))).equals(baseline)).toBe(true);

        // Navigation, late insertion, and app scenes inside console device frames use the same rule.
        await renderScene(browser, { width: 390, height: 844 }, key, undefined, async (page) => {
          for (const child of [key, 'clean']) {
            await openScene(page, `${url}/_scene?key=frame&child=${child}`, 'en');
            const frame = page.frames()[1];
            if (!frame) throw new Error('Missing app frame');
            if (child === key) expect(await frame.locator(selector).isVisible()).toBe(false);
            const shotPath = join(out, `frame-${child}.png`);
            await fullShot(page, shotPath);
            expect(await frame.evaluate(measure)).toEqual(await live.evaluate(measure));
            expect(await readText(frame)).toEqual([]);
          }
          expect(
            (await readFile(join(out, `frame-${key}.png`))).equals(
              await readFile(join(out, 'frame-clean.png')),
            ),
          ).toBe(true);
          await openScene(page, `${url}/_scene?key=clean`, 'en');
          await page.evaluate(
            (markup) => document.body.insertAdjacentHTML('beforeend', markup),
            overlays.refresh,
          );
          expect(await page.locator('.__expo_fast_refresh').isVisible()).toBe(false);
          expect(await page.evaluate(measure)).toEqual(await live.evaluate(measure));
        });
      } finally {
        await live.context().close();
      }
    },
  );

  it.each(['console', 'throw'])(
    'still fails a scene with a toast and a %s error',
    async (error) => {
      await expect(
        renderScene(browser, { width: 390, height: 844 }, 'bad', undefined, async (page) => {
          await openScene(page, `${url}/_scene?key=toast&error=${error}`, 'en');
        }),
      ).rejects.toThrow(SceneRenderError);
    },
  );

  it.each(Object.keys(fatal))(
    'fails a silent %s inspector, including a blank product',
    async (key) => {
      for (const blank of ['', '&blank=1']) {
        await expect(
          renderScene(browser, { width: 390, height: 844 }, key, undefined, async (page) => {
            await page.goto(`${url}/_scene?key=${key}${blank}`);
            if (key !== 'static') {
              const selector = key === 'expo' ? '#error-overlay div' : 'vite-error-overlay div';
              expect(await page.locator(selector).isVisible()).toBe(true);
            }
          }),
        ).rejects.toThrow(SceneRenderError);
      }
      // The guard also covers nested app pages, even though their parent rendered normally.
      await expect(
        renderScene(browser, { width: 390, height: 844 }, key, undefined, async (page) => {
          await openScene(page, `${url}/_scene?key=frame&child=${key}`, 'en');
        }),
      ).rejects.toThrow(SceneRenderError);
    },
  );
});
