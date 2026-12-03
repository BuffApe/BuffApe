// @vitest-environment node

import { createRequire } from 'node:module';
import { toCss } from '@buffcore/tokens';
import { renderToString } from 'react-dom/server';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../../cli/src/commands/prototype/browser.ts';
import { theme } from '../theme.ts';
import { HydratedStudio } from './test/prototype-hydration.fixture.tsx';

const bundler = createRequire(new URL('../../../../cli/package.json', import.meta.url))('esbuild');
let script: string;
let browser: Awaited<ReturnType<typeof launchBrowser>>;

beforeAll(async () => {
  const result = await bundler.build({
    stdin: {
      resolveDir: import.meta.dirname,
      loader: 'tsx',
      contents: `
        import { hydrateRoot } from 'react-dom/client';
        import { HydratedStudio } from './test/prototype-hydration.fixture.tsx';
        window.hydrationErrors = [];
        hydrateRoot(document.getElementById('root'), <HydratedStudio device={window.hydratedDevice} />, {
          onRecoverableError(error) { window.hydrationErrors.push(error.message); }
        });
      `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"development"' },
  });
  script = result.outputFiles[0].text;
  browser = await launchBrowser();
});

afterAll(async () => {
  await browser?.close();
  bundler.stop();
});

it.each([
  [390, 'mobile'],
  [390, 'desktop'],
  [1440, 'desktop'],
] as const)(
  'SSA-2 fix server-renders and hydrates the preview at %i px, %s',
  async (width, device) => {
    expect(typeof window).toBe('undefined');
    const markup = renderToString(<HydratedStudio device={device} />);
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      await page.setContent(`<!doctype html><html lang="en" data-mode="light"><head><style>
      ${toCss(theme)} html, body, #root { height: 100%; margin: 0; }
      </style></head><body><div id="root">${markup}</div></body></html>`);
      const preview = page.locator('[data-preview-device]');
      const original = await preview.elementHandle();
      const border = () => preview.evaluate((node) => getComputedStyle(node).borderTopWidth);
      // A phone-wide studio shows a phone's app without a bezel from the first paint; a desktop
      // keeps its bezel at every width.
      const bare = width === 390 && device === 'mobile';
      const expected = bare ? '0px' : '1px';
      expect(await preview.getAttribute('data-preview-device')).toBe(device);
      expect(await border()).toBe(expected);

      await page.addScriptTag({ content: `window.hydratedDevice = '${device}';` });
      await page.addScriptTag({ content: script });
      await page
        .locator(
          `[data-prototype-layout-known][data-layout="${width === 390 ? 'narrow' : 'wide'}"]`,
        )
        .waitFor();
      expect(await preview.getAttribute('data-preview-device')).toBe(bare ? 'unframed' : device);
      expect(await preview.evaluate((node, start) => node === start, original)).toBe(true);
      expect(await border()).toBe(expected);
      expect(await page.evaluate(() => Reflect.get(window, 'hydrationErrors'))).toEqual([]);
    } finally {
      await page.close();
    }
  },
);
