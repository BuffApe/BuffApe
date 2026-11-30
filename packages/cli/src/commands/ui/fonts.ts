// The studio's two typefaces ship with the CLI (SIL Open Font License; each licence sits beside its
// file in assets/fonts) and are served to the studio's page from /fonts/, so the page looks the same
// on every computer, whether or not the fonts are installed there. The faces are declared in a
// stylesheet of their own, /fonts/fonts.css: a font a page's inline style asks for is fetched with the
// page's own address as its referrer, and that address can still hold the one-time token.
import { readFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import { runningCli } from '../../bundled.ts';

const FONTS = new Map([
  ['/fonts/InterVariable.woff2', 'InterVariable.woff2'],
  ['/fonts/JetBrainsMono.woff2', 'JetBrainsMono.woff2'],
]);

/** The stylesheet that declares the faces; the page links it with no referrer. */
export const FONT_SHEET = '/fonts/fonts.css';

/** The page's faces: Inter for everything, JetBrains Mono for ids, commands and code. */
export const fontFaces = [
  '@font-face{font-family:"Inter";src:url("/fonts/InterVariable.woff2") format("woff2");font-weight:100 900;font-style:normal;font-display:swap}',
  '@font-face{font-family:"JetBrains Mono";src:url("/fonts/JetBrainsMono.woff2") format("woff2");font-weight:400 500;font-style:normal;font-display:swap}',
].join('');

/** Answers the faces' stylesheet or a font's path and returns true; any other path is left alone. */
export async function studioFont(
  path: string,
  res: ServerResponse,
  cli = runningCli(),
): Promise<boolean> {
  if (path === FONT_SHEET) {
    res.writeHead(200, {
      'content-type': 'text/css; charset=utf-8',
      'content-length': String(Buffer.byteLength(fontFaces)),
      'cache-control': 'public, max-age=86400',
      'x-content-type-options': 'nosniff',
    });
    res.end(fontFaces);
    return true;
  }
  const file = FONTS.get(path);
  if (!file) return false;
  const body = await readFile(join(cli, 'assets', 'fonts', file));
  res.writeHead(200, {
    'content-type': 'font/woff2',
    'content-length': String(body.length),
    'cache-control': 'public, max-age=86400',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
  return true;
}
