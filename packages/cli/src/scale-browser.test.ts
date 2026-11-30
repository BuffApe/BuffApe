// The playground's app in Playwright's Chromium: a scale or mode set after a scene page has drawn
// reaches a screen drawn after it, whose stylesheets are first used then, and later changes too.
// It builds the playground's web app for development (its scene pages) once. Skipped when
// Playwright's Chromium isn't installed.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrastRatio, toNative } from '@buffcore/tokens';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { theme as playground } from '../../../apps/playground/design/theme.ts';
import { launchBrowser, openPage, openScene } from './commands/prototype/browser.ts';
import { exportWeb, runExpo, serveWeb } from './test/prototype-web.ts';

const installed = await launchBrowser().then(
  (browser) => browser.close().then(() => true),
  () => false,
);
const app = fileURLToPath(new URL('../../../apps/playground/app/', import.meta.url));
const neutral = toNative(playground); // the playground's own theme

/** Show another scene in the same page, as the app's router does: no reload. */
const go = (url: string) => {
  history.pushState(null, '', url);
  dispatchEvent(new PopStateEvent('popstate'));
};

/** The size and color the browser draws a text in. */
async function textStyle(page: Page, text: string) {
  const element = page.getByText(text, { exact: true });
  await element.waitFor();
  return element.evaluate((el) => {
    const style = getComputedStyle(el);
    return { fontSize: Number.parseFloat(style.fontSize), color: style.color };
  });
}

/** A token's color as the browser writes it (`rgb(…)`). */
const rgb = (page: Page, color: string) =>
  page.evaluate((c) => {
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = c;
    const drawnColor = getComputedStyle(probe).color;
    probe.remove();
    return drawnColor;
  }, color);

describe.skipIf(!installed)('a person’s scale and mode in the playground’s app', () => {
  let dir: string;
  let server: Awaited<ReturnType<typeof serveWeb>>;
  let base: string;
  let browser: Browser;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ape-scale-'));
    await exportWeb(app, dir);
    server = await serveWeb(dir);
    base = server.url;
    browser = await launchBrowser();
  }, 300_000);
  afterAll(async () => {
    await browser?.close();
    server?.close();
    await rm(dir, { recursive: true, force: true });
  }, 60_000); // closing a browser can take a while on a busy machine

  it('a screen drawn after the scale is set is at that scale, and follows when it changes', async () => {
    const page = await openPage(browser, { width: 390, height: 844 });
    // The scene page sets the scale once the sign-in scene has drawn, as a product does once
    // the person is known; Notes' text styles are first used after that.
    await openScene(page, `${base}/_scene?key=sign-in&scale=1.3`, 'en');
    await page.evaluate(go, '/_scene?key=notes-empty&scale=1.3');
    const heading = neutral.light.fontSize['font-size-heading-3'];
    const body = neutral.light.fontSize['font-size-body'];
    expect((await textStyle(page, 'Your notes')).fontSize).toBeCloseTo(heading * 1.3);
    expect(
      (await textStyle(page, 'No notes yet. Write your first one above.')).fontSize,
    ).toBeCloseTo(body * 1.3);

    await page.evaluate(go, '/_scene?key=notes-empty&scale=1');
    await expect.poll(async () => (await textStyle(page, 'Your notes')).fontSize).toBe(heading);
    await page.context().close();
  }, 120_000);

  it('a screen drawn after the mode changes is in that mode', async () => {
    const page = await openPage(browser, { width: 390, height: 844 });
    await openScene(page, `${base}/_scene?key=sign-in&mode=dark`, 'en');
    await page.evaluate(go, '/_scene?key=notes-empty&mode=dark');
    expect((await textStyle(page, 'Your notes')).color).toBe(
      await rgb(page, neutral.dark.color['text-strong']),
    );
    await page.context().close();

    const surfaces = [];
    const expected = [];
    for (const mode of ['light', 'dark'] as const) {
      const home = await openPage(browser, { width: 390, height: 844 });
      try {
        await openScene(home, `${base}/prototype?state=empty&mode=${mode}`, 'en');
        const canvas = home.getByTestId('prototype-app');
        const toolbar = home.getByRole('button', { name: 'States and journeys' }).locator('..');
        surfaces.push({
          mode,
          canvas: await canvas.evaluate((el) => getComputedStyle(el).backgroundColor),
          toolbar: await toolbar.evaluate((el) => getComputedStyle(el).backgroundColor),
        });
        expected.push({
          mode,
          canvas: await rgb(home, neutral[mode].color['surface-canvas']),
          toolbar: await rgb(home, neutral[mode].color['surface-panel']),
        });
      } finally {
        await home.context().close();
      }
    }
    expect(surfaces).toEqual(expected);
  }, 120_000);
});

