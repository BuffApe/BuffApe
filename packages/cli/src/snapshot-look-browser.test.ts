import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { FRAME_SIZES, type Scene, sceneUrl } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import type { Browser } from 'playwright-core';
import { expect, it, vi } from 'vitest';
import { launchBrowser, openScene } from './commands/prototype/browser.ts';
import { dataWords, intlWords } from './commands/prototype/checks.ts';
import { checkLook, type Run, snapScene } from './commands/prototype/scene.ts';
import { renderScene } from './commands/prototype/scene-render.ts';
import { snapshotEnvironment } from './commands/prototype/snapshot-env.ts';
import { snapshotServers } from './commands/prototype/snapshot-servers.ts';
import { loadScenes } from './commands/prototype/snapshot-setup.ts';
import { oneHeavyBrowserSuite } from './test/playground-run-lock.ts';
import { chromiumInstalled } from './test/prototype-browser.ts';

const root = resolve(import.meta.dirname, '../../../apps/playground');
const scenesToDraw = [
  'signup-form-filled',
  'signup-recover-code',
  'admin-password-done',
  'signup-admin-google',
  'admin-notes',
];
const locales = ['en', 'ar-XB', 'en-XA'];

/** Main's path: every look a full load in one page, checked in the order `snapScene` uses. */
async function reloadArm(browser: Browser, scene: Scene, run: Run) {
  return renderScene(browser, run.frames[scene.frame], scene.key, 120_000, async (page) => {
    const found: Parameters<typeof checkLook>[3] = {
      scene,
      data: dataWords(scene.props),
      screenshots: {},
      cut: [],
      problems: [],
      hints: [],
      pairs: new Set(),
    };
    let late = false;
    let looks = 0;
    for (const theme of run.looks)
      for (const mode of Object.keys(theme.color))
        for (const locale of run.locales) {
          const look = { theme: theme.key, mode, locale };
          const url = sceneUrl(run.urls[scene.surface], scene.key, look);
          if (await openScene(page, url, locale, late ? 1_000 : undefined)) late = true;
          await checkLook(page, look, run, found);
          looks++;
        }
    return { problems: found.problems, screenshots: found.screenshots, late, looks };
  });
}

/** A request a busy dev server cut off: the browser's words for a dropped connection. */
const DROPPED = /net::ERR_(CONNECTION_RESET|CONNECTION_CLOSED|EMPTY_RESPONSE)\b/;

/**
 * The snapshot command draws a scene again when its dev server drops a request (snapshot-runner).
 * This proof calls the drawing directly, so it does the same: a busy machine is not a different look.
 */
async function despiteDrops<T>(draw: () => Promise<T>, tries = 3): Promise<T> {
  for (let left = tries; ; left--) {
    try {
      return await draw();
    } catch (error) {
      if (left <= 1 || !(error instanceof Error) || !DROPPED.test(error.message)) throw error;
    }
  }
}

oneHeavyBrowserSuite();

it.skipIf(process.env.CI === undefined && !chromiumInstalled)(
  'matches main’s full navigations on the playground, including autofocus, dark, contrast and RTL',
  async () => {
    const product = await loadScenes(root);
    const scenes = scenesToDraw.map((key) => {
      const scene = product.scenes.find((one) => one.key === key);
      if (!scene) throw new Error(`Missing playground scene ${key}`);
      return scene;
    });
    const theme = product.theme;
    if (!theme) throw new Error('Expected the playground theme');
    const urls = { app: '', admin: '', api: '' };
    const environment = snapshotEnvironment(root);
    const servers = snapshotServers(
      root,
      {
        ...environment,
        server: (surface, addresses) => ({
          ...environment.server(surface, addresses),
          BROWSER: 'none',
          CI: '1',
          EXPO_OFFLINE: '1',
          EXPO_NO_DOTENV: '1',
          EXPO_NO_TELEMETRY: '1',
        }),
      },
      urls,
    );
    const dir = await mkdtemp(join(tmpdir(), 'ape-look-'));
    let browser: Browser | undefined;
    const contexts: { navigations: number }[] = [];
    try {
      browser = await launchBrowser();
      const newContext = browser.newContext.bind(browser);
      vi.spyOn(browser, 'newContext').mockImplementation(async (options) => {
        const context = await newContext(options);
        const visit = { navigations: 0 };
        contexts.push(visit);
        context.on('request', (request) => {
          if (request.isNavigationRequest() && request.frame().parentFrame() === null)
            visit.navigations++;
        });
        return context;
      });
      await servers.prepare(scenes);
      const run: Run = {
        looks: [theme, themes.soft],
        frames: FRAME_SIZES,
        product: theme.key,
        locales,
        first: 'en',
        intl: intlWords(locales),
        urls,
        commit: 'proof',
        out: join(dir, 'reload'),
      };
      const moved = join(dir, 'in-place');
      await Promise.all([mkdir(run.out), mkdir(moved)]);
      let checked = 0;
      const chromium = browser;
      for (const scene of scenes) {
        const reload = await despiteDrops(() => reloadArm(chromium, scene, run));
        let before = contexts.length;
        const onFallback = vi.fn();
        const result = await despiteDrops(() => {
          // Only the attempt that drew the scene counts its pages.
          before = contexts.length;
          onFallback.mockClear();
          return snapScene(
            chromium,
            scene,
            { ...run, out: moved, onFallback },
            new AbortController().signal,
          );
        });
        const visits = contexts.slice(before).map((context) => context.navigations);
        // The draw, then one fresh load per check (the last look, and the last photographed
        // moved look when it differs); a scene that fails a check is drawn again fresh.
        const redrawn = onFallback.mock.calls.some(([kind]) => kind === 'scene');
        const checks = visits.slice(1, redrawn ? -1 : undefined);
        expect(checks.length, scene.key).toBeGreaterThanOrEqual(1);
        expect(checks.length, scene.key).toBeLessThanOrEqual(2);
        expect(
          checks.every((one) => one === 1),
          scene.key,
        ).toBe(true);
        if (redrawn) expect(visits.at(-1), scene.key).toBe(reload.looks);
        else if (visits[0] === 1) checked++;
        expect(Object.keys(result.screenshots), scene.key).toEqual(Object.keys(reload.screenshots));
        const files = Object.values(reload.screenshots).map((shot) => shot.split('/').at(-1) ?? '');
        const differ = async (a: string, b: string) => {
          const found = [];
          for (const file of files) {
            const [one, two] = await Promise.all([
              readFile(join(a, file)),
              readFile(join(b, file)),
            ]);
            if (!one.equals(two)) found.push(file);
          }
          return found;
        };
        expect(await differ(moved, run.out), scene.key).toEqual([]);
        // Its autofocus field used to race the blur: two plain reloads now agree too.
        if (scene.key === 'signup-recover-code') {
          const again = join(dir, 'again');
          await mkdir(again);
          await despiteDrops(() => reloadArm(chromium, scene, { ...run, out: again }));
          expect(await differ(again, run.out), 'second reload').toEqual([]);
        }
        expect(result.problems, scene.key).toEqual(reload.problems);
        expect(result.hints.length > 0, scene.key).toBe(reload.late);
      }
      // The fast path is taken: most scenes draw every look in one page and pass the check.
      expect(checked).toBeGreaterThanOrEqual(3);
    } finally {
      await browser?.close();
      await servers.stop();
      await rm(dir, { recursive: true, force: true });
    }
  },
  600_000,
);
