import { mkdir } from 'node:fs/promises';
import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../../packages/cli/src/commands/prototype/readable.ts';
import { states } from './seeds.ts';
import en from './words.en.ts';
import es from './words.es.ts';

const base = process.env.FU43_BROWSER_URL ?? '';
const reviewDir = 'apps/playground/prototype/snapshots/fu43d-review-dc97992e';
it.skipIf(!base).each(['en', 'es'])(
  '%s: setup cannot assign; keyboard and touch recheck preserve choice',
  async (locale) => {
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 1100 },
        hasTouch: true,
      });
      const words = locale === 'es' ? es : en;
      const requests: string[] = [];
      page.on('request', (r) => {
        if (!['GET', 'HEAD'].includes(r.method())) requests.push(r.url());
      });
      const button = (key: keyof typeof en) =>
        page.getByRole('button', { name: words[key], exact: true });
      await page.goto(
        sceneUrl(base, '0811-fu43d-missing-phone', { theme: 'playground', mode: 'light', locale }),
      );
      await page.locator('main h1').waitFor();
      await button('fu43.report').focus();
      await page.keyboard.press('Enter');
      expect(await page.locator('[data-guidance]').textContent()).toBe(words['fu43.desktopBody']);
      expect(await page.locator('[data-desktop]').textContent()).toBe(words['fu43.desktop']);
      await button('fu43.native').tap();
      expect(await page.locator('[data-admin-step]').textContent()).toBe(words['fu43.nativeStep']);
      expect(await button('fu43.assign').isDisabled()).toBe(true);
      await button('fu43.wsl').tap();
      expect(await page.locator('[data-guidance]').textContent()).toBe(words['fu43.wslBody']);
      expect(await button('fu43.assign').isDisabled()).toBe(true);
      await button('fu43.recheck').tap();
      expect(await button('fu43.recheck').isDisabled()).toBe(true);
      expect(await button('fu43.assign').isDisabled()).toBe(true);
      await button('fu43.failure').tap();
      expect(await page.locator('[data-check]').textContent()).toBe(words['fu43.failed']);
      expect(await page.locator('[data-saved]').textContent()).toBe(words['fu43.saved']);
      expect(await button('fu43.assign').isDisabled()).toBe(true);
      await button('fu43.recheck').tap();
      await button('fu43.success').tap();
      expect(await button('fu43.assign').isDisabled()).toBe(false);
      await button('fu43.assign').focus();
      await page.keyboard.press('Enter');
      expect(await page.locator('[data-check]').textContent()).toBe(words['fu43.assigned']);
      await button('fu43.native').tap();
      expect(await button('fu43.assign').isDisabled()).toBe(true);
      expect(await page.locator('[data-admin-step]').textContent()).toBe(words['fu43.nativeStep']);
      for (const key of ['native', 'wsl'] as const) {
        await button(`fu43.play.${key}`).tap();
        const steps = key === 'native' ? 5 : 4;
        for (let i = 0; i < steps; i++) await button('fu43.next').tap();
        expect(await page.locator('[data-check]').textContent()).toBe(words['fu43.assigned']);
        expect(await button('fu43.next').count()).toBe(0);
      }
      expect(requests).toEqual([]);
      expect(await page.locator('main input, main a, main form').count()).toBe(0);
    } finally {
      await browser.close();
    }
  },
  60_000,
);

it.skipIf(!base).each(['en', 'es', 'en-XA', 'ar-XB'])(
  '%s: all states fit, read and retain 44 px targets',
  async (locale) => {
    const browser = await launchBrowser();
    let controls = 0;
    try {
      await mkdir(reviewDir, { recursive: true });
      for (const width of [390, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 1100 } });
        for (const mode of ['light', 'dark'] as const)
          for (const state of states) {
            await page.goto(
              sceneUrl(base, `0811-fu43d-${state}-admin`, { theme: 'playground', mode, locale }),
            );
            await page.locator('main h1').waitFor();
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
            const boxes = await page
              .locator('main h1, main h2, main p, [data-desktop], [data-route], main button')
              .evaluateAll((els) =>
                els.map((el) => {
                  const r = el.getBoundingClientRect();
                  return { x: r.x, y: r.y, right: r.right, bottom: r.bottom };
                }),
              );
            for (const [i, a] of boxes.entries())
              for (const b of boxes.slice(i + 1))
                expect(a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y).toBe(
                  true,
                );
            await page.screenshot({
              path: `${reviewDir}/fu43-review-${locale}-${state}-${mode}-${width}.png`,
              fullPage: true,
            });
          }
        await page.close();
      }
      console.info(`${locale}: 28 pages, ${controls} controls measured`);
    } finally {
      await browser.close();
    }
  },
  180_000,
);
