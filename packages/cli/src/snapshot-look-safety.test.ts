import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineScenes, FRAME_SIZES, sceneUrl } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { launchBrowser, openScene } from './commands/prototype/browser.ts';
import { fullShot } from './commands/prototype/full-shot.ts';
import { type Run, snapScene } from './commands/prototype/scene.ts';
import { sceneLookLoader } from './commands/prototype/scene-look.ts';
import { unfocused } from './commands/prototype/scene-ready.ts';
import { renderScene } from './commands/prototype/scene-render.ts';
import { chromiumInstalled } from './test/prototype-browser.ts';
import { documentFor, neverDrawn } from './test/snapshot-look-fixture.ts';

function lookSafetyProof() {
  describe.skipIf(process.env.CI === undefined && !chromiumInstalled)(
    'in-place look safety in Chromium',
    () => {
      const navigations: string[] = [];
      const visits: { pages: string[]; closed: boolean }[] = [];
      let imageRequests = 0;
      const image =
        '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="red"/></svg>';
      const server = createServer((request, response) => {
        const url = new URL(request.url ?? '/', 'http://localhost');
        response.setHeader('cache-control', 'no-store');
        if (url.pathname === '/api/color') return response.end('red');
        if (url.pathname.endsWith('.svg')) {
          response.setHeader('content-type', 'image/svg+xml');
          if (url.pathname === '/look.svg') return response.end(image);
          if (url.pathname === '/quick.svg') {
            setTimeout(() => response.end(image), 300);
            return;
          }
          imageRequests++;
          // The light look finishes loading, but the dark look's fresh request stays pending
          // through its allowance and screenshot. A kept document can already have the image.
          if (imageRequests % 2 === 1) setTimeout(() => response.end(image), 250);
          return;
        }
        const key = url.searchParams.get('key') ?? '';
        if (url.pathname !== '/_scene') return response.end();
        navigations.push(key);
        response.setHeader('content-type', 'text/html; charset=utf-8');
        // The flaky scene's second load (its check) never draws.
        const flaky = key === 'flaky' && navigations.filter((one) => one === key).length === 2;
        response.end(flaky ? neverDrawn : documentFor(key));
      });

      let browser: Browser;
      let origin: string;
      let folder: string;
      beforeAll(async () => {
        browser = await launchBrowser();
        folder = await mkdtemp(join(tmpdir(), 'ape-look-safety-'));
        await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
        origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        const newContext = browser.newContext.bind(browser);
        vi.spyOn(browser, 'newContext').mockImplementation(async (options) => {
          const context = await newContext(options);
          const visit = { pages: [] as string[], closed: false };
          visits.push(visit);
          context.on('close', () => {
            visit.closed = true;
          });
          context.on('request', (request) => {
            if (request.isNavigationRequest())
              visit.pages.push(new URL(request.url()).searchParams.get('mode') ?? '');
          });
          return context;
        });
      });

      afterAll(async () => {
        await browser?.close();
        server.closeAllConnections();
        server.close();
        if (folder) await rm(folder, { recursive: true, force: true });
      });

      const scene = (key: string) => {
        const [sample] = defineScenes({
          scenes: [{ key, title: key, surface: 'app', view: 'Fixture', props: {} }],
        }).scenes;
        if (!sample) throw new Error('Missing fixture scene');
        return sample;
      };

      async function runFor(name: string): Promise<Run> {
        const out = join(folder, name);
        await mkdir(out);
        return {
          looks: [themes.neutral],
          frames: FRAME_SIZES,
          product: 'neutral',
          locales: ['en'],
          first: 'en',
          intl: new Set(),
          urls: { app: origin, admin: origin },
          commit: name,
          out,
          photosOnly: true,
        };
      }

      const url = (key: string, mode: string) =>
        sceneUrl(origin, key, { theme: 'neutral', mode, locale: 'en' });
      const signal = () => new AbortController().signal;

      async function fullLoads(key: string, name: string) {
        const run = await runFor(name);
        const sample = scene(key);
        return renderScene(browser, run.frames[sample.frame], key, 20_000, async (page) => {
          const pictures = [];
          for (const mode of ['light', 'dark']) {
            await openScene(page, url(key, mode), 'en');
            const path = join(run.out, `${mode}.png`);
            await fullShot(page, path);
            pictures.push(await readFile(path));
          }
          return pictures;
        });
      }

      it.each(['counter', 'style'])(
        'replays %s in a fresh context when a move changes the document before failing',
        async (key) => {
          const legacy = await fullLoads(key, `${key}-legacy`);
          const out = await runFor(`${key}-candidate`);
          const onFallback = vi.fn();
          const before = visits.length;
          const result = await snapScene(browser, scene(key), { ...out, onFallback }, signal());
          expect(result.apiCalls).toBe(key === 'counter');
          expect(visits.slice(before)).toEqual([
            { pages: ['light'], closed: true },
            { pages: ['light', 'dark'], closed: true },
          ]);
          expect(onFallback).toHaveBeenCalledOnce();
          for (const [i, mode] of ['light', 'dark'].entries()) {
            const buffer = await readFile(
              join(out.out, `${key}.neutral${mode === 'dark' ? '.dark' : ''}.png`),
            );
            expect(buffer.equals(legacy[i] ?? Buffer.alloc(0)), mode).toBe(true);
          }
        },
        25_000,
      );

      it('keeps later-look request facts and opens the next scene in another context', async () => {
        // Every request is covered by the scene's inputs but the dark look's picture.
        const run = {
          ...(await runFor('request-candidate')),
          coversRequest: (_scene: unknown, url: URL) => url.pathname !== '/look.svg',
        };
        const before = visits.length;
        const result = await snapScene(browser, scene('requests'), run, signal());
        const next = await snapScene(browser, scene('fresh'), run, signal());
        expect(result).toMatchObject({ apiCalls: true, untrackedRequests: true });
        expect(next).toMatchObject({ apiCalls: true, untrackedRequests: false });
        // Each scene: its draw, then the check's fresh load of its last look.
        expect(visits.slice(before)).toEqual([
          { pages: ['light'], closed: true },
          { pages: ['dark'], closed: true },
          { pages: ['light'], closed: true },
          { pages: ['dark'], closed: true },
        ]);
      });

      it('blurs a field that autofocuses after the view first draws, on every load', async () => {
        const sample = scene('latefocus');
        const run = await runFor('latefocus');
        const active = await renderScene(
          browser,
          run.frames[sample.frame],
          sample.key,
          20_000,
          async (page) => {
            await openScene(page, url(sample.key, 'light'), 'en');
            return page.evaluate(() => document.activeElement?.tagName);
          },
        );
        expect(active).toBe('BODY');
      });

      it('keeps a focus the view takes back on purpose, quickly, and still moves in place', async () => {
        const sample = scene('refocus');
        const run = await runFor('refocus');
        const kept = await renderScene(
          browser,
          run.frames[sample.frame],
          sample.key,
          20_000,
          async (page) => {
            await openScene(page, url(sample.key, 'light'), 'en');
            const start = Date.now();
            const nothingFocused = await page.evaluate(unfocused, 1_000);
            return {
              nothingFocused,
              took: Date.now() - start,
              active: await page.evaluate(() => document.activeElement?.tagName),
            };
          },
        );
        expect(kept).toMatchObject({ nothingFocused: false, active: 'INPUT' });
        expect(kept.took).toBeLessThan(300);
        const onFallback = vi.fn();
        const before = visits.length;
        await snapScene(browser, sample, { ...run, onFallback }, signal());
        // The draw moves dark in place; its check's fresh load agrees.
        expect(visits.slice(before).map((visit) => visit.pages)).toEqual([['light'], ['dark']]);
        expect(onFallback).not.toHaveBeenCalled();
      });

      it('checks the last photographed moved look as well as the last look', async () => {
        const base = await runFor('third-candidate');
        const run = { ...base, photosOnly: false, locales: ['en', 'en-XA'] };
        const legacy = await fullLoads('third', 'third-legacy');
        const onFallback = vi.fn();
        const before = visits.length;
        await snapScene(browser, scene('third'), { ...run, onFallback }, signal());
        // The draw, the last look (contrast en-XA) and the last photographed one (dark en)
        // checked fresh; the tip on the third mount differs, so every look is drawn again.
        expect(visits.slice(before).map((visit) => visit.pages)).toEqual([
          ['light'],
          ['contrast'],
          ['dark'],
          ['light', 'light', 'dark', 'dark', 'contrast', 'contrast'],
        ]);
        expect(onFallback.mock.calls).toEqual([['scene']]);
        const picture = await readFile(join(run.out, 'third.neutral.dark.png'));
        expect(picture.equals(legacy[1] ?? Buffer.alloc(0))).toBe(true);
      }, 40_000);

      it('counts a check that fails as a disagreement within the time the draw left', async () => {
        const run = await runFor('flaky-candidate');
        let redrawAt = 0;
        const onFallback = vi.fn(() => {
          redrawAt = performance.now();
        });
        const before = visits.length;
        const start = performance.now();
        const result = await snapScene(
          browser,
          scene('flaky'),
          { ...run, onFallback, sceneTimeout: 6_000 },
          signal(),
        );
        // The draw and its check share the scene timeout; then the redraw starts.
        expect(redrawAt - start).toBeLessThan(6_500);
        expect(result.screenshots).toHaveProperty('neutral.dark');
        expect(onFallback.mock.calls).toEqual([['scene']]);
        // The check's context (the second) is closed, like the draw's and the redraw's.
        expect(visits.slice(before).map((visit) => visit.closed)).toEqual([true, true, true]);
        expect(visits.slice(before).map((visit) => visit.pages)).toEqual([
          ['light'],
          ['dark'],
          ['light', 'dark'],
        ]);
      }, 30_000);

      it('catches module state a later mount shows, and draws the scene again fresh', async () => {
        const legacy = await fullLoads('remount', 'remount-legacy');
        const run = await runFor('remount-candidate');
        const onFallback = vi.fn();
        const before = visits.length;
        await snapScene(browser, scene('remount'), { ...run, onFallback }, signal());
        expect(visits.slice(before)).toEqual([
          { pages: ['light'], closed: true },
          { pages: ['dark'], closed: true },
          { pages: ['light', 'dark'], closed: true },
        ]);
        expect(onFallback.mock.calls).toEqual([['scene']]);
        for (const [i, mode] of ['light', 'dark'].entries()) {
          const name = `remount.neutral${mode === 'dark' ? '.dark' : ''}.png`;
          const picture = await readFile(join(run.out, name));
          expect(picture.equals(legacy[i] ?? Buffer.alloc(0)), mode).toBe(true);
        }
      });

      it('reloads an unverified view even when it acknowledges each look', async () => {
        const legacy = await fullLoads('module', 'module-legacy');
        const run = await runFor('module-candidate');
        const before = visits.length;
        await snapScene(browser, scene('module'), run, signal());
        expect(visits.slice(before)).toEqual([{ pages: ['light', 'dark'], closed: true }]);
        const picture = await readFile(join(run.out, 'module.neutral.dark.png'));
        expect(picture.equals(legacy[1] ?? Buffer.alloc(0))).toBe(true);
      });

      it.each([5_000, 150])(
        'keeps the cold lazy image and its late-media finding equal (first allowance %i ms)',
        async (firstWait) => {
          const run = await runFor(`media-candidate-${firstWait}`);
          const sample = scene('media');
          const draw = (inPlace: boolean) =>
            renderScene(browser, run.frames[sample.frame], sample.key, 20_000, async (page) => {
              const fallback = vi.fn();
              const show = inPlace
                ? sceneLookLoader(page, fallback)
                : openScene.bind(undefined, page);
              // 5 s: ready well in time, but slower than half the later allowance. 150 ms: late.
              const firstLate = await show(url(sample.key, 'light'), 'en', firstWait);
              expect(firstLate).toBe(firstWait === 150);
              const late = await show(url(sample.key, 'dark'), 'en', 150);
              expect(fallback).toHaveBeenCalledTimes(inPlace ? 1 : 0);
              const path = join(run.out, inPlace ? 'candidate.png' : 'legacy.png');
              await fullShot(page, path);
              return { late, picture: await readFile(path) };
            });
          const before = navigations.length;
          imageRequests = 0;
          const legacy = await draw(false);
          const candidate = await draw(true);
          expect(legacy.late).toBe(true);
          expect(candidate.late).toBe(legacy.late);
          expect(candidate.picture.equals(legacy.picture)).toBe(true);
          expect(navigations.slice(before)).toEqual(['media', 'media', 'media', 'media']);
        },
        25_000,
      );

      it('moves a later look in place after a brief image wait, with equal pictures and findings', async () => {
        const run = await runFor('quick-candidate');
        const sample = scene('quick');
        const draw = (inPlace: boolean) =>
          renderScene(browser, run.frames[sample.frame], sample.key, 20_000, async (page) => {
            const fallback = vi.fn();
            const show = inPlace
              ? sceneLookLoader(page, fallback)
              : openScene.bind(undefined, page);
            const firstLate = await show(url(sample.key, 'light'), 'en', 5_000);
            const late = await show(url(sample.key, 'dark'), 'en', 5_000);
            expect(fallback).not.toHaveBeenCalled();
            const path = join(run.out, inPlace ? 'quick-candidate.png' : 'quick-legacy.png');
            await fullShot(page, path);
            const width = await page
              .locator('img')
              .evaluate((img: HTMLImageElement) => img.naturalWidth);
            return { late: [firstLate, late], width, picture: await readFile(path) };
          });
        const before = navigations.length;
        const legacy = await draw(false);
        const candidate = await draw(true);
        expect(legacy.late).toEqual([false, false]);
        expect(candidate.late).toEqual(legacy.late);
        expect(candidate.width).toBe(40);
        expect(candidate.picture.equals(legacy.picture)).toBe(true);
        expect(navigations.slice(before)).toEqual(['quick', 'quick', 'quick']);
      }, 25_000);
    },
  );
}

lookSafetyProof();
