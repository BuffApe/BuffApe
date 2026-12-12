// @vitest-environment node
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createI18n } from '@buffcore/i18n';
import { setAsideWords, toCss } from '@buffcore/tokens';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../../../cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../../cli/src/commands/prototype/readable.ts';
import { BASE_CSS } from '../../../base-css.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { theme } from '../../theme.ts';
import { studioCatalog } from '../i18n/index.ts';

const path = 'C:/products/idea notes';
const snippet = JSON.stringify({ permissions: { additionalDirectories: [path] } }, null, 2);
const entry = `
import { createRoot } from 'react-dom/client';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { adminCatalog } from './src/i18n/index.ts';
import { studioCatalog } from './src/workbench/studio/i18n/index.ts';
import { AgentPanel } from './src/workbench/studio/frame/AgentPanel.tsx';
const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: document.documentElement.lang, pseudo: true });
const messages = [{ from: 'system', text: '', agent: 'Claude Code', detail: ${JSON.stringify(snippet)},
  permission: { path: ${JSON.stringify(path)}, setting: 'permissions.additionalDirectories', file: '.claude/settings.local.json' } }];
const turn = { onRetry: () => { document.documentElement.dataset.retry = 'sent'; },
  onSkip: () => { document.documentElement.dataset.skip = 'sent'; } };
createRoot(document.getElementById('root')).render(<I18nProvider translator={translator}>
  <AgentPanel where="" agent={{ name: 'Claude Code', about: '', messages, turn }} />
</I18nProvider>);
`;

type Esbuild = {
  build: (o: object) => Promise<{ outputFiles: { text: string }[] }>;
  stop: () => void;
};
let esbuild: Esbuild;
let browser: Awaited<ReturnType<typeof launchBrowser>>;
let bundle: string;

beforeAll(async () => {
  esbuild = createRequire(new URL('../../../../../cli/package.json', import.meta.url))('esbuild');
  browser = await launchBrowser();
  const built = await esbuild.build({
    stdin: {
      contents: entry,
      resolveDir: resolve(import.meta.dirname, '../../../..'),
      loader: 'tsx',
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  });
  bundle = built.outputFiles[0]?.text ?? '';
});

afterAll(async () => {
  await browser?.close();
  esbuild?.stop();
});

const cases = [390, 1440].flatMap((width) =>
  ['en', 'es', 'en-XA', 'ar-XB'].flatMap((locale) =>
    ['light', 'dark'].map((mode) => ({ width, locale, mode })),
  ),
);

it.each(cases)(
  'keeps the manual card readable and operable at $width in $locale $mode',
  async ({ width, locale, mode }) => {
    const page = await browser.newPage({ viewport: { width, height: 1200 } });
    page.setDefaultTimeout(2000);
    try {
      const translator = createI18n({
        catalogs: [adminCatalog, studioCatalog],
        locale,
        pseudo: true,
      });
      const t = (key: string) => translator.t(locale, key);
      await page.setContent(
        `<!doctype html><html lang="${locale}" dir="${locale === 'ar-XB' ? 'rtl' : 'ltr'}" data-mode="${mode}"><head><style>${toCss(theme)}${BASE_CSS}</style></head><body><div id="root"></div></body></html>`,
      );
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (text: string) => {
              document.documentElement.dataset.copied = text;
            },
          },
        });
      });
      await page.addScriptTag({ content: bundle });
      const copy = page.getByRole('button', {
        name: t('studio.frame.lines.permission.copy'),
        exact: true,
      });
      await copy.waitFor();
      expect(await page.locator('pre').textContent()).toBe(snippet);
      const retry = page.getByRole('button', {
        name: t('studio.frame.turn.tryAgain'),
        exact: true,
      });
      const skip = page.getByRole('button', {
        name: t('studio.frame.lines.permission.skip'),
        exact: true,
      });
      for (const button of [copy, retry, skip]) {
        expect(await button.isEnabled()).toBe(true);
        const box = await button.boundingBox();
        expect(box?.width).toBeGreaterThanOrEqual(44);
        expect(box?.height).toBeGreaterThanOrEqual(44);
      }
      // The panel's Details comes first, then the card.
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      expect(await copy.evaluate((el) => el === document.activeElement)).toBe(true);
      await page.keyboard.press('Enter');
      await page
        .getByRole('status', { name: '' })
        .filter({ hasText: t('studio.frame.lines.permission.copied') })
        .waitFor();
      expect(await page.locator('html').getAttribute('data-copied')).toBe(snippet);
      await page.keyboard.press('Tab');
      expect(await retry.evaluate((el) => el === document.activeElement)).toBe(true);
      await page.keyboard.press('Enter');
      await page.keyboard.press('Tab');
      expect(await skip.evaluate((el) => el === document.activeElement)).toBe(true);
      await page.keyboard.press('Enter');
      expect(await page.locator('html').getAttribute('data-retry')).toBe('sent');
      expect(await page.locator('html').getAttribute('data-skip')).toBe('sent');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect(await unreadableText(page, setAsideWords(theme, mode))).toEqual([]);
    } finally {
      await page.close();
    }
  },
);
