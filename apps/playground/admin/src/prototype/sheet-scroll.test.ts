// The saved SH14d scenes in real Chromium: jsdom cannot measure overflow or drive Tab.
import { fileURLToPath } from 'node:url';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  launchBrowser,
  openPage,
  openScene,
} from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import { serveStaticExport } from './sheet-scroll-fixtures.ts';

type Browser = Awaited<ReturnType<typeof launchBrowser>>;
type Page = Awaited<ReturnType<typeof openPage>>;
let server: ViteDevServer;
let browser: Browser;
let base: string;

beforeAll(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('../..', import.meta.url)),
    envFile: false,
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  });
  await server.listen();
  base = server.resolvedUrls?.local[0] ?? '';
  browser = await launchBrowser();
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
}, 60_000);

async function scene(page: Page, key: string) {
  page.on('pageerror', (error) => {
    throw error;
  });
  await page.goto(`${base}_scene?key=${key}&locale=en&mode=light`);
  await page.getByRole('dialog').waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running'),
  );
}

async function visibleActions(page: Page) {
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('Expected a fixed test viewport');
  for (const target of [
    page.getByRole('heading', { name: 'Review the details' }),
    page.getByRole('button', { name: 'Decline' }),
    page.getByRole('button', { name: 'Approve' }),
  ]) {
    const box = await target.boundingBox();
    if (!box) throw new Error('Expected a visible heading or action');
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  }
}

