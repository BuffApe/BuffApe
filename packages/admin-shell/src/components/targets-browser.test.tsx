// @vitest-environment node
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { themes, toCss } from '@buffcore/tokens';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import en from '../../../../apps/playground/prototype/0811/fu48d/words.en.ts';
import es from '../../../../apps/playground/prototype/0811/fu48d/words.es.ts';
import { launchBrowser } from '../../../cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../cli/src/commands/prototype/readable.ts';
import { BASE_CSS } from '../base-css.ts';
import { adminCatalog } from '../i18n/index.ts';
import { theme } from '../workbench/theme.ts';
import { AdminFrame, TopBar } from './AdminFrame.tsx';
import { DataList } from './DataList.tsx';
import { Page } from './Page.tsx';
import { Tabs } from './Tabs.tsx';

it('keeps a long display name readable inside the phone viewport', async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 640 } });
    const translator = createI18n({ locale: 'en', catalogs: [adminCatalog] });
    const product = 'ExampleName'.repeat(6);
    const html = renderToStaticMarkup(
      <I18nProvider translator={translator}>
        <AdminFrame
          topBar={
            <TopBar product={product} env="production" railCollapsed onToggleRail={() => {}} />
          }
        >
          <Page title="Notes" />
        </AdminFrame>
      </I18nProvider>,
    );
    await page.setContent(
      `<html><head><style>${toCss(themes.neutral)}${BASE_CSS}</style></head><body>${html}</body></html>`,
    );
    const heading = page.getByRole('banner').getByText(product, { exact: true });
    expect(await heading.innerText()).toBe(product);
    expect(await heading.getAttribute('translate')).toBe('no');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    expect(await unreadableText(page)).toEqual([]);
  } finally {
    await browser.close();
  }
}, 120_000);

it('fills the viewport on a short page and grows with document scroll on a long page', async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
    const translator = createI18n({ locale: 'en', catalogs: [adminCatalog] });
    for (const rows of [1, 80]) {
      const html = renderToStaticMarkup(
        <I18nProvider translator={translator}>
          <AdminFrame
            topBar={
              <TopBar product="Example" env="production" railCollapsed onToggleRail={() => {}} />
            }
            rail={<nav aria-label="Sections" />}
          >
            <Page title="Notes" actionBar={<button type="button">Save</button>}>
              {Array.from({ length: rows }, (_, index) => `Note ${index + 1}`).map((note) => (
                <div key={note}>{note}</div>
              ))}
              <button type="button">Add a note</button>
            </Page>
          </AdminFrame>
        </I18nProvider>,
      );
      await page.setContent(
        `<html><head><style>${toCss(themes.neutral)}${BASE_CSS}</style></head><body>${html}</body></html>`,
      );
      const frame = page.locator('.ac-admin-frame');
      const main = page.locator('main');
      expect(await main.evaluate((element) => getComputedStyle(element).overflowY)).toBe('visible');
      const last = page.getByRole('button', { name: 'Save' });
      const height = (await frame.boundingBox())?.height;
      if (rows === 1) {
        expect(height).toBe(600);
        expect(await last.evaluate((button) => button.getBoundingClientRect().bottom)).toBe(600);
      } else {
        expect(height).toBeGreaterThan(600);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
        for (const control of [last, page.getByRole('button', { name: 'Add a note' })]) {
          const end = await control.boundingBox();
          expect(end?.y).toBeGreaterThanOrEqual(0);
          expect((end?.y ?? 0) + (end?.height ?? 0)).toBeLessThanOrEqual(600);
          expect(
            await control.evaluate((button) => {
              const { x, y, width, height } = button.getBoundingClientRect();
              return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
            }),
          ).toBe(true);
        }
        expect(await main.evaluate((element) => element.scrollTop)).toBe(0);
      }
    }
  } finally {
    await browser.close();
  }
}, 120_000);

/** The approved labels against served components, without a dev server or database. */
function markup(locale: string, state: string) {
  const translator = createI18n({ locale, catalogs: [{ en, es }], pseudo: true });
  const t = translator.forLocale(locale);
  const label = (key: string) => t(`fu48.${state === 'long' ? 'long.' : ''}${key}`);
  return renderToStaticMarkup(
    <I18nProvider translator={translator}>
      <main style={{ padding: 'var(--space-4)', display: 'grid', gap: 'var(--space-3)' }}>
        {[
          ['app', 'console', 'data'],
          ['setup', 'chats', 'history'],
          ['preview', 'comments'],
        ].map((ids) => (
          <Tabs
            key={ids[0]}
            tabs={ids.map((id) => [id, label(id)] as const)}
            value={ids[0] ?? ''}
            disabled={state === 'disabled'}
          />
        ))}
        <DataList
          label={t('fu48.work')}
          narrow="scroll"
          cols={[{ k: label('name') }, { k: label('status') }]}
          rows={[]}
        />
      </main>
    </I18nProvider>,
  );
}

