import { readFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { defineScenes } from '@buffcore/config';
import { cssFontFamily, themes, toCss } from '@buffcore/tokens';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { launchBrowser, openScene } from './commands/prototype/browser.ts';
import * as fonts from './commands/prototype/fonts.ts';
import { type Advise, adviceBudget, renderScene } from './commands/prototype/scene-render.ts';
import { snapAll } from './commands/prototype/snapshot.ts';
import { browserFixture, chromiumInstalled } from './test/prototype-browser.ts';

const font = await readFile(
  new URL('../../../apps/playground/admin/public/fonts/InterVariable.woff2', import.meta.url),
);
const face = (family: string, descriptors = 'font-weight:100 900') =>
  '@font-face{font-family:' +
  family +
  ';src:url(data:font/woff2;base64,' +
  font.toString('base64') +
  ');' +
  descriptors +
  '}';
const html = (css: string, body: string) =>
  '<!doctype html><html lang="en"><style>' +
  css +
  '</style><div id="root">' +
  body +
  '</div></html>';

const systemTheme = {
  ...themes.neutral,
  font: {
    ...themes.neutral.font,
    body: ['system-ui'] as const,
    display: ['ui-serif'] as const,
    mono: ['monospace'] as const,
  },
};
const themeFor = (family: string, secondary = 'sans-serif') => ({
  ...systemTheme,
  font: { ...systemTheme.font, body: [family, secondary] as const },
});

function checkFonts(page: Page, family: string) {
  const inspect = fonts.watchFonts(page, 'fonts', themeFor(family));
  if (!inspect) throw new Error('Expected font advice');
  return adviceBudget()(inspect);
}

describe.skipIf(!chromiumInstalled)('snapshot font check in Chromium', () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await launchBrowser();
  });
  afterAll(async () => {
    await browser?.close();
  });

  async function onScene(
    css: string,
    body: string,
    run: (page: Page, advise: Advise) => Promise<void>,
    frame = html('p{font-family:Inter,Arial}', '<p>Unrelated frame</p>'),
  ) {
    await renderScene(
      browser,
      { width: 390, height: 844 },
      'fonts',
      undefined,
      async (page, advise) => {
        await page.route('**/*', async (route) => {
          const url = new URL(route.request().url());
          if (url.pathname === '/missing.woff2') return route.fulfill({ status: 404 });
          if (url.pathname === '/slow.woff2') {
            await setTimeout(1250);
            return route.fulfill({ contentType: 'font/woff2', body: font });
          }
          const text = url.searchParams.get('text') ?? 'Unrelated frame';
          return route.fulfill({
            contentType: 'text/html',
            body:
              url.pathname === '/' ? html(css, body) : frame.replaceAll('Unrelated frame', text),
          });
        });
        await openScene(page, 'http://scene.test/', 'en');
        await run(page, advise);
      },
    );
  }

  async function check(css: string, body: string, family = 'Inter') {
    await onScene(css, body, async (page) => {
      expect(await checkFonts(page, family)).toEqual([]);
    });
  }

  it('passes a declared platform family, including when the same file loads under two names', async () => {
    await check(
      `${face('Inter', 'unicode-range:U+005A') + face('Alias')}p{font-family:Inter,Alias}`,
      '<p>Z draws beside its alias</p>',
    );
    await check(
      '@font-face{font-family:"Local Face";src:local(Arial),local("Liberation Sans"),local("DejaVu Sans")}' +
        'p{font-family:"Local Face",sans-serif}',
      '<p>Local font</p>',
      'Local Face',
    );
  });

  it('gives no hint for a visible font that starts loading 650 ms after page load', async () => {
    await onScene(
      '@font-face{font-family:Inter;src:url(/slow.woff2);font-display:swap}' +
        'p{font-family:Inter,Arial}',
      `<script>
        document.currentScript.remove();
        addEventListener('load', () => setTimeout(() => {
          document.getElementById('root').innerHTML = '<p>Late text</p>';
        }, 650), { once: true });
      </script>`,
      async (page) => {
        expect(await checkFonts(page, 'Inter')).toEqual([]);

        const session = await page.context().newCDPSession(page);
        await session.send('DOM.enable');
        await session.send('CSS.enable');
        const { root } = await session.send('DOM.getDocument');
        const { nodeId } = await session.send('DOM.querySelector', {
          nodeId: root.nodeId,
          selector: 'p',
        });
        const { fonts: drawnFonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
        expect(drawnFonts).toMatchObject([{ isCustomFont: true }]);
      },
    );
  });

  it('allows a minority of fallback glyphs and ignores punctuation in the majority', async () => {
    await onScene(
      `${face('Inter', 'unicode-range:U+0041')}p{font-family:Inter,Arial}`,
      '<p>AAAAAAZ</p><p style="font-weight:401">AAZ , . - !</p>' +
        '<p style="font-weight:402">AZ</p><p style="font-weight:403">AZZZZZZ</p>' +
        '<p style="font-weight:404">A<span style="font-family:Arial">Nested fallback glyphs</span></p>',
      async (page) => {
        expect(await checkFonts(page, 'Inter')).toEqual([
          expect.stringMatching(/renders "AZZZZZZ" in "[^"]+" instead of "Inter"/),
        ]);
      },
    );
  });

  it('leaves stacks whose first family is outside the declared theme alone', async () => {
    await check(
      'p{font-family:system-ui,Inter}h1{font-family:Arial,Inter}',
      '<p>System text</p><h1>Undeclared text</h1>',
    );
  });

  it('skips the check when the theme declares only system stacks', async () => {
    await onScene('', '<p>System text</p>', async (page) => {
      expect(fonts.watchFonts(page, 'fonts', systemTheme)).toBeUndefined();
    });
  });

  it('skips hidden and offscreen elements and text outside an element’s own text nodes', async () => {
    await check(
      'p,div{font-family:Inter,Arial}span{font-family:Arial}',
      '<div><span>Descendant only</span></div><p style="display:none;font-weight:401">No layout</p>' +
        '<p style="visibility:hidden;font-weight:402">Hidden</p>' +
        '<div style="opacity:0"><p style="font-weight:403">Transparent ancestor</p></div>' +
        '<p style="transform:scale(0);font-weight:404">Zero size</p>' +
        '<p style="position:fixed;top:-1000px;font-weight:405">Offscreen</p>',
    );
  });

  it('samples only the visible scene frames the snapshot waits for', async () => {
    await onScene(
      'iframe{display:block}',
      '<iframe src="/other"></iframe><iframe src="/_scene?text=Same-site"></iframe>' +
        '<iframe src="http://frame.test/_scene?text=Cross-site"></iframe>' +
        '<iframe style="opacity:0" src="/_scene?text=Hidden"></iframe>',
      async (page) => {
        const problems = await checkFonts(page, 'Inter');
        expect(problems).toEqual([
          expect.stringContaining('renders "Same-site"'),
          expect.stringContaining('renders "Cross-site"'),
        ]);
      },
    );
  });

  it('skips a carousel panel fully clipped inside the viewport', async () => {
    await onScene(
      '.carousel{position:relative;width:100px;height:60px;overflow:hidden}' +
        'p{font-family:Inter,Arial;margin:0}.panel{position:absolute;left:120px;width:120px}',
      '<div class="carousel"><div class="panel"><p>Inactive panel</p></div></div>' +
        '<p>Active panel</p>',
      async (page) => {
        expect(await checkFonts(page, 'Inter')).toEqual([
          expect.stringContaining('renders "Active panel"'),
        ]);
      },
    );
  });

  it('leaves an unused 404 font and the scene’s font error handler alone', async () => {
    await onScene(
      face('Inter') +
        '@font-face{font-family:"Missing Face";src:url(/missing.woff2)}' +
        'p{font-family:Inter,"Missing Face",sans-serif}',
      '<p>Visible text</p><script>' +
        'document.fonts.addEventListener("loadingerror", () => console.error("Font failed"))' +
        '</script>',
      async (page, advise) => {
        const requests: string[] = [];
        page.on('request', (request) => requests.push(request.url()));
        const inspect = fonts.watchFonts(page, 'fonts', themeFor('Inter', 'Missing Face'));
        if (!inspect) throw new Error('Expected font advice');
        expect(await advise(inspect)).toEqual([]);
        expect(requests).toEqual([]);
      },
    );
  });

  it('adds under one second on 5,000 elements with a slow unused font', async () => {
    await onScene(
      face('Inter') +
        '@font-face{font-family:"Slow Face";src:url(/slow.woff2)}' +
        'p{position:absolute;inset:0 auto auto 0;font-family:Inter,"Slow Face";margin:0}',
      '<p>Visible text</p>'.repeat(5000),
      async (page, advise) => {
        const inspect = fonts.watchFonts(page, 'fonts', themeFor('Inter', 'Slow Face'));
        if (!inspect) throw new Error('Expected font advice');
        const start = performance.now();
        expect(await advise(inspect)).toEqual([]);
        expect(performance.now() - start).toBeLessThan(1000);
      },
    );
  });

  it('caps 5,000 distinct weights and a clipped 6,000-character identifier under one second', async () => {
    const long = '_'.repeat(200) + 'A'.repeat(5800);
    const rows = Array.from(
      { length: 4999 },
      (_, i) => `<p style="font-weight:${i < 60 ? i + 1 : 61 + i / 10}">Row ${i}</p>`,
    ).join('');
    await onScene(
      'p{position:absolute;inset:0 auto auto 0;font-family:Inter,Arial;margin:0}' +
        '.clipped{width:100px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:999}',
      `<p class="clipped">${long}</p>${rows}`,
      async (page) => {
        const start = performance.now();
        const problems = await checkFonts(page, 'Inter');
        expect(performance.now() - start).toBeLessThan(1000);
        expect(problems).toHaveLength(60);
        expect(problems?.[0]).toContain('renders "Row 0"');
        expect(problems?.at(-1)).toContain('renders "Row 59"');
      },
    );
  });

  it('checks 5,000 rows across the page and two frames under one second with one cap', async () => {
    const rows = Array.from(
      { length: 57 },
      (_, i) => `<p style="font-weight:${400 + i}">Row ${i}</p>`,
    ).join('');
    await onScene(
      'p{position:absolute;inset:0 auto auto 0;font-family:Inter,Arial;margin:0}' +
        'iframe{position:relative;width:170px}',
      `${rows}${'<p>Repeated row</p>'.repeat(4939)}` +
        '<iframe src="/_scene?text=First"></iframe><iframe src="/_scene?text=Second"></iframe>',
      async (page) => {
        const start = performance.now();
        const problems = await checkFonts(page, 'Inter');
        expect(performance.now() - start).toBeLessThan(1000);
        expect(problems).toHaveLength(60);
        expect(problems?.slice(56)).toEqual(
          ['Row 56', 'First', 'First extra', 'Second'].map((text) =>
            expect.stringContaining(`renders "${text}"`),
          ),
        );
      },
      html(
        'p{font-family:Inter,Arial}',
        '<p>Unrelated frame</p><p style="font-weight:500">Unrelated frame extra</p>',
      ),
    );
  });

  it('reads a computed family with an escaped quote, comma and backslash', async () => {
    const family = 'Face "Name", \\ Test';
    const css = toCss(themeFor(family));
    expect(css).toContain(`--font-body: ${cssFontFamily(family)},`);
    await onScene(`${css}p{font-family:var(--font-body)}`, '<p>Escaped stack</p>', async (page) => {
      expect(await checkFonts(page, family)).toEqual([
        expect.stringContaining(`instead of "${family}".`),
      ]);
    });
  });
});