describe('Sheet scrolling scenes', () => {
  describe('Saved frame', () => {
    let page: Page;

    // The first visit compiles the viewer and its iframe in Vite. The cold setup took 4.49 s alone.
    beforeAll(async () => {
      page = await openPage(browser, { width: 1440, height: 900 });
      await page.goto(`${base}_scene?key=sheet-long-narrow&locale=es&mode=dark`);
      await page
        .frameLocator('iframe')
        .getByRole('dialog', { name: 'Revisa los detalles' })
        .waitFor();
    }, 120_000);

    afterAll(async () => {
      await page?.context().close();
    });

    it('draws the saved 800px frame in the viewer language and mode', async () => {
      const frame = page.frameLocator('iframe');
      expect(await page.locator('iframe').evaluate((el) => el.getBoundingClientRect().width)).toBe(
        800,
      );
      expect(
        await frame.locator('html').evaluate((el) => ({
          width: innerWidth,
          locale: el.getAttribute('lang'),
          mode: el.getAttribute('data-mode'),
        })),
      ).toEqual({ width: 800, locale: 'es', mode: 'dark' });
    }, 120_000);
  });

  it('loads the admin iframe from the exported scene pathname', async () => {
    const page = await openPage(browser, { width: 1440, height: 900 }, 10_000);
    try {
      await serveStaticExport(page, base);
      await page.goto(`${base}prototype/_scene/?key=sheet-long-narrow&locale=es&mode=dark`);
      const frame = page.frameLocator('iframe');
      await frame.getByRole('dialog', { name: 'Revisa los detalles' }).waitFor();
      expect(await page.locator('iframe').getAttribute('src')).toBe(
        '/prototype/_scene/?key=sheet-long-phone&locale=es&mode=dark',
      );
    } finally {
      await page.context().close();
    }
  }, 120_000);

  it('adds and removes the body tab stop when the viewport changes overflow', async () => {
    const page = await openPage(browser, { width: 800, height: 844 });
    try {
      await scene(page, 'sheet-short');
      const body = sheetBody(page);
      await expect.poll(() => body.getAttribute('tabindex')).toBe('-1');
      await page.setViewportSize({ width: 800, height: 180 });
      await expect.poll(() => body.getAttribute('tabindex')).toBe('0');
      await page.setViewportSize({ width: 800, height: 844 });
      await expect.poll(() => body.getAttribute('tabindex')).toBe('-1');
    } finally {
      await page.context().close();
    }
  }, 120_000);

  for (const width of [390, 800]) {
    it.each([
      ['light', 'en', 'ltr'],
      ['dark', 'en', 'ltr'],
      ['contrast', 'en', 'ltr'],
      ['light', 'ar-XB', 'rtl'],
      ['dark', 'ar-XB', 'rtl'],
      ['contrast', 'ar-XB', 'rtl'],
    ])(
      `shows scroll dividers without layout jumps at ${width}px in %s/%s`,
      async (mode, locale, dir) => {
        const page = await openPage(browser, { width, height: 844 });
        try {
          await openScene(
            page,
            `${base}_scene?key=sheet-long-phone&locale=${locale}&mode=${mode}`,
            locale,
          );
          const body = sheetBody(page);
          const footer = 'inset 0 calc(-1 * var(--border-width-hairline)) 0 var(--border-hairline)';
          await expect.poll(() => body.evaluate((el) => el.style.boxShadow)).toBe(footer);
          expect(await body.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none');
          expect(await page.locator('html').getAttribute('dir')).toBe(dir);
          const before = await body.boundingBox();
          await body.evaluate((el) => {
            el.scrollTop = 100;
          });
          await expect
            .poll(() => body.evaluate((el) => el.style.boxShadow))
            .toContain('inset 0 var(--border-width-hairline)');
          expect(await body.boundingBox()).toEqual(before);
          await body.evaluate((el) => {
            el.scrollTop = el.scrollHeight;
          });
          await expect.poll(() => body.evaluate((el) => el.style.boxShadow)).toContain(footer);
          await body.evaluate((el) => {
            el.scrollTop = 0;
          });
          await expect.poll(() => body.evaluate((el) => el.style.boxShadow)).toBe(footer);
        } finally {
          await page.context().close();
        }
      },
      120_000,
    );

    it(`leaves room for New Set's full-width focus ring at ${width}px`, async () => {
      const page = await openPage(browser, { width, height: 844 });
      try {
        await scene(page, 'content-sets-new');
        const field = page.getByRole('dialog').getByRole('textbox');
        await field.focus();
        const bounds = await field.evaluate((el) => {
          const field = el.getBoundingClientRect();
          const body = el.closest('[role="dialog"]')?.children[1]?.getBoundingClientRect();
          if (!body) throw new Error('Expected a scroll region');
          const ring = Number.parseFloat(
            getComputedStyle(el).getPropertyValue('--focus-ring-width'),
          );
          return { start: field.x - ring - body.x, end: body.right - field.right - ring };
        });
        expect(bounds.start).toBeGreaterThanOrEqual(0);
        expect(bounds.end).toBeGreaterThanOrEqual(0);
        const before = await boxes(page);
        await restoreOldBody(page);
        expect(await boxes(page)).toEqual(before);
      } finally {
        await page.context().close();
      }
    }, 120_000);

    it(`keeps title and actions in view at ${width}px; scrolls with keys and tabs to the footer`, async () => {
      const page = await openPage(browser, { width, height: 844 });
      try {
        await scene(page, 'sheet-long-phone');
        const body = sheetBody(page);
        expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
        await visibleActions(page);
        await page.getByRole('button', { name: 'Close', exact: true }).focus();
        await page.keyboard.press('Tab');
        expect(await body.evaluate((el) => el === document.activeElement)).toBe(true);
        await page.keyboard.press('PageDown');
        await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        await page.keyboard.press('Tab');
        expect(
          await page.getByRole('textbox').evaluate((el) => el === document.activeElement),
        ).toBe(true);
        await page.keyboard.press('Tab');
        expect(
          await page
            .getByRole('button', { name: 'Decline' })
            .evaluate((el) => el === document.activeElement),
        ).toBe(true);
        await page.keyboard.press('Tab');
        expect(
          await page
            .getByRole('button', { name: 'Approve' })
            .evaluate((el) => el === document.activeElement),
        ).toBe(true);
        await visibleActions(page);
        expect(
          await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight),
        ).toBe(true);
      } finally {
        await page.context().close();
      }
    }, 120_000);

    it(`leaves a short sheet's layout unchanged at ${width}px`, async () => {
      const page = await openPage(browser, { width, height: 844 });
      try {
        await scene(page, 'sheet-short');
        expect(await sheetBody(page).evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none');
        expect(await sheetBody(page).evaluate((el) => el.scrollHeight === el.clientHeight)).toBe(
          true,
        );
        const before = await boxes(page);
        // Reproduce the pre-SH14d structure and styles with the same content and tokens.
        await restoreOldBody(page);
        expect(await boxes(page)).toEqual(before);
      } finally {
        await page.context().close();
      }
    }, 120_000);

    it(`keeps an autofocused field near the end in view at ${width}px`, async () => {
      const page = await openPage(browser, { width, height: 844 });
      try {
        await openScene(page, `${base}_scene?key=sheet-focus-end&locale=en&mode=light`, 'en');
        const field = page.getByRole('textbox', { name: 'Your note' });
        expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);
        expect(await field.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none');
        expect(await sheetBody(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        const box = await field.boundingBox();
        const body = await sheetBody(page).boundingBox();
        if (!box || !body) throw new Error('Expected the focused field and body');
        expect(box.y).toBeGreaterThanOrEqual(body.y);
        expect(box.y + box.height).toBeLessThanOrEqual(body.y + body.height);
        await visibleActions(page);
        await page.keyboard.press('Tab');
        expect(
          await page
            .getByRole('button', { name: 'Decline' })
            .evaluate((el) => el === document.activeElement),
        ).toBe(true);
      } finally {
        await page.context().close();
      }
    }, 120_000);
  }
});

async function restoreOldBody(page: Page) {
  await page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const body = dialog?.children[1];
    if (!dialog || !(body instanceof HTMLElement)) throw new Error('Expected the short sheet');
    dialog.style.maxHeight = '';
    (dialog.firstElementChild as HTMLElement).style.flexShrink = '';
    (dialog.lastElementChild as HTMLElement).style.flexShrink = '';
    const content = body.firstElementChild;
    if (!content) throw new Error('Expected sheet content');
    body.replaceWith(...content.childNodes);
  });
}

async function boxes(page: Page) {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll('[role="dialog"], h2, p, button, input, select, label'),
      (el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return { x, y, width, height };
      },
    ),
  );
}

function sheetBody(page: Page) {
  return page.getByRole('dialog').locator(':scope > :nth-child(2)');
}
