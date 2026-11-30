// Every scene's shot is the whole page, not the first screen, in Playwright's Chromium against
// a small scene page served here; skipped when Playwright's Chromium isn't installed.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineScenes } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { launchBrowser, openPage } from './commands/prototype/browser.ts';
import { fullShot, MAX_SHOT_HEIGHT } from './commands/prototype/full-shot.ts';
import { takeSnapshot } from './commands/prototype/snapshot.ts';

const installed = await launchBrowser().then(
  (browser) => browser.close().then(() => true),
  () => false,
);

/**
 * A page `height` pixels tall; what is drawn at its foot is `foot`. A framed page is like an app
 * screen's frame: the document is as tall as the window and a scroller inside holds the content.
 */
const page = ([height, foot, framed]: Scene, locale: string) => {
  const content = `<p style="margin:0;height:${height - 40}px">Top of the page</p>
  <p style="margin:0;height:40px;background:${foot}">The foot</p>`;
  const body = framed
    ? `<div style="height:100vh;display:flex;flex-direction:column;overflow:hidden">
  <div style="height:60px">Bar</div><main style="flex:1;overflow-y:auto">${content}</main></div>`
    : content;
  return `<!doctype html><html lang="${locale}"><body style="margin:0"><div id="root">${body}</div></body></html>`;
};

type Scene = [height: number, foot: string, framed?: boolean];

/** Each scene's page: its height, foot color, and whether a scroller inside holds it. */
const pages: Record<string, Scene> = {
  short: [400, '#000'],
  tall: [2000, '#000'],
  huge: [MAX_SHOT_HEIGHT + 1000, '#000'],
  'foot-red': [2000, '#f00'],
  'foot-blue': [2000, '#00f'],
  'twin-a': [400, '#0a0'],
  'twin-b': [400, '#0a0'],
  framed: [3000, '#000', true],
  'framed-huge': [12_000, '#000', true],
  'framed-red': [2000, '#f00', true],
  'framed-blue': [2000, '#00f', true],
};

