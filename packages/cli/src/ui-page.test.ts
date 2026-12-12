import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workbenchApi } from '@buffcore/contracts/workbench';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runningCli } from './bundled.ts';
import { launchBrowser } from './commands/prototype/browser.ts';
import { FONT_SHEET, fontFaces } from './commands/ui/fonts.ts';
import { builtPage, bundlePage, pageChunk, pageHtml, pageScript } from './commands/ui/page.ts';

// The run's one studio build stands in for bundling here (src/test/studio-page-setup.ts).
vi.mock('esbuild', () => import('./test/studio-page-replay.ts'));

async function serveStudio(page: Page, script: string, hostLocale?: string) {
  const reads: string[] = [];
  const html = pageHtml('Product').replace('<html>', `<html lang="${hostLocale ?? ''}">`);
  await page.route('http://127.0.0.1:8810/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: html });
    if (path === '/page.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    // Each language besides English is its own chunk, as the real server serves them.
    if (path.startsWith('/chunks/'))
      return route.fulfill({
        contentType: 'text/javascript',
        body: (await pageChunk(path.slice('/chunks/'.length))) ?? '',
      });
    // The page's typefaces are public files, like the real server's /fonts/.
    if (path === FONT_SHEET) return route.fulfill({ contentType: 'text/css', body: fontFaces });
    if (path.startsWith('/fonts/'))
      return route.fulfill({
        contentType: 'font/woff2',
        body: readFileSync(join(runningCli(), 'assets', 'fonts', path.slice('/fonts/'.length))),
      });
    // So is the top bar's mark, like the real server's (brand-mark.ts).
    if (path === workbenchApi.mark)
      return route.fulfill({
        contentType: 'image/png',
        body: readFileSync(join(runningCli(), 'assets', 'brand', 'ape-mark.png')),
      });
    reads.push(path);
    expect(route.request().headers()['x-ape-token']).toBe('test-token');
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        product: { name: 'Built product', branch: 'main' },
        agents: { file: null, found: [] },
        stack: { state: 'stopped', app: '', admin: '', api: '' },
        seeds: [],
        runs: {},
      }),
    });
  });
  return reads;
}

describe('the published studio bundle', () => {
  const cli = mkdtempSync(join(tmpdir(), 'buffcore-br28g-'));
  let browser: Browser;
  beforeAll(async () => {
    mkdirSync(join(cli, 'dist', 'ui'), { recursive: true });
    // This is the same build entry and destination as scripts/bundle.mjs.
    writeFileSync(builtPage(cli), await bundlePage());
    browser = await launchBrowser();
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    // cli is a fresh directory directly under tmpdir with the fixed prefix above.
    rmSync(cli, { recursive: true, force: true });
  });

  it('ships only the adapter copy, leaving synthetic host words in the playground', async () => {
    const script = await pageScript(cli);
    for (const text of [
      'Machine ready',
      'Agent connection',
      'Hours remaining:',
      'host.machine.ready',
      'host.agents.title',
      'host.agents.note',
      'host.usage.title',
      'host.usage.remaining',
    ])
      expect(script).not.toContain(text);
    expect(script).toContain('{name} could not load. You can keep using the studio.');
  });

  it.each([
    { lang: undefined, browserLocale: 'en-US', expected: 'en', hostLocale: undefined },
    { lang: undefined, browserLocale: 'es-MX', expected: 'es', hostLocale: undefined },
    { lang: 'es' as const, browserLocale: 'en-US', expected: 'es', hostLocale: undefined },
    { lang: 'en' as const, browserLocale: 'es-MX', expected: 'en', hostLocale: undefined },
    { lang: undefined, browserLocale: 'en-US', expected: 'es', hostLocale: 'es' },
    { lang: undefined, browserLocale: 'es-MX', expected: 'en', hostLocale: 'en' },
  ])(
    'mounts without --studio: $lang / browser $browserLocale / host $hostLocale',
    async ({ lang, browserLocale, expected, hostLocale }) => {
      const script = await pageScript(cli, lang);
      const page = await browser.newPage({ locale: browserLocale });
      try {
        const reads = await serveStudio(page, script, hostLocale);
        await page.goto('http://127.0.0.1:8810/?token=test-token');
        await page.getByText('Built product', { exact: true }).waitFor();
        const name = expected === 'es' ? 'Servidor de desarrollo' : 'Dev server';
        // This computer's pages sit behind the header's settings gear.
        const settings = expected === 'es' ? 'Ajustes' : 'Settings';
        await page.getByRole('button', { name: settings, exact: true }).click();
        await page.getByRole('button', { name, exact: true }).click();
        await page.getByRole('heading', { name, exact: true }).waitFor();
        expect(await page.locator('html').getAttribute('lang')).toBe(expected);
        expect(await page.title()).toBe(
          expected === 'es' ? 'Estudio de Built product' : 'Built product studio',
        );
        expect(reads).toContain('/api/studio');
        expect(reads).not.toContain('/api/state');
        expect(script).not.toContain('__apeStudio');
      } finally {
        await page.close();
      }
    },
    60_000,
  );
});

describe('host descriptors in the built-in HTML', () => {
  it.each(['', '\u2028\u2029'])(
    'escapes HTML delimiters as JSON data and leaves no sources unchanged (%j)',
    (separators) => {
      const url = `/module.js?q=</script><script>globalThis.injected=true</script>&x="${separators}`;
      const html = pageHtml('Example', { 'top.end': url });
      const data = html.match(
        /<script id="studio-host-parts" type="application\/json">(.*?)<\/script>/,
      )?.[1];
      expect(data).toBeTruthy();
      expect(data).not.toMatch(/[<>&\u2028\u2029]/);
      expect(JSON.parse(data ?? '')).toEqual({ 'top.end': url });
      expect(html).not.toContain('<script>globalThis');
      expect(pageHtml('Example')).not.toContain('studio-host-parts');
    },
  );
});
