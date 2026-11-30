import { mkdir } from 'node:fs/promises';
import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../../packages/cli/src/commands/prototype/readable.ts';
import { files } from './store.ts';
import en from './words.en.ts';
import es from './words.es.ts';

const base = process.env.FU42_BROWSER_URL ?? '';
const reviewDir = 'apps/playground/prototype/snapshots/fa77ae9e';
it.skipIf(!base).each(['en', 'es'])(
  '%s: keyboard and touch preview only the sample files and replay',
  async (locale) => {
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 1100 },
        hasTouch: true,
      });
      const words = locale === 'es' ? es : en;
      const mutations: string[] = [];
      page.on('request', (r) => {
        if (!['GET', 'HEAD'].includes(r.method())) mutations.push(r.url());
      });
      await page.goto(
        sceneUrl(base, '0811-fu42d-warning-phone', { theme: 'playground', mode: 'light', locale }),
      );
      await page.locator('main h1').waitFor();
      const button = (key: keyof typeof en) =>
        page.getByRole('button', { name: words[key], exact: true });
      await button('fu42.action').focus();
      await page.keyboard.press('Enter');
      expect(await page.locator('main h2').textContent()).toBe(words['fu42.review']);
      expect(await page.locator('main code').allTextContents()).toEqual([...files]);
      await button('fu42.back').tap();
      expect(await page.locator('[data-card]').count()).toBe(1);
      await button('fu42.play').tap();
      await button('fu42.next').tap();
      expect(await page.locator('main h2').textContent()).toBe(words['fu42.review']);
      await button('fu42.next').tap();
      expect(await page.locator('[data-card]').count()).toBe(1);
      expect(await button('fu42.next').count()).toBe(0);
      expect(mutations).toEqual([]);
    } finally {
      await browser.close();
    }
  },
  60_000,
);
it.skipIf(!base).each(['en', 'es', 'en-XA', 'ar-XB'])(
  '%s: title, paths, explanation and action never intersect',
  async (locale) => {
    const browser = await launchBrowser();
    let controls = 0;
    try {
      await mkdir(reviewDir, { recursive: true });
      for (const width of [390, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 1100 } });
        for (const mode of ['light', 'dark'] as const) {
          for (const state of ['warning', 'review']) {
            await page.goto(
              sceneUrl(base, `0811-fu42d-${state}-admin`, { theme: 'playground', mode, locale }),
            );
            await page.locator('main h1').waitFor();
            expect(await page.locator('main code').allTextContents()).toEqual([...files]);
            if (state === 'warning') {
              const boxes = await page
                .locator('[data-title], [data-files], [data-explanation], [data-action]')
                .evaluateAll((els) =>
                  els.map((el) => {
                    const r = el.getBoundingClientRect();
                    return { x: r.x, y: r.y, right: r.right, bottom: r.bottom };
                  }),
                );
              expect(boxes).toHaveLength(4);
              for (const [i, a] of boxes.entries())
                for (const b of boxes.slice(i + 1))
                  expect(
                    a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y,
                  ).toBe(true);
              const content = await page.locator('[data-content]').boundingBox();
              const action = await page.locator('[data-action]').boundingBox();
              if (!content || !action) throw new Error('Missing warning bounds');
              if (width === 390)
                expect(action.y).toBeGreaterThanOrEqual(content.y + content.height);
              else expect(Math.abs(action.y - content.y)).toBeLessThan(1);
            }
            for (const control of await page.locator('button').all()) {
              await control.scrollIntoViewIfNeeded();
              expect(await unreadableText(page)).toEqual([]);
              const box = await control.boundingBox();
              if (!box) throw new Error('Missing control bounds');
              expect(box.width).toBeGreaterThanOrEqual(44);
              expect(box.height).toBeGreaterThanOrEqual(44);
              expect(box.x).toBeGreaterThanOrEqual(0);
              expect(box.x + box.width).toBeLessThanOrEqual(width);
              controls++;
            }
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            expect(
              await page
                .locator('main code')
                .evaluateAll((els) =>
                  els.every(
                    (el) =>
                      el.scrollWidth <= el.clientWidth ||
                      el.getBoundingClientRect().width <= innerWidth,
                  ),
                ),
            ).toBe(true);
            if (locale === 'en' || locale === 'es')
              await page.screenshot({
                path: `${reviewDir}/fu42-review-${locale}-${state}-${mode}-${width}.png`,
                fullPage: true,
              });
          }
        }
        await page.close();
      }
      console.info(`${locale}: 8 pages, ${controls} controls measured`);
    } finally {
      await browser.close();
    }
  },
  120_000,
);
