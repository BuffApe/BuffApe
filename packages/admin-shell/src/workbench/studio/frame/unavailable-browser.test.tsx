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

const entry = `
import { createRoot } from 'react-dom/client';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { studioSample } from '../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from './src/i18n/index.ts';
import { studioCatalog } from './src/workbench/studio/i18n/index.ts';
import { StudioPlaces } from './src/workbench/app/places.ts';
import { BUILT_PLACES } from './src/workbench/app/built-places.ts';
import { StudioFrame } from './src/workbench/studio/frame/StudioFrame.tsx';
import { AgentsPage } from './src/workbench/studio/loop/AgentsPage.tsx';
const translator = createI18n({ catalogs: [adminCatalog, studioCatalog],
  locale: document.documentElement.lang, pseudo: true });
const state = { product: studioSample.product, agents: { file: null, found: [] },
  stack: { state: 'stopped', app: '', admin: '', api: '' }, runs: {}, seeds: [] };
const action = () => { document.documentElement.dataset.actions = 'changed'; };
createRoot(document.getElementById('root')).render(
  <I18nProvider translator={translator}>
    <StudioPlaces state={state} page="agents">
      <StudioFrame product={studioSample.product} level="guide" rail={{form:'loop',stage:'brief'}}
        page="agents" dark={document.documentElement.dataset.mode === 'dark'} places={BUILT_PLACES}
        onGo={action} panelOpen={false} agent={{name:'Fixture',about:'',messages:[]}}>
        <AgentsPage sample={studioSample} onAction={action} />
      </StudioFrame>
    </StudioPlaces>
  </I18nProvider>);
`;

type Browser = Awaited<ReturnType<typeof launchBrowser>>;
type Esbuild = {
  build: (o: object) => Promise<{ outputFiles: { text: string }[] }>;
  stop: () => void;
};

// The browser and the bundle are paid for once per file; each test is one width, locale and mode.
let esbuild: Esbuild;
let browser: Browser;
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
  const output = built.outputFiles[0];
  if (!output) throw new Error('the studio bundle has no output');
  bundle = output.text;
});

afterAll(async () => {
  await browser?.close();
  esbuild?.stop();
});

async function readsServedReasons(width: number, locale: string, mode: string) {
  const page = await browser.newPage({ viewport: { width, height: 1100 }, hasTouch: true });
  // Every action is local and takes milliseconds; 10 s is far above that, and a regression
  // (a missing control or reason) then fails in 10 s rather than the 30 s default.
  page.setDefaultTimeout(10_000);
  try {
    const translator = createI18n({
      catalogs: [adminCatalog, studioCatalog],
      locale,
      pseudo: true,
    });
    const t = (key: string, values?: Record<string, string>) => translator.t(locale, key, values);
    await page.setContent(`<!doctype html><html lang="${locale}" dir="${locale === 'ar-XB' ? 'rtl' : 'ltr'}"
        data-mode="${mode}"><head><style>${toCss(theme)}${BASE_CSS}</style></head>
        <body><div id="root"></div></body></html>`);
    await page.addScriptTag({ content: bundle });
    await page.getByRole('heading', { name: t('studio.frame.page.agents'), exact: true }).waitFor();
    await expect
      .poll(() => page.locator('[data-layout]').getAttribute('data-layout'))
      .toBe(width === 390 ? 'narrow' : width === 1040 ? 'mid' : 'wide');
    // The header is one quiet row with no disclosures; Help and the computer's pages are in Settings.
    expect(await page.locator('header fieldset').count()).toBe(0);
    expect(await page.locator('fieldset').count()).toBe(0);
    // The agent policies are plain lines: nothing to press, nothing that only looks switchable.
    expect(await page.getByRole('switch').count()).toBe(0);
    expect(await page.locator('html').getAttribute('data-actions')).toBeNull();
    // The studio keeps its design's status colors (its theme's allow); every other word is checked.
    expect(
      await unreadableText(page, setAsideWords(theme, mode)),
      `${width} ${locale} ${mode}`,
    ).toEqual([]);
    if (width === 390) await page.getByRole('tab', { name: t('studio.frame.narrow.loop') }).tap();
    const liveName = t('studio.frame.page.live');
    if (width === 1040) {
      // The collapsed rail keeps Live to one row; its reason is described, not drawn.
      expect(
        await page
          .getByRole('button', { name: t('studio.unavailable.why', { control: liveName }) })
          .count(),
      ).toBe(0);
      const row = page.getByRole('button', { name: liveName, exact: true });
      expect(await row.isDisabled()).toBe(true);
      const item = await row.evaluate((el) => el.closest('li')?.getBoundingClientRect());
      expect(item?.height, `${locale} ${mode}: collapsed Live height`).toBeLessThan(120);
      expect(item?.height).toBeGreaterThanOrEqual(44);
      const described = await row.evaluate(
        (el) => document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent,
      );
      expect(described).toContain(t('studio.unavailable.cause.notBuilt'));
      expect(described).toContain(t('studio.unavailable.reason.setup'));
    } else {
      // The small "why" beside Live opens its reason in place; the Live row itself stays disabled.
      const why = page.getByRole('button', {
        name: t('studio.unavailable.why', { control: liveName }),
        exact: true,
      });
      await why.scrollIntoViewIfNeeded();
      expect(await why.getAttribute('aria-expanded')).toBe('false');
      const row = page.getByRole('button', { name: liveName, exact: true });
      expect(await row.isDisabled()).toBe(true);
      const box = await why.boundingBox();
      // The studio's own smallest control (its design's 36 px small buttons), not a product's 44.
      const least = theme.size['control-sm'];
      expect(box?.width, `${width} ${locale} ${mode}: why width`).toBeGreaterThanOrEqual(least);
      expect(box?.height, `${width} ${locale} ${mode}: why height`).toBeGreaterThanOrEqual(least);
      await why.focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => why.getAttribute('aria-expanded')).toBe('true');
      const reason = page.locator(`#${await why.getAttribute('aria-controls')}`);
      expect(await reason.isVisible()).toBe(true);
      expect(await reason.textContent()).toContain(t('studio.unavailable.cause.notBuilt'));
      expect(await reason.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.keyboard.press('Space');
      await expect.poll(() => why.getAttribute('aria-expanded')).toBe('false');
      await why.tap();
      expect(await reason.isVisible()).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (width === 390)
      expect(await unreadableText(page), `${width} ${locale} ${mode} loop`).toEqual([]);
  } finally {
    await page.close();
  }
}

for (const width of [390, 1040, 1440]) {
  for (const locale of ['en', 'es', 'en-XA', 'ar-XB']) {
    for (const mode of ['light', 'dark']) {
      it(`reads served reasons with keyboard and touch and fits narrow text at ${width} in ${locale} (${locale === 'ar-XB' ? 'rtl' : 'ltr'}), ${mode}`, () =>
        readsServedReasons(width, locale, mode));
    }
  }
}
