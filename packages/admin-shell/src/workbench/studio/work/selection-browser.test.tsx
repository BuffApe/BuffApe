// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../../../cli/src/commands/prototype/browser.ts';
import { bundlePage, pageChunk, pageHtml } from '../../../../../cli/src/commands/ui/page.ts';
import { loopFacts } from '../../app/test/loop-fixture.tsx';

let script: string;
let browser: Awaited<ReturnType<typeof launchBrowser>>;
beforeAll(async () => {
  script = await bundlePage();
  browser = await launchBrowser();
}, 60_000);
afterAll(async () => browser?.close());

it.each([
  ['en', 'Choose C-006 Notes', 'Clear selection'],
  ['es', 'Elegir C-006 Notes', 'Quitar selección'],
])(
  '%s: the existing native button selects by Enter and Space',
  async (locale, name, clear) => {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const state = JSON.parse(JSON.stringify(loopFacts()).replaceAll('C-001', 'C-006'));
    state.product.branch = 'main';
    await page.route('http://studio.test/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: pageHtml('Fixture').replace('<html>', `<html lang="${locale}">`),
        });
      if (path === '/page.js')
        return route.fulfill({ contentType: 'text/javascript', body: script });
      // The page's chunks: shared code and each language besides English.
      if (path.startsWith('/chunks/'))
        return route.fulfill({
          contentType: 'text/javascript',
          body: (await pageChunk(path.slice('/chunks/'.length))) ?? '',
        });
      return route.fulfill({ json: path === '/api/studio' ? state : {} });
    });
    try {
      await page.goto('http://studio.test/?token=fixture#/work');
      await page.getByRole('article', { name: 'C-006 Notes' }).waitFor();
      expect(await page.locator('[data-selected-change]').count()).toBe(0);
      const button = page.getByRole('button', { name, exact: true });
      for (const key of ['Enter', 'Space']) {
        await button.focus();
        await page.keyboard.press(key);
        await page.locator('[data-selected-change="C-006"]').waitFor();
        expect(await button.getAttribute('aria-pressed')).toBe('true');
        await page.getByRole('button', { name: clear, exact: true }).click();
        expect(await page.locator('[data-selected-change]').count()).toBe(0);
      }
    } finally {
      await page.close();
    }
  },
  30_000,
);
