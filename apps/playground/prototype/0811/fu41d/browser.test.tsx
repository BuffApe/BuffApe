import { mkdir } from 'node:fs/promises';
import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../../packages/cli/src/commands/prototype/readable.ts';
import { journeys } from './journeys.ts';
import { seed, states } from './seeds.ts';
import { firstReason } from './store.ts';
import en from './words.en.ts';
import es from './words.es.ts';

const base = process.env.FU41_BROWSER_URL ?? '';
const reviewDir = 'apps/playground/prototype/snapshots/fa77ae9e';
it.skipIf(!base).each(['en', 'es'])(
  '%s: keyboard and touch preserve the person-only decision and invalidate edited forms',
  async (locale) => {
    const words = locale === 'es' ? es : en;
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 1100 },
        hasTouch: true,
      });
      const deployRequests: string[] = [];
      page.on('request', (r) => {
        if (/deploy|ship-ask|release-ask/.test(r.url())) deployRequests.push(r.url());
      });
      await page.goto(
        sceneUrl(base, '0811-fu41d-ready-phone', { theme: 'playground', mode: 'light', locale }),
      );
      await page.locator('main h1').waitFor();
      const button = (key: keyof typeof en) =>
        page.getByRole('button', { name: words[key], exact: true });
      expect(await button('fu41.decide').isEnabled()).toBe(true);
      expect(await page.locator('main').textContent()).not.toContain(words['fu41.decided']);
      await page.getByLabel(words['fu41.address'], { exact: true }).fill('new.example.test');
      expect(await button('fu41.decide').isDisabled()).toBe(true);
      expect(await page.locator('[data-reason]').getAttribute('data-reason')).toBe('review');
      await button('fu41.reviewButton').focus();
      await page.keyboard.press('Enter');
      expect(await button('fu41.decide').isEnabled()).toBe(true);
      await button('fu41.decide').tap();
      expect(await page.locator('[data-reason]').textContent()).toBe(words['fu41.decided']);
      expect(await button('fu41.decide').isDisabled()).toBe(true);
      for (const j of journeys) {
        await button(`fu41.play.${j.key}` as keyof typeof en).tap();
        for (const _step of j.steps) await button('fu41.next').tap();
        expect(await page.locator('[data-reason]').textContent()).toBe(
          j.key === 'edit' ? words['fu41.decided'] : words['fu41.reason.unknown'],
        );
        expect(await button('fu41.next').count()).toBe(0);
      }
      expect(deployRequests).toEqual([]);
    } finally {
      await browser.close();
    }
  },
  60_000,
);

it.skipIf(!base).each(['en', 'es', 'en-XA', 'ar-XB'])(
  '%s: every prerequisite state fits both widths and modes with readable text and targets',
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
              sceneUrl(base, `0811-fu41d-${state}-admin`, { theme: 'playground', mode, locale }),
            );
            await page.locator('main h1').waitFor();
            expect(await page.locator('[data-reason]').getAttribute('data-reason')).toBe(
              firstReason(seed(state)) ?? 'ready',
            );
            expect(await page.locator('[data-prerequisite]').count()).toBe(6);
            const boxes = [];
            for (const control of await page.locator('button, input').all()) {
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
                path: `${reviewDir}/fu41-review-${state}-${mode}-${width}.png`,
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
