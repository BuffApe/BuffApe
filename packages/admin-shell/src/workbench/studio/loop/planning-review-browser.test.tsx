import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { toCss } from '@buffcore/tokens';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { launchBrowser } from '../../../../../cli/src/commands/prototype/browser.ts';
import { theme } from '../../theme.ts';
import { studioCatalog } from '../i18n/index.ts';
import { BriefPage } from './BriefPage.tsx';

it.each(['en', 'es'])(
  '%s: Brief file disclosure and all 47 choices work by keyboard in Chromium',
  async (locale) => {
    const translator = createI18n({ catalogs: [studioCatalog], locale });
    const files = Array.from({ length: 47 }, (_, i) => `plan/changes/C-${i + 1}.md`);
    const markup = renderToStaticMarkup(
      <I18nProvider translator={translator}>
        <BriefPage
          sample={studioSample}
          draft={{
            review: {
              phase: 'preview',
              files: files.slice(0, 1),
              candidates: files,
              toggle: () => {},
              confirm: () => {},
              reload: () => {},
            },
          }}
        />
      </I18nProvider>,
    );
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 1000 } });
      await page.setContent(
        `<!doctype html><html lang="${locale}"><style>${toCss(theme)} body { background: var(--surface-page); color: var(--text-body); } * {box-sizing: border-box}</style><body>${markup}</body></html>`,
      );
      // Details is closed by default: open it, as a person would.
      await page.evaluate(() => {
        for (const region of document.querySelectorAll('section[hidden]'))
          region.removeAttribute('hidden');
      });
      const details = page.locator('details').filter({ has: page.locator('input[type=checkbox]') });
      const summary = details.locator('summary');
      expect(await details.getAttribute('open')).toBeNull();
      await summary.focus();
      await page.keyboard.press('Enter');
      expect(await details.getAttribute('open')).not.toBeNull();
      const checks = details.getByRole('checkbox');
      expect(await checks.count()).toBe(47);
      await checks.last().focus();
      await page.keyboard.press('Space');
      expect(await checks.last().isChecked()).toBe(true);
      const list = details.locator('ul');
      const bounds = await list.evaluate((el) => ({
        height: el.clientHeight,
        scrollHeight: el.scrollHeight,
        scrollTop: el.scrollTop,
      }));
      expect(bounds.scrollHeight).toBeGreaterThan(bounds.height);
      expect(bounds.scrollTop).toBeGreaterThan(0);
      await summary.focus();
      await page.keyboard.press('Space');
      expect(await details.getAttribute('open')).toBeNull();
    } finally {
      await browser.close();
    }
  },
);

it('shows that the long list scrolls and keeps the short side panel short in Chromium', async () => {
  const translator = createI18n({ catalogs: [studioCatalog], locale: 'en' });
  const files = Array.from({ length: 47 }, (_, i) => `plan/changes/C-${i + 1}.md`);
  const markup = renderToStaticMarkup(
    <I18nProvider translator={translator}>
      <BriefPage
        sample={studioSample}
        draft={{
          review: {
            phase: 'preview',
            files: files.slice(0, 1),
            candidates: files,
            toggle: () => {},
            confirm: () => {},
            reload: () => {},
          },
        }}
      />
    </I18nProvider>,
  ).replace('<details>', '<details open>');
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    await page.setContent(
      `<!doctype html><html lang="en"><style>${toCss(theme)} body { background: var(--surface-page); } * {box-sizing: border-box}</style><body>${markup}</body></html>`,
    );
    // Details is closed by default: open it, as a person would.
    await page.evaluate(() => {
      for (const region of document.querySelectorAll('section[hidden]'))
        region.removeAttribute('hidden');
    });
    // The save's file list: the first fold, above the brief's own folded sections.
    const list = page.locator('details ul').first();
    // Shades at the list's edges travel with the rows (`local`) over fixed ones (`scroll`).
    const attachment = await list.evaluate((el) => getComputedStyle(el).backgroundAttachment);
    expect(attachment).toContain('local');
    expect(attachment).toContain('scroll');
    const [files, outside] = await page
      .locator('section[aria-label="Files for this save"] > div > section')
      .evaluateAll((panels) => panels.map((panel) => panel.getBoundingClientRect()));
    expect(outside?.top).toBe(files?.top);
    expect(outside?.height ?? 0).toBeLessThan((files?.height ?? 0) / 2);
  } finally {
    await browser.close();
  }
});
