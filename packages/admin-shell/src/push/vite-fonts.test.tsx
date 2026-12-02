// The console's Vite plugin serves the design system's fonts and lists them in the page; the
// console matches them to its theme's families.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extendTheme, themes } from '@buffcore/tokens';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminConsole, designFontFiles, FONT_LIST } from '../../vite.js';
import { designFontCss } from '../design-fonts.ts';
import { PageLook } from '../prototype/PageLook.tsx';

type Middleware = (
  req: { url?: string },
  res: { setHeader: (k: string, v: string) => void; end: (body: unknown) => void },
  next: () => void,
) => void;
interface Hooks {
  configResolved: (config: { root: string; base: string }) => void;
  configureServer: (server: { middlewares: { use: (m: Middleware) => void } }) => void;
  generateBundle: (this: { emitFile: (f: { fileName: string }) => void }) => void;
  transformIndexHtml: () => { tag: string; attrs: Record<string, string>; children?: string }[];
}

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  document.getElementById(FONT_LIST)?.remove();
});

/** A product with the console in apps/admin and, when given, font files in design/fonts. */
function product(fonts?: string[], base = '/') {
  const root = mkdtempSync(join(tmpdir(), 'fonts-'));
  folders.push(root);
  writeFileSync(join(root, 'buffcore.config.ts'), 'export default {};\n');
  mkdirSync(join(root, 'apps', 'admin'), { recursive: true });
  if (fonts) {
    mkdirSync(join(root, 'design', 'fonts'), { recursive: true });
    for (const font of fonts)
      writeFileSync(join(root, 'design', 'fonts', font), `bytes of ${font}`);
  }
  const plugin = adminConsole({ name: 'Made-up admin' }) as unknown as Hooks;
  plugin.configResolved({ root: join(root, 'apps', 'admin'), base });
  return { root, plugin };
}

function serve(plugin: Hooks, url: string) {
  let middleware: Middleware = () => undefined;
  plugin.configureServer({ middlewares: { use: (m) => (middleware = m) } });
  const res = { headers: {} as Record<string, string>, body: undefined as unknown, next: false };
  middleware(
    { url },
    { setHeader: (k, v) => (res.headers[k] = v), end: (b) => (res.body = b) },
    () => (res.next = true),
  );
  return res;
}

const listed = (plugin: Hooks) =>
  JSON.parse(plugin.transformIndexHtml().find(({ tag }) => tag === 'script')?.children ?? 'null');

describe('the design system’s fonts in the console', () => {
  it('lists, serves and builds each font file of design/fonts, and nothing else', () => {
    const { plugin } = product(['Inter Variable.woff2', 'JetBrainsMono.ttf', 'README.md']);
    const list = plugin.transformIndexHtml().find(({ tag }) => tag === 'script');
    expect(list?.attrs).toEqual({ type: 'application/json', id: FONT_LIST });
    expect(listed(plugin)).toEqual(['/_fonts/Inter%20Variable.woff2', '/_fonts/JetBrainsMono.ttf']);
    const font = serve(plugin, '/_fonts/Inter%20Variable.woff2');
    expect(font.headers['Content-Type']).toBe('font/woff2');
    expect(String(font.body)).toBe('bytes of Inter Variable.woff2');
    expect(serve(plugin, '/_fonts/README.md').next).toBe(true);
    expect(serve(plugin, '/_fonts/..%2F..%2Fbuffcore.config.ts').next).toBe(true);
    const emitFile = vi.fn();
    plugin.generateBundle.call({ emitFile });
    expect(emitFile.mock.calls.map(([f]) => f.fileName)).toEqual(
      expect.arrayContaining(['_fonts/Inter Variable.woff2', '_fonts/JetBrainsMono.ttf']),
    );
  });

  it('follows the console’s base', () => {
    const { plugin } = product(['Inter.woff2'], '/prototype/');
    expect(listed(plugin)).toEqual(['/prototype/_fonts/Inter.woff2']);
  });

  it('lists nothing when the product has no design/fonts folder', () => {
    const { root, plugin } = product();
    expect(designFontFiles(join(root, 'apps', 'admin'))).toEqual([]);
    expect(plugin.transformIndexHtml().map(({ tag }) => tag)).toEqual(['link']);
  });

  it('gives a theme family with a file an @font-face on the page; one without stays the system’s', () => {
    const theme = extendTheme(themes.neutral, {
      key: 'fonts',
      label: 'Fonts',
      font: { body: ['Inter'], display: ['Fraunces'], mono: ['monospace'] },
    });
    expect(designFontCss(theme)).toBe('');
    const list = document.createElement('script');
    list.type = 'application/json';
    list.id = FONT_LIST;
    list.textContent = JSON.stringify(['/_fonts/InterVariable.woff2']);
    document.head.append(list);
    expect(designFontCss(theme)).toBe(
      '@font-face{font-family:"Inter";src:url("/_fonts/InterVariable.woff2") format("woff2");font-weight:100 900;font-style:normal;font-display:swap}',
    );
    const { container } = render(<PageLook theme={theme} locale="en" />);
    const css = container.querySelector('style')?.textContent;
    expect(css).toContain('font-family:"Inter";src:url(');
    expect(css).not.toContain('"Fraunces";src');
    list.textContent = 'not json';
    expect(designFontCss(theme)).toBe('');
  });
});
