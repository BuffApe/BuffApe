import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { contrastRatio, toCss } from '@buffcore/tokens';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { files } from '../../../../../../apps/playground/prototype/0811/fu42d/store.ts';
import en from '../../../../../../apps/playground/prototype/0811/fu42d/words.en.ts';
import es from '../../../../../../apps/playground/prototype/0811/fu42d/words.es.ts';
import { launchBrowser } from '../../../../../cli/src/commands/prototype/browser.ts';
import { theme } from '../../theme.ts';
import { studioCatalog } from '../i18n/index.ts';
import { SaveStep, type StepSave } from './SaveStep.tsx';

// The approved drawing's long copy stresses the served layout without changing the save flow.
const catalog = (words: typeof en) => ({
  'studio.loop.planning.save.title': words['fu42.warning'],
  'studio.loop.planning.save.what': words['fu42.explanation'],
  'studio.loop.planning.save.button': words['fu42.action'],
});

it.each(['en', 'es', 'en-XA', 'ar-XB'])(
  '%s: served save warning stacks at 390 and retains its row at 1440',
  async (locale) => {
    const browser = await launchBrowser();
    try {
      const translator = createI18n({
        catalogs: [studioCatalog, { en: catalog(en), es: catalog(es) }],
        locale,
        pseudo: true,
      });
      for (const width of [390, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 1100 } });
        page.setDefaultTimeout(2000);
        for (const mode of ['light', 'dark']) {
          for (const state of ['unsaved', 'writing', 'saving', 'unknown'] as const) {
            const save: StepSave = { state, files, branch: 'main' };
            const markup = renderToStaticMarkup(
              <I18nProvider translator={translator}>
                <main style={{ padding: 'var(--space-4)' }}>
                  <SaveStep save={save} agent="Codex" onSave={() => undefined} />
                </main>
              </I18nProvider>,
            );
            await page.setContent(
              `<!doctype html><html dir="${locale === 'ar-XB' ? 'rtl' : 'ltr'}" data-mode="${mode}"><head><style>${toCss(theme)} body { margin: 0; background: var(--surface-page); } * { box-sizing: border-box; }</style></head><body>${markup}</body></html>`,
            );
            const card = page.getByRole('status');
            const title = card.locator('strong');
            const explanation = card.getByText(
              translator.t(locale, 'studio.loop.planning.save.what'),
              { exact: true },
            );
            const button = card.getByRole('button');
            if (state !== 'unknown')
              expect(await card.locator('details').getAttribute('open')).toBeNull();
            const titleBox = await title.boundingBox();
            const explanationBox = await explanation.boundingBox();
            const actionBox = await button.boundingBox();
            if (!titleBox || !explanationBox || !actionBox) throw new Error('Missing save bounds');
            if (width === 390) {
              expect(actionBox.y).toBeGreaterThanOrEqual(explanationBox.y + explanationBox.height);
            } else {
              expect(Math.abs(actionBox.y - titleBox.y)).toBeLessThan(1);
            }
            const boxes = await card.locator('strong, summary, ul, p, button').evaluateAll((els) =>
              els
                .filter((el) => el.checkVisibility())
                .map((el) => {
                  const r = el.getBoundingClientRect();
                  return { x: r.x, y: r.y, right: r.right, bottom: r.bottom };
                }),
            );
            for (const [i, a] of boxes.entries())
              for (const b of boxes.slice(i + 1))
                expect(a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y).toBe(
                  true,
                );
            expect(actionBox.width).toBeGreaterThanOrEqual(44);
            expect(actionBox.height).toBeGreaterThanOrEqual(44);
            expect(await button.isDisabled()).toBe(state === 'writing' || state === 'saving');
            expect(await card.locator('li').allTextContents()).toEqual(
              state === 'unknown' ? [] : [...files],
            );
            expect(
              await card.locator('li, strong, p, button').evaluateAll((els) =>
                els.every((el) => {
                  const r = el.getBoundingClientRect();
                  return el.scrollWidth <= el.clientWidth && r.x >= 0 && r.right <= innerWidth;
                }),
              ),
            ).toBe(true);
            const colors = await card.locator('strong, li, p, button, [id]').evaluateAll((els) =>
              els.map((el) => {
                const style = getComputedStyle(el);
                let node: Element | null = el;
                let background = 'rgba(0, 0, 0, 0)';
                while (node && background === 'rgba(0, 0, 0, 0)') {
                  background = getComputedStyle(node).backgroundColor;
                  node = node.parentElement;
                }
                const hex = (color: string) =>
                  `#${(color.match(/\d+/g) ?? [])
                    .slice(0, 3)
                    .map((n) => Number(n).toString(16).padStart(2, '0'))
                    .join('')}`;
                return { foreground: hex(style.color), background: hex(background) };
              }),
            );
            for (const color of colors)
              expect(contrastRatio(color.foreground, color.background)).toBeGreaterThanOrEqual(4.5);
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
  30_000,
);
