import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { toCss } from '@buffcore/tokens';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { launchBrowser } from '../../../../../cli/src/commands/prototype/browser.ts';
import { theme } from '../../theme.ts';
import { studioCatalog } from '../i18n/index.ts';
import { ProtoJourneys } from './ProtoJourneys.tsx';

describe.each(['en', 'es'])('%s journey playback alignment in Chromium', (locale) => {
  it.each([288, 358, 1440])(
    'centres the status with Play at %i px',
    async (width) => {
      const translator = createI18n({ catalogs: [studioCatalog], locale });
      const name = locale === 'en' ? 'Journey' : 'Recorrido';
      const markup = renderToStaticMarkup(
        <I18nProvider translator={translator}>
          <ProtoJourneys
            step={0}
            onJourney={() => {}}
            onPlayer={() => {}}
            sample={{
              journeys: [
                {
                  role: 'Member',
                  where: 'app',
                  journeys: [
                    {
                      id: 'journey',
                      name,
                      steps: ['Open', 'Write', 'Save'],
                      data: '',
                    },
                  ],
                },
              ],
            }}
          />
        </I18nProvider>,
      );
      const browser = await launchBrowser();
      try {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        for (const mode of ['light', 'dark']) {
          await page.setContent(
            `<!doctype html><html lang="${locale}" data-mode="${mode}"><head><style>${toCss(theme)} body { margin: 0; } * { box-sizing: border-box; }</style></head><body>${markup}</body></html>`,
          );
          const status = page.locator('strong').filter({ hasText: name }).locator('..');
          const play = page.getByRole('button', {
            name: translator.t(locale, 'studio.loop.proto.play'),
            exact: true,
          });
          const statusBox = await status.boundingBox();
          const playBox = await play.boundingBox();
          if (!statusBox || !playBox) throw new Error('Missing playback bounds');
          expect(
            Math.abs(statusBox.y + statusBox.height / 2 - playBox.y - playBox.height / 2),
          ).toBeLessThanOrEqual(1);
          expect(statusBox.x + statusBox.width).toBeLessThanOrEqual(playBox.x);
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        }
      } finally {
        await browser.close();
      }
    },
    30_000,
  );
});