describe.skipIf(!installed)('the shot of a scene in Playwright’s Chromium', () => {
  let server: Server;
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ape-fullpage-'));
    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const scene = pages[url.searchParams.get('key') ?? ''] ?? [400, '#000'];
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(page(scene, url.searchParams.get('locale') ?? 'en'));
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  });
  afterAll(async () => {
    server?.close();
    await rm(dir, { recursive: true, force: true });
  });

  const snap = async (keys: string[], commit: string) => {
    const { port } = server.address() as AddressInfo;
    const url = `http://127.0.0.1:${port}`;
    const report = await takeSnapshot({
      scenes: defineScenes({
        scenes: keys.map((key) => ({ key, title: key, surface: 'app', view: 'V', props: {} })),
        // One theme of its own: each look costs a page load.
        theme: { ...themes.neutral, key: 'solo' },
      }),
      locales: ['en'],
      urls: { app: url, admin: url },
      commit,
      dir,
      root: dir,
      dirty: () => false,
    });
    const shot = (key: string) =>
      readFile(join(dir, report.scenes.find((s) => s.key === key)?.screenshots.solo ?? ''));
    return { report, shot };
  };
  /** A PNG's pixel height: four bytes after its width, in the header. */
  const heightOf = (png: Buffer) => png.readUInt32BE(20);

  it('is as tall as the page, cut at the cap with a note, and a short page keeps the frame’s height', async () => {
    const { report, shot } = await snap(['short', 'tall', 'huge'], 'tall');
    const frame = 844;
    expect(heightOf(await shot('short'))).toBe(frame);
    expect(heightOf(await shot('tall'))).toBe(2000);
    expect(heightOf(await shot('huge'))).toBe(MAX_SHOT_HEIGHT);
    const cut = (key: string) => report.scenes.find((s) => s.key === key)?.cut;
    expect(cut('huge')).toContain('solo');
    expect(cut('tall')).toBeUndefined();
    expect(cut('short')).toBeUndefined();
    // A note is not a failure.
    expect(report.problems.filter((p) => p.check === 'render' || p.check === 'identical')).toEqual(
      [],
    );
    const checks = (key: string) =>
      new Set(report.problems.filter((p) => p.scene === key).map((p) => p.check));
    expect([...checks('huge')].every((check) => checks('tall').has(check))).toBe(true);
  }, 180_000);

  it('shows what differs below the first screen, and lists only scenes that look alike', async () => {
    const { report, shot } = await snap(['foot-red', 'foot-blue', 'twin-a', 'twin-b'], 'feet');
    expect((await shot('foot-red')).equals(await shot('foot-blue'))).toBe(false);
    const alike = report.problems.filter((p) => p.check === 'identical');
    expect(alike.length).toBeGreaterThan(0);
    for (const problem of alike) expect(problem.detail).toContain('twin-a, twin-b');
    expect(alike.some((p) => p.detail.includes('foot-'))).toBe(false);
  }, 180_000);

  describe('a scroller inside a fixed-height page, as an app screen’s frame has', () => {
    it('is shown whole: the shot is as tall as its content plus the chrome, cut at the cap with a note', async () => {
      const { report, shot } = await snap(['short', 'framed', 'framed-huge'], 'framed');
      // The 60 px bar is the chrome: the window grows by what the scroller holds beyond it.
      expect(heightOf(await shot('framed'))).toBe(3060);
      expect(heightOf(await shot('framed-huge'))).toBe(MAX_SHOT_HEIGHT);
      // A page with no scroller is unchanged.
      expect(heightOf(await shot('short'))).toBe(844);
      const cut = (key: string) => report.scenes.find((s) => s.key === key)?.cut;
      expect(cut('framed-huge')).toContain('solo');
      expect(cut('framed')).toBeUndefined();
      expect(cut('short')).toBeUndefined();
      expect(report.problems.filter((p) => p.check === 'render')).toEqual([]);
    }, 180_000);

    it('shows what differs only below the scroller’s fold', async () => {
      const { report, shot } = await snap(['framed-red', 'framed-blue'], 'framed-feet');
      expect((await shot('framed-red')).equals(await shot('framed-blue'))).toBe(false);
      expect(report.problems.filter((p) => p.check === 'identical')).toEqual([]);
    }, 180_000);

    /** One scene page opened at the phone's size. */
    const opened = async (key: string) => {
      const { port } = server.address() as AddressInfo;
      const browser = await launchBrowser();
      const open = await openPage(browser, { width: 390, height: 844 });
      await open.goto(`http://127.0.0.1:${port}/_scene?key=${key}&locale=en`);
      return { browser, open };
    };

    it('puts the window back as it was, also when the shot fails', async () => {
      const { browser, open } = await opened('framed');
      try {
        expect(await fullShot(open, join(dir, 'restored.png'))).toBe(false);
        expect(open.viewportSize()).toEqual({ width: 390, height: 844 });
        // The window is as tall as the content while the shot is taken, and the shot fails.
        let during: { width: number; height: number } | null = null;
        const failing = vi.spyOn(open, 'screenshot').mockImplementation(async () => {
          during = open.viewportSize();
          throw new Error('no shot');
        });
        await expect(fullShot(open, join(dir, 'failed.png'))).rejects.toThrow('no shot');
        failing.mockRestore();
        expect(during).toEqual({ width: 390, height: 3060 });
        expect(open.viewportSize()).toEqual({ width: 390, height: 844 });
      } finally {
        await browser.close();
      }
    }, 60_000);

    it('leaves the window alone on a page with no scroller', async () => {
      const { browser, open } = await opened('short');
      try {
        const resized = vi.spyOn(open, 'setViewportSize');
        await fullShot(open, join(dir, 'short.png'));
        expect(resized).not.toHaveBeenCalled();
      } finally {
        await browser.close();
      }
    }, 60_000);
  });
});
