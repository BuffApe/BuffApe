import { mkdir } from 'node:fs/promises';
import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../../packages/cli/src/commands/prototype/readable.ts';
import { states } from './seeds.ts';
import { controls } from './store.ts';
import en from './words.en.ts';
import es from './words.es.ts';

const base = process.env.FU47_BROWSER_URL ?? '';
const dir = 'apps/playground/prototype/snapshots/fa77ae9e';
it.skipIf(!base).each(['en', 'es'])(
  '%s: keyboard and touch read reasons without activating controls',
  async (locale) => {
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 1100 },
        hasTouch: true,
      });
      const words = locale === 'es' ? es : en;
      const mutations: string[] = [];
      page.on('request', (r) => {
        if (!['GET', 'HEAD'].includes(r.method())) mutations.push(r.url());
      });
      await page.goto(
        sceneUrl(base, '0811-fu47d-setup-phone', { theme: 'playground', mode: 'light', locale }),
      );
      await page.locator('main h1').waitFor();
      for (const control of controls) {
        await page.keyboard.press('Tab');
        const group = page.locator(`[data-control="${control}"]`);
        const explain = group.locator('[data-explain]');
        expect(await explain.evaluate((e) => e === document.activeElement)).toBe(true);
        expect(await group.getAttribute('data-reading')).toBe('true');
        const ids = (await explain.getAttribute('aria-describedby'))?.split(' ') ?? [];
        expect(ids).toHaveLength(2);
        const reasonKey = control === 'live' ? 'setup' : control;
        const expectedReason = words[`fu47.reason.${reasonKey}` as keyof typeof words];
        expect(await page.locator(`[id="${ids[1]}"]`).textContent()).toBe(expectedReason);
        for (const id of ids) expect(await page.locator(`[id="${id}"]`).isVisible()).toBe(true);
        await page.keyboard.press('Enter');
        await page.keyboard.press('Space');
        expect(await group.locator('button:disabled').isDisabled()).toBe(true);
        await explain.tap();
        await group.locator('button:disabled').evaluate((b) => b.click());
      }
      expect(await page.locator('[role="switch"][aria-checked="true"]').count()).toBe(2);
      const button = (key: keyof typeof en) =>
        page.getByRole('button', { name: words[key], exact: true });
      await button('fu47.state.rights').tap();
      expect(await page.locator('[data-control="live"]').getAttribute('data-cause')).toBe('rights');
      await button('fu47.state.unknown').tap();
      expect(await page.locator('[data-control="live"]').getAttribute('data-cause')).toBe(
        'unknown',
      );
      await button('fu47.play').tap();
      for (const control of controls) {
        await button('fu47.next').tap();
        expect(await page.locator(`[data-control="${control}"]`).getAttribute('data-reading')).toBe(
          'true',
        );
      }
      expect(await button('fu47.next').count()).toBe(0);
      expect(mutations).toEqual([]);
    } finally {
      await browser.close();
    }
  },
  60_000,
);
it.skipIf(!base).each(['en', 'es', 'en-XA', 'ar-XB'])(
  '%s: all reasons fit and remain readable',
  async (locale) => {
    const browser = await launchBrowser();
    let targets = 0;
    try {
      await mkdir(dir, { recursive: true });
      for (const width of [390, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 1100 } });
        for (const mode of ['light', 'dark'] as const)
          for (const state of states) {
            await page.goto(
              sceneUrl(base, `0811-fu47d-${state}-admin`, { theme: 'playground', mode, locale }),
            );
            await page.locator('main h1').waitFor();
            for (const group of await page.locator('[data-control]').all()) {
              await group.scrollIntoViewIfNeeded();
              expect(await unreadableText(page)).toEqual([]);
              const reason = group.locator('[data-reason]');
              expect(await reason.isVisible()).toBe(true);
              const layout = await group.evaluate((e) => {
                const children = Array.from(e.children).map((c) => c.getBoundingClientRect());
                return children.every((a, i) =>
                  children
                    .slice(i + 1)
                    .every(
                      (b) => a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y,
                    ),
                );
              });
              expect(layout).toBe(true);
            }
            for (const button of await page.locator('button').all()) {
              await button.scrollIntoViewIfNeeded();
              const box = await button.boundingBox();
              if (!box) throw new Error('Missing button bounds');
              expect(box.width).toBeGreaterThanOrEqual(44);
              expect(box.height).toBeGreaterThanOrEqual(44);
              expect(box.x).toBeGreaterThanOrEqual(0);
              expect(box.x + box.width).toBeLessThanOrEqual(width);
              targets++;
            }
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            if (locale === 'en')
              await page.screenshot({
                path: `${dir}/fu47-review-${state}-${mode}-${width}.png`,
                fullPage: true,
              });
          }
        await page.close();
      }
      console.info(`${locale}: 12 pages, ${targets} targets; all reasons checked`);
    } finally {
      await browser.close();
    }
  },
  180_000,
);