it('served tab and sort targets fit long labels at both widths with readable text in every mode', async () => {
  const browser = await launchBrowser();
  let targets = 0;
  try {
    const page = await browser.newPage();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1100 });
      for (const locale of ['en', 'es', 'en-XA', 'ar-XB'])
        for (const mode of ['light', 'dark', 'contrast'])
          for (const state of ['default', 'long', 'disabled']) {
            await page.setContent(
              `<html dir="${locale === 'ar-XB' ? 'rtl' : 'ltr'}" data-mode="${mode}"><head><style>${toCss(theme)}
              body { margin:0; font-family:var(--font-body); color:var(--text-body); background:var(--surface-panel) }
              </style></head><body>${markup(locale, state)}</body></html>`,
            );
            const boxes = await page
              .locator('[role="tab"], [role="columnheader"] button')
              .evaluateAll((elements) =>
                elements.map((element) => {
                  const box = element.getBoundingClientRect();
                  const range = document.createRange();
                  range.selectNodeContents(element);
                  return {
                    width: box.width,
                    height: box.height,
                    inside: box.left >= 0 && box.right <= innerWidth,
                    textInside: Array.from(range.getClientRects()).every(
                      (text) =>
                        text.left >= box.left - 1 &&
                        text.right <= box.right + 1 &&
                        text.top >= box.top - 1 &&
                        text.bottom <= box.bottom + 1,
                    ),
                  };
                }),
              );
            expect(boxes).toHaveLength(10);
            for (const box of boxes) {
              expect(box.width).toBeGreaterThanOrEqual(44);
              expect(box.height).toBeGreaterThanOrEqual(44);
              expect(box.inside).toBe(true);
              expect(box.textInside).toBe(true);
              targets++;
            }
            expect(await unreadableText(page)).toEqual([]);
            expect(
              await page.getByRole('tablist').evaluateAll((lists) =>
                lists.every((list) => {
                  const boxes = Array.from(list.children).map((child) =>
                    child.getBoundingClientRect(),
                  );
                  return boxes.every((a, i) =>
                    boxes
                      .slice(i + 1)
                      .every(
                        (b) =>
                          a.right <= b.left ||
                          b.right <= a.left ||
                          a.bottom <= b.top ||
                          b.bottom <= a.top,
                      ),
                  );
                }),
              ),
            ).toBe(true);
            const headings = await page
              .locator('[role="columnheader"] button')
              .evaluateAll((elements) =>
                elements.map((element) => element.getBoundingClientRect().toJSON()),
              );
            if (locale === 'ar-XB') expect(headings[0]?.left).toBeCloseTo(headings[1]?.right ?? -1);
            else expect(headings[0]?.right).toBeCloseTo(headings[1]?.left ?? -1);
          }
    }
    console.info(
      `${targets} served targets checked across 72 states; sizes, text bounds, contrast and collisions passed`,
    );
  } finally {
    await browser.close();
  }
}, 60_000);

it.each([
  { width: 390, dir: 'ltr' },
  { width: 390, dir: 'rtl' },
  { width: 1440, dir: 'ltr' },
  { width: 1440, dir: 'rtl' },
])(
  'aligns mixed-width columns with touching sort targets at $width px in $dir',
  async ({ width, dir }) => {
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({ viewport: { width, height: 1100 } });
      const html = renderToStaticMarkup(
        <DataList
          narrow="scroll"
          cols={[{ k: 'Name', w: '100px' }, { k: 'Count', w: '80px', end: true }, { k: 'State' }]}
          rows={[{ id: 'alpha', cells: [{ v: 'Alpha' }, { v: 2 }, { v: 'Healthy' }] }]}
        />,
      );
      await page.setContent(`<html dir="${dir}" data-mode="light"><head><style>${toCss(theme)}
      body { margin:0; font-family:var(--font-body) }
      </style></head><body>${html}</body></html>`);
      const edges = await page
        .locator('[role="columnheader"] button, [role="cell"]')
        .evaluateAll((elements) =>
          elements.map((element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            const box = range.getBoundingClientRect();
            const target = element.getBoundingClientRect();
            return {
              left: box.left,
              right: box.right,
              targetLeft: target.left,
              targetRight: target.right,
            };
          }),
        );
      expect(edges).toHaveLength(6);
      const start = dir === 'ltr' ? 'left' : 'right';
      const end = dir === 'ltr' ? 'right' : 'left';
      for (let i = 0; i < 3; i++) {
        const edge = i === 1 ? end : start;
        expect(edges[i]?.[edge]).toBeCloseTo(edges[i + 3]?.[edge] ?? -1, 1);
        if (i < 2) {
          const gap =
            dir === 'ltr'
              ? (edges[i + 1]?.targetLeft ?? -1) - (edges[i]?.targetRight ?? -1)
              : (edges[i]?.targetLeft ?? -1) - (edges[i + 1]?.targetRight ?? -1);
          expect(Math.abs(gap)).toBeLessThanOrEqual(1);
        }
      }
    } finally {
      await browser.close();
    }
  },
);