describe.skipIf(!chromiumInstalled)('theme font hints in the Chromium report', () => {
  const site = browserFixture();

  it('drops earlier looks’ hints if the scene uses up its advice budget', async () => {
    const theme = themeFor('Inter');
    const run = {
      ...(await site.run('spent')),
      looks: [theme],
      product: theme.key,
      fontTheme: theme.key,
      photosOnly: false,
    };
    const scenes = defineScenes({
      scenes: [{ key: 'fonts', title: 'Fonts', surface: 'app', view: 'V', props: {} }],
    });
    const late = vi.fn(async () => ['Late hint']);
    vi.spyOn(fonts, 'watchFonts')
      .mockReturnValue(late)
      .mockReturnValueOnce(async () => ['Early hint'])
      .mockReturnValueOnce(() => new Promise(() => {}));
    const [result] = await snapAll(scenes.scenes, run);
    expect(result).toMatchObject({ problems: [], hints: [] });
    expect(late).not.toHaveBeenCalled();
  });

  it.each(['en', 'es'])(
    'advises about fallback in %s without changing the problems',
    async (locale) => {
      vi.stubEnv('LC_ALL', locale);
      const theme = themeFor('Inter');
      const run = {
        ...(await site.run(locale)),
        looks: [theme],
        product: theme.key,
        fontTheme: theme.key,
        photosOnly: false,
      };
      const scenes = defineScenes({
        scenes: [{ key: 'fonts', title: 'Fonts', surface: 'app', view: 'V', props: {} }],
      });
      const [result] = await snapAll(scenes.scenes, run);
      const [withoutCustomFonts] = await snapAll(scenes.scenes, {
        ...run,
        looks: [systemTheme],
      });
      expect(result?.problems).toEqual(withoutCustomFonts?.problems);
      expect(result?.problems).toHaveLength(0);
      expect(withoutCustomFonts?.hints).toHaveLength(0);
      const hints = result?.hints;
      expect(hints).toHaveLength(9);
      for (const mode of ['light', 'dark', 'contrast']) {
        expect(hints?.filter((hint) => hint.mode === mode)).toEqual(
          ['Overview', 'Recent activity', 'Code sample'].map((sample) =>
            expect.objectContaining({
              scene: 'fonts',
              detail: expect.stringMatching(
                new RegExp(
                  locale === 'es'
                    ? '^Sugerencia para revisar: la escena "fonts" muestra "' +
                        sample +
                        '" con "[^"]+" en vez de "Inter"\\.$'
                    : `^Hint to review: scene "fonts" renders "${sample}" in "[^"]+" instead of "Inter"\\.$`,
                ),
              ),
            }),
          ),
        );
      }
    },
    60_000,
  );
});

it.skipIf(!chromiumInstalled)(
  'spent advice shares one deadline and leaves the render deadline alone',
  async () => {
    const browser = await launchBrowser();
    try {
      const completed = await renderScene(
        browser,
        { width: 390, height: 844 },
        'fonts',
        1500,
        async (page, advise) => {
          const start = performance.now();
          const broken = await advise(async () => {
            await setTimeout(500);
            throw new Error('Font inspector unavailable');
          });
          const stalled = await advise(() => new Promise(() => {}));
          expect(performance.now() - start).toBeLessThan(1000);
          expect(broken).toEqual([]);
          expect(stalled).toBeUndefined();
          const late = vi.fn(async () => ['Late hint']);
          expect(await advise(late)).toBeUndefined();
          expect(late).not.toHaveBeenCalled();
          return page.evaluate(() => true);
        },
      );
      expect(completed).toBe(true);
    } finally {
      await browser.close();
    }
  },
  20_000,
);
