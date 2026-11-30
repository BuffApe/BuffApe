import { mkdir } from 'node:fs/promises';
import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../../packages/cli/src/commands/prototype/readable.ts';
import { journeys } from './journeys.ts';
import { states } from './seeds.ts';
import en from './words.en.ts';
import es from './words.es.ts';

const base = process.env.FU40_BROWSER_URL ?? '';
const reviewDir = 'apps/playground/prototype/snapshots/fa77ae9e';
it.skipIf(!base).each(['en', 'es'])(
  '%s: keyboard and touch retry only the same operation and replay every recovery',
  async (locale) => {
    const words = locale === 'es' ? es : en;
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 1100 },
        hasTouch: true,
      });
      await page.goto(
        sceneUrl(base, '0811-fu40d-command-phone', { theme: 'playground', mode: 'light', locale }),
      );
      await page.locator('main h1').waitFor();
      const button = (key: keyof typeof en) =>
        page.getByRole('button', { name: words[key], exact: true });
      await button('fu40.retry').focus();
      await page.keyboard.press('Enter');
      expect(await page.locator('[data-status]').getAttribute('data-status')).toBe('retrying');
      expect(await page.locator('main code').textContent()).toBe('pnpm ape prototype data --json');
      expect(await page.locator('main button').count()).toBe(0);
      await button('fu40.sampleNo').tap();
      expect(await page.locator('[data-status]').getAttribute('data-status')).toBe('refused');
      await button('fu40.retry').tap();
      await button('fu40.sampleOk').tap();
      expect(await page.locator('[data-status]').getAttribute('data-status')).toBe('succeeded');
      for (const state of ['file', 'secret', 'unknown'] as const) {
        await button(`fu40.state.${state}`).tap();
        expect(await page.locator('main button').count()).toBe(1);
        expect(await page.locator('main code').textContent()).toBe(
          state === 'secret'
            ? '[redacted]'
            : state === 'file'
              ? 'design/components/Welcome.tsx'
              : 'design/welcome.md',
        );
        await button('fu40.continue').focus();
        await page.keyboard.press('Enter');
        expect(await page.locator('[data-status]').getAttribute('data-status')).toBe('skipped');
        expect(await page.locator('main').textContent()).toContain(words['fu40.skipped']);
      }
      for (const j of journeys) {
        await button(`fu40.play.${j.key}`).tap();
        for (const _step of j.steps) await button('fu40.next').tap();
        expect(await page.locator('[data-status]').getAttribute('data-status')).toBe(
          j.key === 'skip' ? 'skipped' : 'succeeded',
        );
        expect(await button('fu40.next').count()).toBe(0);
      }
    } finally {
      await browser.close();
    }
  },
  60_000,
);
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
              sceneUrl(base, `0811-fu40d-${state}-admin`, { theme: 'playground', mode, locale }),
            );
            await page.locator('main h1').waitFor();
            const status = ['retrying', 'succeeded', 'skipped'].includes(state) ? state : 'refused';
            expect(await page.locator('[data-status]').getAttribute('data-status')).toBe(status);
            const boxes = [];
            for (const control of await page.locator('button, textarea').all()) {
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
                path: `${reviewDir}/fu40-review-${state}-${mode}-${width}.png`,
                fullPage: true,
              });
          }
        }
        await page.close();
      }
      console.info(`${locale}: 32 pages, ${controls} controls measured`);
    } finally {
      await browser.close();
    }
  },
  180_000,
);
