// @vitest-environment node
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { toCss } from '@buffcore/tokens';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../../cli/src/commands/prototype/readable.ts';
import type { LevelChoice } from '../../app/level-choice.tsx';
import { theme } from '../../theme.ts';
import { studioCatalog } from '../i18n/index.ts';
import { LEVELS } from '../types.ts';
import { LevelChoices } from './LevelChoices.tsx';

const cases: (LevelChoice & { readOnly?: boolean })[] = [
  ...LEVELS.map((level) => ({
    proposed: level,
    committed: level,
    effective: level,
    status: 'saved' as const,
  })),
  ...(['pending', 'refused'] as const).flatMap((status) => [
    { proposed: 'auto' as const, committed: 'guide' as const, effective: 'guide' as const, status },
    { proposed: 'guide' as const, committed: 'auto' as const, effective: 'guide' as const, status },
  ]),
  { proposed: 'auto', status: 'unknown' },
  { proposed: 'auto', committed: 'auto', status: 'partial', other: 3 },
  // Skip permission prompts on: its own row and its warning, under the four.
  { proposed: 'auto', committed: 'auto', effective: 'auto', status: 'saved', neverAsk: true },
  { proposed: 'guide', status: 'unknown', readOnly: true },
];

it.each(['en', 'es', 'en-XA', 'ar-XB'])(
  '%s: real choices remain readable and fit phone/desktop in every mode',
  async (locale) => {
    const browser = await launchBrowser();
    try {
      const translator = createI18n({ catalogs: [studioCatalog], locale, pseudo: true });
      const page = await browser.newPage();
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 1100 });
        for (const mode of ['light', 'dark', 'contrast'])
          for (const store of cases) {
            const markup = renderToStaticMarkup(
              <I18nProvider translator={translator}>
                <LevelChoices store={store} onLevel={store.readOnly ? undefined : () => {}} />
              </I18nProvider>,
            );
            await page.setContent(
              `<!doctype html><html dir="${locale === 'ar-XB' ? 'rtl' : 'ltr'}" data-mode="${mode}"><head><style>${toCss(theme)} body { margin: 0; padding: var(--space-4); background: var(--surface-page); } * { box-sizing: border-box; }</style></head><body>${markup}</body></html>`,
            );
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
            ).toBe(true);
            const controls = await page.locator('button').evaluateAll((buttons) =>
              buttons.map((button) => {
                const bounds = button.getBoundingClientRect();
                return {
                  width: bounds.width,
                  height: bounds.height,
                  clipped: button.scrollWidth > button.clientWidth + 1,
                };
              }),
            );
            expect(
              controls.every(
                (button) => button.width >= 44 && button.height >= 44 && !button.clipped,
              ),
            ).toBe(true);
            expect(await unreadableText(page)).toEqual([]);
            if (store.status === 'pending') {
              // A save in flight leaves the choices focusable (busy, not disabled), so focus stays
              // in the sheet and Escape still reaches it.
              const choice = page.locator('fieldset button[aria-pressed]').first();
              await choice.focus();
              expect(await choice.evaluate((button) => button === document.activeElement)).toBe(
                true,
              );
              expect(await choice.getAttribute('aria-disabled')).toBe('true');
            }
          }
      }
    } finally {
      await browser.close();
    }
  },
);
