import { mkdir } from 'node:fs/promises';
import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../../packages/cli/src/commands/prototype/readable.ts';
import { journeys } from './journeys.ts';
import { states } from './seeds.ts';
import en from './words.en.ts';
import es from './words.es.ts';

const base = process.env.FU37_BROWSER_URL ?? '';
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
              sceneUrl(base, `0811-fu37d-${state}-admin`, { theme: 'playground', mode, locale }),
            );
            await page.locator('main h1').waitFor();
            const record = page.locator('main button[aria-describedby="fu37-record-reason"]');
            expect(await record.isEnabled()).toBe(state === 'passed');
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
              for (const b of boxes.slice(i + 1)) {
                expect(a.end <= b.x || b.end <= a.x || a.bottom <= b.y || b.bottom <= a.y).toBe(
                  true,
                );
              }
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            if (locale === 'en')
              await page.screenshot({
                path: `${reviewDir}/fu37-review-${state}-${mode}-${width}.png`,
                fullPage: true,
              });
          }
        }
        await page.close();
      }
      console.info(`${locale}: 40 pages, ${controls} controls measured`);
    } finally {
      await browser.close();
    }
  },
  240_000,
);

it.skipIf(!base).each(['en', 'es'])(
  '%s: keyboard and touch exercise one run, stop, failure, retry, recording and replay',
  async (locale) => {
    const words = locale === 'es' ? es : en;
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 1100 },
        hasTouch: true,
      });
      await page.goto(
        sceneUrl(base, '0811-fu37d-idle-phone', { theme: 'playground', mode: 'light', locale }),
      );
      await page.locator('main h1').waitFor();
      const button = (key: keyof typeof en) =>
        page.getByRole('button', { name: words[key], exact: true });
      const record = button('fu37.record');
      await button('fu37.snapshot').focus();
      await page.keyboard.press('Enter');
      expect(await button('fu37.snapshot').isDisabled()).toBe(true);
      expect(await record.isDisabled()).toBe(true);
      await button('fu37.stop').tap();
      expect(await page.locator('[data-snapshot-status]').innerText()).toBe(
        words['fu37.status.stopped'],
      );
      expect(await record.isDisabled()).toBe(true);
      await button('fu37.retry').tap();
      await button('fu37.fail').tap();
      expect(await page.locator('main li').allTextContents()).toEqual([
        'notes-empty',
        'notes-long',
      ]);
      expect(await record.isDisabled()).toBe(true);
      await button('fu37.retry').tap();
      await button('fu37.finish').tap();
      expect(await record.isEnabled()).toBe(true);
      await record.tap();
      expect(await record.isDisabled()).toBe(true);
      expect(await page.locator('[data-snapshot-status]').innerText()).toBe(
        words['fu37.status.recorded'],
      );
      for (const state of ['stale', 'otherCheckout', 'serversNeeded'] as const) {
        await button(`fu37.state.${state}`).tap();
        expect(await record.isDisabled()).toBe(true);
      }
      await button('fu37.servers').tap();
      await button('fu37.retry').tap();
      await button('fu37.finish').tap();
      expect(await record.isEnabled()).toBe(true);
      await button('fu37.edit').tap();
      expect(await record.isDisabled()).toBe(true);
      expect(await button('fu37.snapshot').isDisabled()).toBe(true);
      for (const journey of journeys) {
        await button(`fu37.play.${journey.key}` as keyof typeof en).tap();
        for (const _step of journey.steps) await button('fu37.next').tap();
        expect(await page.locator('[data-snapshot-status]').innerText()).toBe(
          words['fu37.status.recorded'],
        );
      }
      await button('fu37.edit').tap();
      expect(await button('fu37.next').count()).toBe(0);
    } finally {
      await browser.close();
    }
  },
  90_000,
);
