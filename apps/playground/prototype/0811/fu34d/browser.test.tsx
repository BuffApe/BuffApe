import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import en from './words.en.ts';
import es from './words.es.ts';

it.skipIf(!process.env.FU34_BROWSER_URL).each(['en', 'es', 'en-XA', 'ar-XB'])(
  '%s contains every saved section and all 44 px controls at both widths and modes',
  async (locale) => {
    const browser = await launchBrowser();
    try {
      for (const width of [390, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 1100 } });
        for (const mode of ['light', 'dark'] as const) {
          for (const state of ['closed', 'complete', 'partial', 'long']) {
            await page.goto(
              sceneUrl(process.env.FU34_BROWSER_URL ?? '', `0811-fu34d-${state}-admin`, {
                theme: 'precision',
                mode,
                locale,
              }),
            );
            await page.locator('article').first().waitFor();
            expect(await page.locator('article').count()).toBe(2);
            expect(await page.locator('article h3').count()).toBe(
              state === 'closed' ? 0 : state === 'partial' ? 7 : 11,
            );
            expect(await page.getByRole('note').count()).toBe(state === 'partial' ? 2 : 0);
            if (state !== 'closed') {
              expect(await page.locator('#fu34-journey-failure').count()).toBe(1);
              expect(await page.locator('#fu34-journey-end').count()).toBe(
                state === 'partial' ? 0 : 1,
              );
            }
            for (const button of await page.getByRole('button').all()) {
              const box = await button.boundingBox();
              expect(box?.width, await button.innerText()).toBeGreaterThanOrEqual(44);
              expect(box?.height).toBeGreaterThanOrEqual(44);
            }
            // Every saved section can be reached; none is hidden by an ancestor clip.
            for (const section of await page.locator('article h3').all()) {
              await section.scrollIntoViewIfNeeded();
              const box = await section.boundingBox();
              expect(box?.x).toBeGreaterThanOrEqual(0);
              expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
              expect(await section.isVisible()).toBe(true);
            }
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            if (locale === 'en' && width === 390 && mode === 'dark') {
              await page.screenshot({
                path: `apps/playground/prototype/snapshots/fa77ae9e/fu34-review-${state}.png`,
                fullPage: true,
              });
            }
            const boxes = await page.locator('article').evaluateAll((els) =>
              els.map((el) => {
                const b = el.getBoundingClientRect();
                return { x: b.x, y: b.y, end: b.right, bottom: b.bottom };
              }),
            );
            const [a, b] = boxes;
            expect(
              a && b && (a.end <= b.x || b.end <= a.x || a.bottom <= b.y || b.bottom <= a.y),
            ).toBe(true);
          }
        }
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
  90_000,
);

it.skipIf(!process.env.FU34_BROWSER_URL).each(['en', 'es'])(
  '%s opens C-001 by keyboard, reads the journey by touch and replays both cards',
  async (locale) => {
    const words = locale === 'es' ? es : en;
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 1100 },
        hasTouch: true,
      });
      await page.goto(
        sceneUrl(process.env.FU34_BROWSER_URL ?? '', '0811-fu34d-closed-admin', {
          theme: 'precision',
          mode: 'light',
          locale,
        }),
      );
      const change = page.getByRole('button', { name: words['fu34.openChange'], exact: true });
      await change.focus();
      await page.keyboard.press('Enter');
      expect(await page.locator('#fu34-change-goal').count()).toBe(1);
      await page.getByRole('button', { name: words['fu34.openJourney'], exact: true }).tap();
      expect(await page.locator('#fu34-journey-failure').count()).toBe(1);
      expect(await page.locator('#fu34-journey-end').count()).toBe(1);
      await page.getByRole('button', { name: words['fu34.play'], exact: true }).tap();
      expect(await page.locator('article h3').count()).toBe(0);
      for (const count of [6, 11]) {
        await page.getByRole('button', { name: words['fu34.next'], exact: true }).tap();
        expect(await page.locator('article h3').count()).toBe(count);
      }
      expect(
        await page.getByRole('button', { name: words['fu34.next'], exact: true }).count(),
      ).toBe(0);
      await page.getByRole('button', { name: words['fu34.state.partial'], exact: true }).tap();
      expect(await page.getByRole('note').count()).toBe(2);
    } finally {
      await browser.close();
    }
  },
  60_000,
);
