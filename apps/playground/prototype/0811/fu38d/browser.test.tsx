import { mkdir } from 'node:fs/promises';
import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../../packages/cli/src/commands/prototype/readable.ts';
import { journeys } from './journeys.ts';
import { states } from './seeds.ts';
import en from './words.en.ts';
import es from './words.es.ts';

const base = process.env.FU38_BROWSER_URL ?? '';
const reviewDir = 'apps/playground/prototype/snapshots/fa77ae9e';
it.skipIf(!base).each(['en', 'es', 'en-XA', 'ar-XB'])(
  '%s: every saved state fits both widths and modes with readable text and usable targets',
  async (locale) => {
    const browser = await launchBrowser();
    let controls = 0;
    try {
      await mkdir(reviewDir, { recursive: true });
      for (const width of [390, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 1100 } });
        for (const mode of ['light', 'dark'] as const) {
          for (const state of states) {
            await page.goto(
              sceneUrl(base, `0811-fu38d-${state}-admin`, { theme: 'playground', mode, locale }),
            );
            await page.locator('main h1').waitFor();
            expect(await page.locator('[data-console-frame]').count()).toBe(
              state === 'ready' || state === 'viewer' ? 1 : 0,
            );
            if (state === 'loading')
              expect(await page.locator('main [aria-busy="true"]').count()).toBe(1);
            const boxes = [];
            for (const control of await page.locator('button').all()) {
              await control.scrollIntoViewIfNeeded();
              expect(await unreadableText(page)).toEqual([]);
              const box = await control.boundingBox();
              expect(box?.width).toBeGreaterThanOrEqual(44);
              expect(box?.height).toBeGreaterThanOrEqual(44);
              expect(box?.x).toBeGreaterThanOrEqual(0);
              expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
              boxes.push(
                await control.evaluate((el) => {
                  const r = el.getBoundingClientRect();
                  return {
                    x: r.x + scrollX,
                    y: r.y + scrollY,
                    end: r.right + scrollX,
                    bottom: r.bottom + scrollY,
                  };
                }),
              );
              controls++;
            }
            for (const [i, a] of boxes.entries())
              for (const b of boxes.slice(i + 1))
                expect(a.end <= b.x || b.end <= a.x || a.bottom <= b.y || b.bottom <= a.y).toBe(
                  true,
                );
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            if (locale === 'en')
              await page.screenshot({
                path: `${reviewDir}/fu38-review-${state}-${mode}-${width}.png`,
                fullPage: true,
              });
          }
        }
        await page.close();
      }
      console.info(`${locale}: 24 pages, ${controls} controls measured`);
    } finally {
      await browser.close();
    }
  },
  180_000,
);

it.skipIf(!base).each(['en', 'es'])(
  '%s: keyboard, touch and replay cover missing, loading, failure, viewer and returning to app',
  async (locale) => {
    const words = locale === 'es' ? es : en;
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 1100 },
        hasTouch: true,
      });
      await page.goto(
        sceneUrl(base, '0811-fu38d-app-phone', { theme: 'playground', mode: 'light', locale }),
      );
      await page.locator('main h1').waitFor();
      const button = (key: keyof typeof en) =>
        page.getByRole('button', { name: words[key], exact: true });
      await button('fu38.screen.welcome').focus();
      await page.keyboard.press('Enter');
      await button('fu38.console').tap();
      await button('fu38.open').focus();
      await page.keyboard.press('Enter');
      expect(
        await page.getByRole('heading', { name: words['fu38.viewer'], exact: true }).count(),
      ).toBe(1);
      expect(await page.locator('[data-console-frame]').getAttribute('data-console-frame')).toBe(
        'cedar-console-overview',
      );
      await button('fu38.close').tap();
      await button('fu38.app').tap();
      expect(await page.locator('[data-app-screen]').getAttribute('data-app-screen')).toBe(
        'welcome',
      );
      await button('fu38.state.missing').tap();
      expect(await page.locator('[data-preview-status]').innerText()).toBe(
        words['fu38.status.missing'],
      );
      expect(await button('fu38.open').count()).toBe(0);
      expect(await page.locator('[data-console-frame]').count()).toBe(0);
      await button('fu38.state.loading').tap();
      await button('fu38.fail').tap();
      expect(await page.locator('[data-preview-status]').innerText()).toBe(
        words['fu38.status.unreachable'],
      );
      expect(await button('fu38.open').count()).toBe(0);
      await button('fu38.retry').focus();
      await page.keyboard.press('Enter');
      expect(await page.locator('[data-preview-status]').innerText()).toBe(
        words['fu38.status.loading'],
      );
      await button('fu38.finish').tap();
      expect(await page.locator('[data-preview-status]').innerText()).toBe(
        words['fu38.status.ready'],
      );
      for (const journey of journeys) {
        await button(`fu38.play.${journey.key}`).tap();
        for (const _ of journey.steps) await button('fu38.next').tap();
        expect(await button('fu38.next').count()).toBe(0);
        if (journey.key === 'recover') expect(await button('fu38.open').count()).toBe(1);
        else
          expect(await page.locator('[data-app-screen]').getAttribute('data-app-screen')).toBe(
            'welcome',
          );
      }
    } finally {
      await browser.close();
    }
  },
  60_000,
);
