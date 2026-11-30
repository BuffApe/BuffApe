import { mkdir } from 'node:fs/promises';
import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../../packages/cli/src/commands/prototype/readable.ts';
import { journeys } from './journeys.ts';
import { states } from './seeds.ts';
import en from './words.en.ts';
import es from './words.es.ts';

const base = process.env.FU39_BROWSER_URL ?? '';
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
              sceneUrl(base, `0811-fu39d-${state}-admin`, { theme: 'playground', mode, locale }),
            );
            await page.locator('main h1').waitFor();
            const status =
              state === 'old-version'
                ? 'unapproved'
                : state === 'composer-empty'
                  ? 'no-change'
                  : state === 'composer-ready'
                    ? 'ready'
                    : state;
            expect(
              await page.locator('[data-prerequisite]').getAttribute('data-prerequisite'),
            ).toBe(status);
            const composer = state.startsWith('composer');
            expect(await page.locator('[data-composer-change]').count()).toBe(composer ? 1 : 0);
            if (state === 'composer-empty')
              expect(await page.locator('main button:disabled').count()).toBe(1);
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
                path: `${reviewDir}/fu39-review-${state}-${mode}-${width}.png`,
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

it.skipIf(!base).each(['en', 'es'])(
  '%s: keyboard, touch and journeys keep coding bound to its approved selection',
  async (locale) => {
    const words = locale === 'es' ? es : en;
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 1100 },
        hasTouch: true,
      });
      await page.goto(
        sceneUrl(base, '0811-fu39d-composer-empty-phone', {
          theme: 'playground',
          mode: 'light',
          locale,
        }),
      );
      await page.locator('main h1').waitFor();
      const button = (key: keyof typeof en) =>
        page.getByRole('button', { name: words[key], exact: true });
      expect(await button('fu39.send').isDisabled()).toBe(true);
      await page
        .getByRole('button', { name: `C-102 · ${words['fu39.change.details']}`, exact: true })
        .tap();
      await button('fu39.open').focus();
      await page.keyboard.press('Enter');
      expect(
        await page.locator('[data-selected-change]').getAttribute('data-selected-change'),
      ).toBe('C-102');
      expect(await page.locator('main h1').innerText()).toBe(words['fu39.prototype']);
      await button('fu39.back').tap();
      for (const state of ['unapproved', 'old-version', 'unknown'] as const) {
        await button(`fu39.state.${state}`).tap();
        await button('fu39.compose').tap();
        expect(await button('fu39.send').isDisabled()).toBe(true);
        expect(await page.locator('[data-queued-change]').count()).toBe(0);
        expect(
          await page.locator('[data-composer-change]').getAttribute('data-composer-change'),
        ).toBe('C-101');
      }
      await button('fu39.state.composer-ready').tap();
      await page.getByLabel(words['fu39.message'], { exact: true }).fill('Build this version');
      await button('fu39.send').focus();
      await page.keyboard.press('Enter');
      expect(await page.locator('[data-queued-change]').getAttribute('data-queued-change')).toBe(
        'C-101',
      );
      await page
        .getByRole('button', { name: `C-102 · ${words['fu39.change.details']}`, exact: true })
        .tap();
      expect(await button('fu39.send').isDisabled()).toBe(true);
      expect(await page.locator('[data-queued-change]').count()).toBe(0);
      for (const j of journeys) {
        await button(`fu39.play.${j.key}`).tap();
        for (const _ of j.steps) await button('fu39.next').tap();
        expect(await button('fu39.next').count()).toBe(0);
        if (j.key === 'prepare')
          expect(
            await page.locator('[data-queued-change]').getAttribute('data-queued-change'),
          ).toBe('C-102');
        else {
          expect(await page.locator('main h1').innerText()).toBe(words['fu39.prototype']);
          expect(
            await page.locator('[data-selected-change]').getAttribute('data-selected-change'),
          ).toBe('C-102');
        }
      }
    } finally {
      await browser.close();
    }
  },
  60_000,
);
