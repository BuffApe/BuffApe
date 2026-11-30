import { mkdir, writeFile } from 'node:fs/promises';
import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../../packages/cli/src/commands/prototype/readable.ts';
import { states } from './seeds.ts';
import en from './words.en.ts';
import es from './words.es.ts';

const base = process.env.FU48_BROWSER_URL ?? '';
const dir = 'apps/playground/prototype/snapshots/fa77ae9e';
it.skipIf(!base)('detects the audited 38 px tabs and 14 px sort targets', async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 1100 } });
    await page.goto(
      sceneUrl(base, '0811-fu48d-default-phone', {
        theme: 'playground',
        mode: 'light',
        locale: 'en',
      }),
    );
    await page.locator('main h1').waitFor();
    const controls = page.locator('[role="tab"], [data-sort]');
    const undersized = () =>
      controls.evaluateAll(
        (elements) =>
          elements.filter((e) => {
            const rect = e.getBoundingClientRect();
            return rect.width < 44 || rect.height < 44;
          }).length,
      );
    expect(await undersized()).toBe(0);
    // Runtime counterexample only: reproduce the re-audit's old density without changing source.
    await page.addStyleTag({
      content:
        '[role="tab"] { min-height:0!important;height:38px!important;padding:0!important } [data-sort] { min-height:0!important;height:14px!important;line-height:14px!important;padding:0!important }',
    });
    expect(await undersized()).toBe(10);
  } finally {
    await browser.close();
  }
});
it.skipIf(!base).each(['en', 'es'])(
  '%s: touch, keyboard and replay preserve tab and sort behavior',
  async (locale) => {
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 1100 },
        hasTouch: true,
      });
      const mutations: string[] = [];
      page.on('request', (r) => {
        if (!['GET', 'HEAD'].includes(r.method())) mutations.push(r.url());
      });
      await page.goto(
        sceneUrl(base, '0811-fu48d-default-phone', { theme: 'playground', mode: 'light', locale }),
      );
      await page.locator('main h1').waitFor();
      for (const group of ['prototype', 'agents', 'phone']) {
        const list = page.locator(`[data-group="${group}"]`);
        const tabs = list.getByRole('tab');
        await tabs.first().focus();
        await page.keyboard.press('ArrowRight');
        expect(await tabs.nth(1).getAttribute('aria-selected')).toBe('true');
        expect(await tabs.nth(1).evaluate((e) => e === document.activeElement)).toBe(true);
        await page.keyboard.press('Home');
        expect(await tabs.first().getAttribute('aria-selected')).toBe('true');
        await page.keyboard.press('End');
        const enabled = list.locator('[role="tab"]:enabled');
        expect(await enabled.last().getAttribute('aria-selected')).toBe('true');
        await page.keyboard.press('ArrowRight');
        expect(await tabs.first().getAttribute('aria-selected')).toBe('true');
        await enabled.nth(1).tap();
        expect(await enabled.nth(1).getAttribute('aria-selected')).toBe('true');
        const id = await enabled.nth(1).getAttribute('id');
        expect(await list.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(id);
      }
      await page.locator('[data-group="agents"] button:disabled').evaluate((e) => e.click());
      expect(await page.locator('[data-group="agents"] [aria-selected="true"]').count()).toBe(1);
      expect(await page.locator('[data-row]').first().getAttribute('data-row')).toBe(
        locale === 'es' ? 'changes' : 'brief',
      );
      await page.locator('[data-sort="name"]').tap();
      expect(await page.locator('[data-row]').first().getAttribute('data-row')).toBe(
        locale === 'es' ? 'brief' : 'changes',
      );
      await page.locator('[data-sort="status"]').focus();
      await page.keyboard.press('Enter');
      expect(await page.locator('th[aria-sort="ascending"] [data-sort="status"]').count()).toBe(1);
      const words = locale === 'es' ? es : en;
      const button = (key: keyof typeof en) =>
        page.getByRole('button', { name: words[key], exact: true });
      await button('fu48.play').tap();
      for (let i = 0; i < 4; i++) await button('fu48.next').tap();
      expect(await button('fu48.next').count()).toBe(0);
      expect(await page.locator('[data-group="phone"] [aria-selected="true"]').textContent()).toBe(
        words['fu48.comments'],
      );
      expect(await page.locator('[data-row]').first().getAttribute('data-row')).toBe(
        locale === 'es' ? 'brief' : 'changes',
      );
      await button('fu48.state.disabled').tap();
      expect(await page.getByRole('tab').count()).toBe(8);
      expect(await page.locator('[role="tab"]:disabled').count()).toBe(8);
      expect(mutations).toEqual([]);
    } finally {
      await browser.close();
    }
  },
  60_000,
);
it.skipIf(!base).each(['en', 'es', 'en-XA', 'ar-XB'])(
  '%s: target sizes, readable text and noncolliding labels',
  async (locale) => {
    const browser = await launchBrowser();
    let targets = 0;
    const measurements: unknown[] = [];
    try {
      await mkdir(dir, { recursive: true });
      for (const width of [390, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 1100 } });
        for (const mode of ['light', 'dark', 'contrast'] as const)
          for (const state of states) {
            await page.goto(
              sceneUrl(base, `0811-fu48d-${state}-admin`, { theme: 'playground', mode, locale }),
            );
            await page.locator('main h1').waitFor();
            const named = await page.locator('[role="tab"], [data-sort]').evaluateAll((elements) =>
              elements.map((element) => {
                const box = element.getBoundingClientRect();
                const range = document.createRange();
                range.selectNodeContents(element);
                return {
                  label: element.textContent,
                  width: box.width,
                  height: box.height,
                  textContained: Array.from(range.getClientRects()).every(
                    (text) =>
                      text.left >= box.left - 1 &&
                      text.right <= box.right + 1 &&
                      text.top >= box.top - 1 &&
                      text.bottom <= box.bottom + 1,
                  ),
                };
              }),
            );
            expect(named).toHaveLength(10);
            for (const target of named) expect(target.textContained).toBe(true);
            measurements.push({ locale, width, mode, state, targets: named });
            for (const button of await page.locator('button').all()) {
              await button.scrollIntoViewIfNeeded();
              const box = await button.boundingBox();
              if (!box) throw new Error('Missing target');
              expect(box.width).toBeGreaterThanOrEqual(44);
              expect(box.height).toBeGreaterThanOrEqual(44);
              expect(box.x).toBeGreaterThanOrEqual(0);
              expect(box.x + box.width).toBeLessThanOrEqual(width);
              expect(await unreadableText(page)).toEqual([]);
              targets++;
            }
            for (const list of await page.getByRole('tablist').all()) {
              expect(
                await list.evaluate((e) => {
                  const boxes = Array.from(e.children).map((c) => c.getBoundingClientRect());
                  return boxes.every((a, i) =>
                    boxes
                      .slice(i + 1)
                      .every(
                        (b) =>
                          a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y,
                      ),
                  );
                }),
              ).toBe(true);
            }
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            await page.screenshot({
              path: `${dir}/fu48-review-${state}-${mode}-${width}-${locale}.png`,
              fullPage: true,
            });
          }
        await page.close();
      }
      console.info(
        `${locale}: 18 pages / ${targets} targets >=44 px (180 named), contrast and collisions checked`,
      );
      await writeFile(`${dir}/fu48d-metrics-${locale}.json`, JSON.stringify(measurements, null, 2));
    } finally {
      await browser.close();
    }
  },
  180_000,
);
