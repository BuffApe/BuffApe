import { fileURLToPath } from 'node:url';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'vite';
import { expect, it } from 'vitest';
import { BASE_CSS } from '../../../../../packages/admin-shell/src/base-css.ts';
import { launchBrowser } from '../../../../../packages/cli/src/commands/prototype/browser.ts';
import scenes from '../../../prototype/scenes.ts';
import en from '../i18n/en.ts';
import es from '../i18n/es.json' with { type: 'json' };
import { DisclosureScene } from './DisclosureScene.tsx';
import { disclosureScenes } from './disclosure-scenes.ts';

it.each(disclosureScenes)('$key renders its sample props in English and Spanish', (scene) => {
  for (const locale of ['en', 'es']) {
    const translator = createI18n({ catalogs: [{ en, es }], locale });
    const html = renderToStaticMarkup(
      <I18nProvider translator={translator}>
        <DisclosureScene {...scene.props} />
      </I18nProvider>,
    );
    expect(html).toContain(locale === 'en' ? 'Dependencies' : 'Dependencias');
    expect(html).toContain(
      `aria-expanded="${'defaultOpen' in scene.props && !!scene.props.defaultOpen}"`,
    );
    expect(html).toContain(locale === 'en' ? 'Dependency 1' : 'Dependencia 1');
    expect(html).not.toContain('playground.disclosure.');
    // Only the show-more row cancels the list's padding, aligning its trigger with the bullet gutter.
    expect(
      html.includes(
        '<li style="list-style-type:none;margin-inline-start:calc(-1 * var(--space-5))">',
      ),
    ).toBe('previewItems' in scene.props);
  }
});

it('registers all seven states, a real 338-row region, twelve more items and a phone frame', () => {
  expect(disclosureScenes).toHaveLength(7);
  expect(scenes.scenes.filter((scene) => scene.key.startsWith('disclosure-'))).toHaveLength(7);
  expect(
    disclosureScenes.find((scene) => scene.key === 'disclosure-long')?.props.items,
  ).toHaveLength(338);
  const more = disclosureScenes.find((scene) => scene.key === 'disclosure-more');
  expect(more?.props.items).toHaveLength(12);
  expect(more?.props).toMatchObject({ count: 12, previewItems: expect.any(Array) });
  expect(disclosureScenes.find((scene) => scene.key === 'disclosure-phone')).toMatchObject({
    frame: 'phone',
  });
  expect(disclosureScenes.find((scene) => scene.key === 'disclosure-rtl')?.props).toMatchObject({
    dir: 'rtl',
  });
});

async function disclosureScript() {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const result = await build({
      configFile: false,
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"' },
      build: {
        write: false,
        minify: false,
        lib: {
          entry: fileURLToPath(new URL('./test/disclosure-browser.tsx', import.meta.url)),
          formats: ['iife'],
          name: 'DisclosureTest',
        },
      },
    });
    return [result]
      .flat()
      .flatMap((output) => ('output' in output ? output.output : []))
      .filter((output) => output.type === 'chunk')
      .map((output) => output.code)
      .join('\n');
  } finally {
    process.env.NODE_ENV = previous;
  }
}

it('Enter and Space toggle once, retain summary focus and mirror the closed chevron in Chromium', async () => {
  const script = await disclosureScript();
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setContent(`<style>${BASE_CSS}</style><div id="root"></div>`);
    await page.addScriptTag({ content: script });
    const button = page.getByRole('button', { name: 'Details', exact: true });
    await button.waitFor({ timeout: 5_000 }).catch(() => {
      throw new Error(errors.join('\n') || 'Disclosure fixture did not render');
    });
    await page.waitForFunction(() => document.activeElement?.tagName === 'BUTTON');
    expect(await button.evaluate((element) => element.matches(':focus-visible'))).toBe(true);
    await button.press('Enter');
    expect(await button.getAttribute('aria-expanded')).toBe('true');
    expect(await page.getByRole('region', { name: 'Details' }).isVisible()).toBe(true);
    await button.press('Space');
    expect(await button.getAttribute('aria-expanded')).toBe('false');
    expect(await page.getByRole('region').count()).toBe(0);
    expect(await button.evaluate((element) => element === document.activeElement)).toBe(true);
    await page
      .locator('[data-disclosure-focus]')
      .evaluate((element) => element.setAttribute('dir', 'rtl'));
    expect(
      await button.locator('svg').evaluate((element) => getComputedStyle(element).transform),
    ).toBe('matrix(-1, 0, 0, 1, 0, 0)');
    await button.press('Enter');
    expect(
      await button.locator('svg').evaluate((element) => getComputedStyle(element).transform),
    ).toBe('none');
  } finally {
    await browser.close();
  }
}, 60_000);
