import { mkdir } from 'node:fs/promises';
import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../../packages/cli/src/commands/prototype/readable.ts';
import { states } from './seeds.ts';
import en from './words.en.ts';
import es from './words.es.ts';

const base = process.env.FU35_BROWSER_URL ?? '';
const reviewDir = 'apps/playground/prototype/snapshots/fa77ae9e';
it.skipIf(!base).each(['en', 'es', 'en-XA', 'ar-XB'])(
  '%s: every saved state has readable text and 44 px targets at both widths and modes',
  async (locale) => {
    const browser = await launchBrowser();
    try {
      await mkdir(reviewDir, { recursive: true });
      for (const width of [390, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 1100 } });
        for (const mode of ['light', 'dark'] as const) {
          for (const state of states) {
            await page.goto(
              sceneUrl(base, `0811-fu35d-${state}-admin`, {
                theme: 'precision',
                mode,
                locale,
              }),
            );
            await page.locator('main h1').waitFor();
            expect(await page.locator('main input').count()).toBe(
              state === 'unknown' || state === 'snapshot' ? 0 : 3,
            );
            expect(await unreadableText(page)).toEqual([]);
            for (const control of await page.locator('button, main label').all()) {
              await control.scrollIntoViewIfNeeded();
              expect(await unreadableText(page)).toEqual([]);
              const box = await control.boundingBox();
              expect(box?.width, await control.innerText()).toBeGreaterThanOrEqual(44);
              expect(box?.height, await control.innerText()).toBeGreaterThanOrEqual(44);
              expect(box?.x).toBeGreaterThanOrEqual(0);
              expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
            }
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            const labels = await page.locator('main label').evaluateAll((els) =>
              els.map((el) => {
                const b = el.getBoundingClientRect();
                return { top: b.top, end: b.bottom };
              }),
            );
            for (let i = 1; i < labels.length; i++) {
              expect(labels[i]?.top).toBeGreaterThanOrEqual(labels[i - 1]?.end ?? 0);
            }
            if (locale === 'en' && mode === 'dark' && (width === 390 || state === 'preview')) {
              await page.screenshot({
                path: `${reviewDir}/fu35-review-${state}-${width}.png`,
                fullPage: true,
              });
            }
          }
        }
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
  150_000,
);

it.skipIf(!base).each(['en', 'es'])(
  '%s: keyboard and touch review, refusal, changed source, retry, snapshot and unknown recovery',
  async (locale) => {
    const words = locale === 'es' ? es : en;
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 1100 },
        hasTouch: true,
      });
      await page.goto(
        sceneUrl(base, '0811-fu35d-preview-admin', { theme: 'precision', mode: 'light', locale }),
      );
      await page.locator('main h1').waitFor();
      const button = (key: keyof typeof en) =>
        page.getByRole('button', { name: words[key], exact: true });
      // Labels enlarge the native checkbox target; keyboard selection works too.
      await page.locator('main input').first().focus();
      await page.keyboard.press('Space');
      expect(await page.locator('main input:checked').count()).toBe(2);
      await page.locator('main label').last().tap();
      expect(await page.locator('main').innerText()).toContain(
        words['fu35.count.one'].replace('{count}', '1'),
      );
      await page.locator('main label').last().tap();
      await button('fu35.review').tap();
      await button('fu35.confirm').focus();
      await page.keyboard.press('Enter');
      expect(await page.getByRole('status').innerText()).toBe(words['fu35.state.saving']);
      await button('fu35.refuse').tap();
      expect(await page.locator('main').innerText()).toContain(words['fu35.hookReason']);
      expect(await page.locator('main input:checked').count()).toBe(2);
      await button('fu35.retry').tap();
      await button('fu35.sourceChanged').tap();
      expect(await button('fu35.retrySave').count()).toBe(0);
      await button('fu35.review').tap();
      await button('fu35.confirm').tap();
      await button('fu35.finish').tap();
      expect(await page.getByRole('status').innerText()).toBe(words['fu35.state.stale']);
      expect(await button('fu35.record').isDisabled()).toBe(true);
      await button('fu35.snapshotDoor').tap();
      expect(await page.locator('main').innerText()).toContain(words['fu35.snapshotLead']);
      await button('fu35.back').tap();
      expect(await button('fu35.record').isDisabled()).toBe(true);
      await button('fu35.snapshotDoor').tap();
      await button('fu35.snapshot').tap();
      await button('fu35.record').tap();
      expect(await page.locator('main').innerText()).toContain(words['fu35.recorded']);
      await button('fu35.state.unknown').tap();
      expect(await page.locator('main input').count()).toBe(0);
      expect(await button('fu35.review').count()).toBe(0);
      await button('fu35.reload').tap();
      expect(await page.locator('main input:checked').count()).toBe(3);
      // Each replay starts from its own named state and ends in a success only after finish.
      for (const [key, steps] of [
        ['save', 3],
        ['retry', 6],
        ['snapshot', 3],
      ] as const) {
        await button(`fu35.play.${key}`).tap();
        for (let at = 0; at < steps; at++) await button('fu35.next').tap();
        expect(await button('fu35.next').count()).toBe(0);
        expect(await page.locator('main').innerText()).toContain(words['fu35.state.saved']);
      }
    } finally {
      await browser.close();
    }
  },
  90_000,
);
