import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { toCss } from '@buffcore/tokens';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../cli/src/commands/prototype/browser.ts';
import { theme } from '../../theme.ts';
import { studioCatalog } from '../i18n/index.ts';
import { AgentPanel } from './AgentPanel.tsx';

it('keeps wide served replies contained and scrollable at both widths, modes and writing directions', async () => {
  const browser = await launchBrowser();
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({
        viewport: { width, height: 1100 },
        hasTouch: width === 390,
      });
      page.setDefaultTimeout(2000);
      for (const locale of ['en', 'es', 'en-XA', 'ar-XB']) {
        for (const mode of ['light', 'dark']) {
          const translator = createI18n({ catalogs: [studioCatalog], locale, pseudo: true });
          const markup = renderToStaticMarkup(
            <I18nProvider translator={translator}>
              <div
                style={{
                  inlineSize: '100%',
                  maxInlineSize: 'calc(var(--space-6) * 20)',
                  blockSize: '100vh',
                }}
              >
                <AgentPanel
                  where="fixture"
                  agent={{
                    name: 'Fixture',
                    about: 'Plan',
                    messages: [
                      {
                        from: 'agent',
                        text: '# Plan\n[Read](/plan)\n\n| Milestone | Deliverable | Owner | Dependencies | Review |\n| --- | --- | --- | --- | --- |\n| First release | A useful founder journey | Founder | Approved prototype | Ready for a person |',
                      },
                    ],
                  }}
                />
              </div>
            </I18nProvider>,
          );
          await page.setContent(
            `<!doctype html><html dir="${locale === 'ar-XB' ? 'rtl' : 'ltr'}" data-mode="${mode}"><head><style>${toCss(theme)} body { margin: 0; }</style></head><body>${markup}</body></html>`,
          );
          const region = page.getByRole('region');
          expect(await region.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          const card = page.locator('ol > li > div').first();
          const sizes = await card.evaluate((el) => {
            const list = el.closest('ol');
            if (!list) throw new Error('Missing chat list');
            const style = getComputedStyle(list);
            return {
              card: el.getBoundingClientRect().width,
              column:
                list.clientWidth -
                Number.parseFloat(style.paddingInlineStart) -
                Number.parseFloat(style.paddingInlineEnd),
            };
          });
          expect(sizes.card).toBeCloseTo(sizes.column, 0);
          expect(await region.evaluate((el) => getComputedStyle(el).borderInlineEndWidth)).toBe(
            '1px',
          );
          await region.focus();
          expect(await region.evaluate((el) => document.activeElement === el)).toBe(true);
          const before = await region.evaluate((el) => el.scrollLeft);
          await page.keyboard.press(locale === 'ar-XB' ? 'ArrowLeft' : 'ArrowRight');
          await expect
            .poll(async () =>
              region.evaluate((el, initial) => Math.abs(el.scrollLeft - initial), before),
            )
            .toBeGreaterThan(0);
          await region.evaluate((el) => {
            el.scrollLeft =
              document.documentElement.dir === 'rtl' ? -el.scrollWidth : el.scrollWidth;
          });
          const last = await page.getByRole('cell').last().boundingBox();
          const box = await region.boundingBox();
          expect(last?.x).toBeGreaterThanOrEqual((box?.x ?? 0) - 1);
          expect((last?.x ?? 0) + (last?.width ?? 0)).toBeLessThanOrEqual(
            (box?.x ?? 0) + (box?.width ?? 0) + 1,
          );
          const link = await page.getByRole('link', { name: 'Read' }).boundingBox();
          expect(link?.width).toBeGreaterThanOrEqual(44);
          expect(link?.height).toBeGreaterThanOrEqual(44);
        }
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
}, 30_000);
