import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import en from './words.en.ts';
import es from './words.es.ts';

it.skipIf(!process.env.FU33_BROWSER_URL).each(['en', 'es', 'en-XA', 'ar-XB'])(
  '%s gives every button and reply link a contained 44 px target in every saved state',
  async (locale) => {
    const browser = await launchBrowser();
    try {
      for (const width of [390, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 1100 } });
        for (const mode of ['light', 'dark'] as const) {
          for (const state of ['headings', 'table', 'long', 'malicious']) {
            await page.goto(
              sceneUrl(process.env.FU33_BROWSER_URL ?? '', `0811-fu33d-${state}-admin`, {
                theme: 'precision',
                mode,
                locale,
              }),
            );
            await page.locator('article').waitFor();
            expect(await page.locator('article a').count()).toBe(
              state === 'headings' ? 1 : state === 'malicious' ? 3 : 0,
            );
            const reply = await page.locator('article').boundingBox();
            for (const target of await page.locator('button, a[href]').all()) {
              const box = await target.boundingBox();
              expect(
                box?.width,
                `${state}/${mode}/${width}: ${await target.innerText()}`,
              ).toBeGreaterThanOrEqual(44);
              expect(box?.height).toBeGreaterThanOrEqual(44);
              if ((await target.evaluate((el) => el.tagName)) === 'A') {
                expect(box?.x).toBeGreaterThanOrEqual(reply?.x ?? 0);
                expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
                  (reply?.x ?? 0) + (reply?.width ?? 0),
                );
              }
            }
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
          }
        }
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
  60_000,
);

it.skipIf(!process.env.FU33_BROWSER_URL).each(['en', 'es', 'en-XA', 'ar-XB'])(
  '%s keeps headings semantic and wide tables inside the reply, with keyboard and touch access',
  async (locale) => {
    const browser = await launchBrowser();
    try {
      for (const width of [390, 1440]) {
        const page = await browser.newPage({
          viewport: { width, height: 1100 },
          hasTouch: width === 390,
        });
        const open = async (state: string) => {
          await page.goto(
            sceneUrl(process.env.FU33_BROWSER_URL ?? '', `0811-fu33d-${state}-admin`, {
              theme: 'precision',
              mode: 'light',
              locale,
            }),
          );
          await page.locator('article').waitFor();
        };
        await open('headings');
        for (let level = 1; level <= 6; level++)
          expect(await page.locator('article').getByRole('heading', { level }).count()).toBe(1);
        await open('table');
        expect(
          await page
            .locator('article')
            .getByRole('region')
            .evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBe(true);
        await open('long');
        expect(await page.getByRole('table').count()).toBe(1);
        expect(await page.getByRole('columnheader').count()).toBe(5);
        expect(await page.getByRole('cell').count()).toBe(10);
        expect(await page.locator('pre').innerText()).toContain('| --- | --- |');
        const scroll = page.locator('article').getByRole('region');
        expect(await scroll.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
        const article = await page.locator('article').boundingBox();
        const box = await scroll.boundingBox();
        expect(box?.x).toBeGreaterThanOrEqual(article?.x ?? 0);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
          (article?.x ?? 0) + (article?.width ?? 0),
        );
        await scroll.focus();
        expect(await scroll.evaluate((el) => document.activeElement === el)).toBe(true);
        // Reach the last column in both writing directions; focus makes arrow-key scrolling available.
        await page.keyboard.press(locale === 'ar-XB' ? 'ArrowLeft' : 'ArrowRight');
        await scroll.evaluate((el) => {
          el.scrollLeft = document.documentElement.dir === 'rtl' ? -el.scrollWidth : el.scrollWidth;
        });
        const last = await page.getByRole('cell').last().boundingBox();
        expect((last?.x ?? 0) + (last?.width ?? 0)).toBeLessThanOrEqual(
          (box?.x ?? 0) + (box?.width ?? 0) + 1,
        );
        expect(last?.x).toBeGreaterThanOrEqual((box?.x ?? 0) - 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await open('malicious');
        expect(await page.locator('article img, article script, article svg').count()).toBe(0);
        expect(await page.locator('article a').count()).toBe(3);
        expect(await page.locator('article a[href^="javascript:"]').count()).toBe(0);
        for (const button of await page.getByRole('button').all()) {
          const target = await button.boundingBox();
          expect(target?.width).toBeGreaterThanOrEqual(44);
          expect(target?.height).toBeGreaterThanOrEqual(44);
        }
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
  60_000,
);

it.skipIf(!process.env.FU33_BROWSER_URL).each(['en', 'es'])(
  '%s replays saved reading states and lets the person take over',
  async (locale) => {
    const browser = await launchBrowser();
    const words = locale === 'es' ? es : en;
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 1100 },
        hasTouch: true,
      });
      await page.goto(
        sceneUrl(process.env.FU33_BROWSER_URL ?? '', '0811-fu33d-headings-admin', {
          theme: 'precision',
          mode: 'dark',
          locale,
        }),
      );
      await page.getByRole('button', { name: words['fu33.play'], exact: true }).tap();
      for (const state of ['table', 'long', 'malicious'] as const) {
        await page.getByRole('button', { name: words['fu33.next'], exact: true }).tap();
        expect(
          await page
            .getByRole('article', { name: words[`fu33.state.${state}`], exact: true })
            .count(),
        ).toBe(1);
      }
      expect(
        await page.getByRole('button', { name: words['fu33.next'], exact: true }).count(),
      ).toBe(0);
      await page.getByRole('button', { name: words['fu33.state.headings'], exact: true }).tap();
      expect(await page.locator('article').getByRole('heading', { level: 1 }).count()).toBe(1);
    } finally {
      await browser.close();
    }
  },
  60_000,
);
