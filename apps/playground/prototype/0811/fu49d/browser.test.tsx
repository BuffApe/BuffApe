import { mkdir } from 'node:fs/promises';
import { sceneUrl } from '@buffcore/config';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../../packages/cli/src/commands/prototype/readable.ts';
import { states } from './seeds.ts';
import en from './words.en.ts';
import es from './words.es.ts';

const base = process.env.FU49_BROWSER_URL ?? '';
const dir = 'apps/playground/prototype/snapshots/fa77ae9e';
it.skipIf(!base).each(['en', 'es'])(
  '%s rotates by keyboard and touch without losing context',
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
        sceneUrl(base, '0811-fu49d-portrait-phone', { theme: 'playground', mode: 'light', locale }),
      );
      const button = (key: keyof typeof en) =>
        page.getByRole('button', { name: words[key], exact: true });
      const frame = page.locator('[data-frame]');
      const before = await frame.boundingBox();
      await button('fu49.landscape').focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => frame.getAttribute('data-width')).toBe('1024');
      const after = await frame.boundingBox();
      if (!before || !after) throw new Error('Missing frame bounds');
      expect(before.height).toBeGreaterThan(after.height);
      expect(await frame.getAttribute('data-scene')).toBe('welcome');
      await button('fu49.nextStep').tap();
      const step = await page.locator('[data-step]').textContent();
      expect(step).toContain(new Intl.NumberFormat(locale).format(2));
      await button('fu49.long').tap();
      await button('fu49.console').tap();
      expect(await frame.getAttribute('data-orientation')).toBe('landscape');
      expect(await frame.getAttribute('data-scene')).toBe('long');
      expect(await frame.getAttribute('data-surface')).toBe('console');
      await button('fu49.desktop').tap();
      expect(await button('fu49.landscape').count()).toBe(0);
      expect(await page.locator('[data-desktop-help]').textContent()).toBe(
        words['fu49.desktopHelp'],
      );
      expect(await page.locator('[data-step]').textContent()).toBe(step);
      await button('fu49.tablet').tap();
      expect(await button('fu49.landscape').getAttribute('aria-pressed')).toBe('true');
      expect(await frame.getAttribute('data-scene')).toBe('long');
      await button('fu49.empty').tap();
      await button('fu49.portrait').tap();
      expect(await frame.getAttribute('data-height')).toBe('1024');
      expect(await frame.getAttribute('data-scene')).toBe('empty');
      await button('fu49.play').tap();
      for (let i = 0; i < 7; i++) await button('fu49.next').tap();
      expect(await button('fu49.next').count()).toBe(0);
      expect(await frame.getAttribute('data-orientation')).toBe('portrait');
      expect(await frame.getAttribute('data-scene')).toBe('empty');
      expect(mutations).toEqual([]);
    } finally {
      await browser.close();
    }
  },
  60_000,
);
it.skipIf(!base).each(['en', 'es', 'en-XA', 'ar-XB'])(
  '%s frame and controls fit at both widths',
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
              sceneUrl(base, `0811-fu49d-${state}-admin`, { theme: 'playground', mode, locale }),
            );
            await page.locator('main h1').waitFor();
            // Exercise long and empty app scenes in both orientations.
            const variants =
              state === 'long' || state === 'empty' ? (['portrait', 'landscape'] as const) : [null];
            for (const orientation of variants) {
              if (orientation) {
                const group = page.locator('[data-choice="orientation"]');
                await group
                  .locator('button')
                  .nth(orientation === 'portrait' ? 0 : 1)
                  .click();
              }
              const layout = await page.locator('[data-frame]').evaluate((e) => {
                const r = e.getBoundingClientRect();
                return {
                  width: r.width,
                  height: r.height,
                  ratio:
                    Number(e.getAttribute('data-width')) / Number(e.getAttribute('data-height')),
                  overflow: e.scrollWidth > e.clientWidth + 1,
                  pageOverflow: document.documentElement.scrollWidth > innerWidth + 1,
                };
              });
              expect(layout.overflow).toBe(false);
              expect(layout.pageOverflow).toBe(false);
              expect(layout.width / layout.height).toBeCloseTo(layout.ratio, 2);
              if (state !== 'desktop') {
                const controls = page.locator('[data-choice="orientation"]').locator('..');
                // The selected scene and frame share this adjacent orientation control.
                expect(await controls.evaluate((e) => e.nextElementSibling?.tagName)).toBe(
                  'FIGURE',
                );
              }
              for (const heading of await page.locator('h1, h2').all()) {
                const type = await heading.evaluate((e) => {
                  const style = getComputedStyle(e);
                  return {
                    size: Number.parseFloat(style.fontSize),
                    line: Number.parseFloat(style.lineHeight),
                  };
                });
                expect(type.line).toBeGreaterThanOrEqual(type.size);
              }
              for (const button of await page.locator('button').all()) {
                await button.scrollIntoViewIfNeeded();
                const box = await button.boundingBox();
                if (!box) throw new Error('Missing target bounds');
                expect(box.width).toBeGreaterThanOrEqual(44);
                expect(box.height).toBeGreaterThanOrEqual(44);
                targets++;
              }
              for (const section of await page.locator('main > section, figure, aside').all()) {
                await section.scrollIntoViewIfNeeded();
                expect(await unreadableText(page)).toEqual([]);
              }
            }
            if (
              locale === 'en' &&
              ((width === 390 && mode === 'light') || (width === 1440 && mode === 'dark'))
            )
              await page.screenshot({
                path: `${dir}/fu49-review-${state}-${width}-${mode}.png`,
                fullPage: true,
              });
          }
        await page.close();
      }
      console.log(
        `${locale}: ${targets} targets measured; 24 saved-state pages plus orientation variants`,
      );
    } finally {
      await browser.close();
    }
  },
  180_000,
);