/** The ink and the closest opaque surface the text is drawn on. */
async function inkPair(page: Page, label: string) {
  return page.getByText(label, { exact: true }).evaluate((el) => {
    const hex = (color: string) =>
      `#${color
        .match(/\d+/g)
        ?.map((n) => Number(n).toString(16).padStart(2, '0'))
        .join('')}`;
    for (let surface: Element | null = el; surface; surface = surface.parentElement) {
      const background = getComputedStyle(surface).backgroundColor;
      if (background.startsWith('rgb('))
        return [hex(getComputedStyle(el).color), hex(background)] as const;
    }
    throw new Error('Expected an opaque surface');
  });
}

describe.skipIf(!installed)('scene colors in Playwright’s Chromium', () => {
  let dir: string;
  let entry: string;
  let browser: Browser;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ape-ink-'));
    entry = join(dir, 'ink.js');
    await runExpo(app, [
      'export:embed',
      '--platform',
      'web',
      '--dev',
      'true',
      '--entry-file',
      'src/test/theme-browser.tsx',
      '--bundle-output',
      entry,
    ]);
    browser = await launchBrowser();
  }, 120_000);
  afterAll(async () => {
    await browser?.close();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  const pairs = {
    light: {
      Save: ['#141414', '#f6cc52'],
      Undo: ['#ffffff', '#1f2123'],
      Done: ['#ffffff', '#047e39'],
      Summary: ['#141414', '#ffffff'],
      Details: ['#232323', '#ffffff'],
    },
    dark: {
      Save: ['#141414', '#e9bd45'],
      Undo: ['#141414', '#f3f4f6'],
      Done: ['#f3f4f6', '#235732'],
      Summary: ['#f3f4f6', '#121416'],
      Details: ['#f3f4f6', '#121416'],
    },
  } as const;

  it.each(['dark', 'light'] as const)('draws %s ink with either browser scheme', async (mode) => {
    const opposite = mode === 'dark' ? 'light' : 'dark';
    async function draw(colorScheme: 'light' | 'dark') {
      const page = await openPage(browser, { width: 390, height: 844 }, 10_000);
      try {
        await page.emulateMedia({ colorScheme });
        await page.route('http://scene.test/**', (route) =>
          route.request().url().endsWith('/ink.js')
            ? route.fulfill({ path: entry, contentType: 'text/javascript' })
            : route.fulfill({
                contentType: 'text/html',
                body: '<div id="root"></div><script src="/ink.js"></script>',
              }),
        );
        await openScene(page, `http://scene.test/_scene?mode=${mode}`, 'en');
        expect(
          await page.getByTestId('shadow').evaluate((el) => getComputedStyle(el).boxShadow),
        ).toContain('0.2');
        return await Promise.all(Object.keys(pairs[mode]).map((label) => inkPair(page, label)));
      } finally {
        await page.context().close();
      }
    }

    const mismatched = await draw(opposite);
    expect(mismatched).toEqual(await draw(mode));
    expect(mismatched).toEqual(Object.values(pairs[mode]));
    for (const [ink, surface] of mismatched)
      expect(contrastRatio(ink, surface)).toBeGreaterThanOrEqual(4.5);
  });
});
