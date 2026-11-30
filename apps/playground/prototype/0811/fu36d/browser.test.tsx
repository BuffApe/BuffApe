import { mkdir } from 'node:fs/promises';
import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../../packages/cli/src/commands/prototype/readable.ts';
import { states } from './seeds.ts';
import en from './words.en.ts';
import es from './words.es.ts';

const base = process.env.FU36_BROWSER_URL ?? '';
const reviewDir = 'apps/playground/prototype/snapshots/fa77ae9e';
it.skipIf(!base).each(['en', 'es', 'en-XA', 'ar-XB'])(
  '%s: saved and transitional states fit both widths and modes with readable text and usable controls',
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
              sceneUrl(base, `0811-fu36d-${state}-admin`, { theme: 'playground', mode, locale }),
            );
            await page.locator('main h1').waitFor();
            expect(await page.locator('[data-person-door]').count()).toBe(3);
            expect(await page.locator('main button[aria-pressed="true"]').count()).toBe(1);
            const boxes = [];
            for (const control of await page.locator('button').all()) {
              await control.scrollIntoViewIfNeeded();
              expect(await unreadableText(page)).toEqual([]);
              const box = await control.boundingBox();
              expect(box?.width).toBeGreaterThanOrEqual(44);
              expect(box?.height).toBeGreaterThanOrEqual(44);
              expect(box?.x).toBeGreaterThanOrEqual(0);
              expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
              controls++;
              // Compare boxes in document coordinates, independent of scrolling.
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
            }
            for (const [i, a] of boxes.entries()) {
              for (const b of boxes.slice(i + 1)) {
                expect(a.end <= b.x || b.end <= a.x || a.bottom <= b.y || b.bottom <= a.y).toBe(
                  true,
                );
              }
            }
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            if (
              locale === 'en' &&
              (state === 'guide' ||
                state === 'upgrade' ||
                state === 'refused' ||
                state === 'auto' ||
                state === 'downgradeRefused')
            ) {
              await page.screenshot({
                path: `${reviewDir}/fu36-review-${state}-${mode}-${width}.png`,
                fullPage: true,
              });
            }
          }
        }
        await page.close();
      }
      console.info(`${locale}: 36 pages, ${controls} controls measured`);
    } finally {
      await browser.close();
    }
  },
  240_000,
);

it.skipIf(!base).each(['en', 'es'])(
  '%s: keyboard and touch preserve the upgrade/refusal boundary and replay all journeys',
  async (locale) => {
    const words = locale === 'es' ? es : en;
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 1100 },
        hasTouch: true,
      });
      await page.goto(
        sceneUrl(base, '0811-fu36d-guide-phone', { theme: 'playground', mode: 'light', locale }),
      );
      await page.locator('main h1').waitFor();
      const button = (key: keyof typeof en) =>
        page.getByRole('button', { name: words[key], exact: true });
      const current = () => page.locator('[data-level="effective"] strong').innerText();
      const seals = () => page.locator('[data-design-seal]').allTextContents();
      await button('fu36.level.auto').focus();
      await page.keyboard.press('Enter');
      expect(await page.locator('[data-level="proposed"] strong').innerText()).toBe(
        words['fu36.level.auto'],
      );
      expect(await current()).toBe(words['fu36.level.guide']);
      expect(await seals()).toEqual([words['fu36.personSeal'], words['fu36.personSeal']]);
      await button('fu36.refuse').tap();
      expect(await page.getByRole('alert').innerText()).toBe(words['fu36.status.refused']);
      expect(await current()).toBe(words['fu36.level.guide']);
      await button('fu36.retry').tap();
      await button('fu36.finish').tap();
      expect(await current()).toBe(words['fu36.level.auto']);
      expect(await seals()).toEqual([words['fu36.agentSeal'], words['fu36.agentSeal']]);
      await button('fu36.level.guide').tap();
      expect(await current()).toBe(words['fu36.level.guide']);
      await button('fu36.refuse').tap();
      expect(await current()).toBe(words['fu36.level.guide']);
      expect(await seals()).toEqual([words['fu36.personSeal'], words['fu36.personSeal']]);
      for (const [key, steps] of [
        ['upgrade', 2],
        ['refusal', 4],
        ['downgrade', 4],
      ] as const) {
        await button(`fu36.play.${key}`).tap();
        for (let i = 0; i < steps; i++) await button('fu36.next').tap();
        expect(await current()).toBe(
          words[key === 'downgrade' ? 'fu36.level.guide' : 'fu36.level.auto'],
        );
        expect(await page.locator('main [role="status"]').innerText()).toBe(
          words['fu36.status.saved'],
        );
        expect(await page.locator('[data-person-door] span').allTextContents()).toEqual(
          Array(3).fill(words['fu36.only']),
        );
      }
      // Taking over exits replay and applies the chosen restriction immediately.
      await button('fu36.level.lead').tap();
      expect(await current()).toBe(words['fu36.level.lead']);
      expect(await button('fu36.next').count()).toBe(0);
    } finally {
      await browser.close();
    }
  },
  90_000,
);
