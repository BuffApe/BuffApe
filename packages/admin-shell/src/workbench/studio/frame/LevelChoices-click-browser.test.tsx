// @vitest-environment node
import { createI18n } from '@buffcore/i18n';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../../../cli/src/commands/prototype/browser.ts';
import { bundlePage, pageChunk, pageHtml } from '../../../../../cli/src/commands/ui/page.ts';
import { studioCatalog } from '../i18n/index.ts';

// The real studio page in headless Chromium, with real clicks: where focus goes when the person
// presses Retry or a level, and whether Escape still closes the sheet while a save runs.
let script: string;
let browser: Awaited<ReturnType<typeof launchBrowser>>;
beforeAll(async () => {
  script = await bundlePage();
  browser = await launchBrowser();
}, 60_000);
afterAll(async () => {
  await browser?.close();
});

it.each(['en', 'es'])(
  '%s: after Retry or a level click, focus stays in the sheet and Escape closes it',
  async (locale) => {
    const t = (key: string) => createI18n({ catalogs: [studioCatalog], locale }).t(locale, key);
    const server = { working: 'guide', committed: 'guide', saves: 0 };
    const page = await browser.newPage();
    await page.route('http://studio.test/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: pageHtml('Fixture').replace('<html>', `<html lang="${locale}">`),
        });
      if (url.pathname === '/page.js')
        return route.fulfill({ contentType: 'text/javascript', body: script });
      // The page's chunks: shared code and each language besides English.
      if (url.pathname.startsWith('/chunks/'))
        return route.fulfill({
          contentType: 'text/javascript',
          body: (await pageChunk(url.pathname.slice('/chunks/'.length))) ?? '',
        });
      if (url.pathname === '/api/level') {
        const { level } = JSON.parse(route.request().postData() ?? '{}');
        server.working = level;
        // The first save is refused at once; the second takes a moment.
        if (++server.saves === 1) return route.fulfill({ status: 409, json: { ok: false } });
        await new Promise((done) => setTimeout(done, 600));
        server.committed = level;
        return route.fulfill({ status: 202, json: { ok: true, commit: 'a'.repeat(40) } });
      }
      const effective = server.working === 'guide' ? 'guide' : server.committed;
      return route.fulfill({
        json: {
          product: { name: 'Fixture', branch: 'main' },
          agents: { file: { default: 'claude', work: {}, level: server.working }, found: [] },
          stack: { state: 'stopped', app: '', admin: '', api: '' },
          runs: {},
          seeds: [],
          committedLevel: server.committed,
          effectiveLevel: effective,
        },
      });
    });
    try {
      await page.goto('http://studio.test/?token=fixture');
      await page.getByRole('button', { name: t('studio.level.choices') }).click();
      // The pill opens its menu; More options opens the full sheet.
      await page.getByRole('button', { name: t('studio.level.menu.more') }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: t('studio.level.level.auto') }).click();
      const retry = dialog.getByRole('button', { name: t('studio.level.retry') });
      await retry.waitFor();
      await retry.click();
      // Retry leaves while its save runs: focus is on the chosen level, inside the sheet.
      const owner = await page.evaluate(() => {
        const el = document.activeElement;
        return {
          inSheet: !!el?.closest('[role="dialog"]'),
          pressed: el?.getAttribute('aria-pressed'),
          body: el === document.body,
        };
      });
      expect(owner).toEqual({ inSheet: true, pressed: 'true', body: false });
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
    } finally {
      await page.close();
    }
  },
  60_000,
);
