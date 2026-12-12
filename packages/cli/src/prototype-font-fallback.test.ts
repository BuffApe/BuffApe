import { readFile } from 'node:fs/promises';
import { themes } from '@buffcore/tokens';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser, openScene } from './commands/prototype/browser.ts';
import * as fonts from './commands/prototype/fonts.ts';
import { adviceBudget, renderScene } from './commands/prototype/scene-render.ts';
import { chromiumInstalled } from './test/prototype-browser.ts';

const read = (name: string) =>
  readFile(new URL(`../../../apps/playground/design/fonts/${name}`, import.meta.url));
const inter = await read('InterVariable.woff2');
const arabic = await read('NotoSansArabic-Regular.ttf');
const face = (family: string, bytes: Buffer, type: string) =>
  `@font-face{font-family:${family};src:url(data:${type};base64,${bytes.toString('base64')})}`;
const interFace = face('Inter', inter, 'font/woff2');
const arabicFace = face('"Noto Sans Arabic"', arabic, 'font/ttf');
const stack = 'p{font-family:Inter,"Noto Sans Arabic",sans-serif}';
const ARABIC = '<p>يحفظ المنتج الملفات والملاحظات</p>';

const theme = (script: 'arabic' | 'latin') => ({
  ...themes.neutral,
  font: {
    ...themes.neutral.font,
    body: ['Inter'] as const,
    display: ['ui-serif'] as const,
    mono: ['monospace'] as const,
    fallbacks: {
      ...themes.neutral.font.fallbacks,
      arabic: 'Arabic Elsewhere',
      latin: 'Latin Elsewhere',
      [script]: 'Noto Sans Arabic',
    },
  },
});

describe.skipIf(!chromiumInstalled)('a bundled script fallback in the font check', () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await launchBrowser();
  });
  afterAll(async () => {
    await browser?.close();
  });

  async function hints(css: string, script: 'arabic' | 'latin' = 'arabic') {
    let found: string[] = [];
    await renderScene(browser, { width: 390, height: 844 }, 'fonts', undefined, async (page) => {
      await page.route('**/*', (route) =>
        route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: `<!doctype html><html lang="en"><style>${css}</style><div id="root">${ARABIC}</div></html>`,
        }),
      );
      await openScene(page, 'http://scene.test/', 'en');
      const inspect = fonts.watchFonts(page, 'fonts', theme(script));
      if (!inspect) throw new Error('Expected font advice');
      found = (await adviceBudget()(inspect)) ?? [];
    });
    return found;
  }

  it("accepts Arabic text drawn by the product's own Arabic fallback that its stack names", async () => {
    expect(await hints(interFace + arabicFace + stack)).toEqual([]);
  }, 60_000);

  it('still hints when the fallback is not bundled, so a platform font draws the text', async () => {
    expect(await hints(interFace + stack)).toEqual([expect.stringMatching(/instead of "Inter"/)]);
  }, 60_000);

  it("still hints when the bundled face is declared for another script than the text's", async () => {
    expect(await hints(interFace + arabicFace + stack, 'latin')).toEqual([
      expect.stringMatching(/in "Noto Sans Arabic" instead of "Inter"/),
    ]);
  }, 60_000);
});
