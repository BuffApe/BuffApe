// The studio's page: `mountStudio` from `@buffcore/admin-shell/workbench`, bundled into one
// script. A published CLI ships it built (`dist/ui/page.js`, made by the package's build), so it
// doesn't depend on the admin shell; in BuffCore's checkout, where the CLI runs from source, it is
// bundled when `ape ui` starts, so it is always the source's.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { type HostPartSources, hostPartSourcesSchema } from '@buffcore/contracts/workbench';
import type { Theme } from '@buffcore/tokens';
import { runningCli } from '../../bundled.ts';
import { FONT_SHEET } from './fonts.ts';
import { studioT } from './studio-messages.ts';

/** What a host adds to the studio's page: its modules and its theme, both checked at start. */
export interface HostPageOptions {
  /** Trusted modules served by the host, at the places `HostPartSources` names. Requires signIn. */
  hostParts?: HostPartSources;
  /** A host's theme, the same `Theme` as `studioTheme`; refused at start with every problem listed. */
  theme?: Theme;
}

const ENTRY = `
import { mountStudio } from '@buffcore/admin-shell/workbench';
import { localTabToken } from './src/commands/ui/page-session.ts';
const root = document.getElementById('root');
const local = root.hasAttribute('data-local-studio');
const token = local
  ? await localTabToken()
  : new URLSearchParams(location.search).get('token') ?? '';
const data = document.getElementById('studio-host-parts');
const hostParts = data ? JSON.parse(data.textContent) : undefined;
const look = document.getElementById('studio-theme');
const theme = look ? JSON.parse(look.textContent) : undefined;
mountStudio(root, {
  token,
  hostParts,
  theme,
  locale: document.documentElement.lang || undefined,
  heart: local,
});
`;

/** Chunk files beside the page's script: each language the studio loads on demand is its own. */
const CHUNK = /^[\w-]+\.js$/;
/** The chunks of the latest bundle made in this process, by file name. */
let bundledChunks = new Map<string, string>();

/**
 * The page's script, bundled from the admin shell's source (esbuild, a build-time tool). Code
 * splitting keeps every language but English out of it: each loads from `/chunks/<file>` when a
 * person reads the studio in it (`pageChunk`).
 */
export async function bundlePage(cli = runningCli()): Promise<string> {
  const { build } = await import('esbuild');
  const outdir = join(cli, '.page-bundle');
  const result = await build({
    stdin: { contents: ENTRY, resolveDir: cli, loader: 'js' },
    bundle: true,
    write: false,
    splitting: true,
    outdir,
    entryNames: 'page',
    chunkNames: 'chunks/[name]-[hash]',
    format: 'esm',
    platform: 'browser',
    minify: true,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  });
  let main = '';
  const chunks = new Map<string, string>();
  for (const file of result.outputFiles) {
    const name = relative(outdir, file.path).replaceAll('\\', '/');
    if (name === 'page.js') main = file.text;
    else chunks.set(name.replace(/^chunks\//, ''), file.text);
  }
  bundledChunks = chunks;
  return main;
}

/** Where a built CLI keeps the page's script; its chunks sit in `chunks/` beside it. */
export const builtPage = (cli: string) => join(cli, 'dist', 'ui', 'page.js');

/** The package build's step: the page's script and its chunks into `dist/ui/`, bundled from `from`. */
export async function writeBuiltPage(cli: string, from = cli): Promise<void> {
  const script = await bundlePage(from);
  const chunks = join(dirname(builtPage(cli)), 'chunks');
  mkdirSync(chunks, { recursive: true });
  writeFileSync(builtPage(cli), script);
  for (const [name, text] of bundledChunks) writeFileSync(join(chunks, name), text);
}

/** One chunk of the page's script by file name: the latest bundle's, else the build's; none if unknown. */
export async function pageChunk(name: string, cli = runningCli()): Promise<string | undefined> {
  if (!CHUNK.test(name)) return undefined;
  const bundled = bundledChunks.get(name);
  if (bundled !== undefined) return bundled;
  return readFile(join(dirname(builtPage(cli)), 'chunks', name), 'utf8').catch(() => undefined);
}

/** The page's script: bundled now from source in a checkout, else the one the build made. */
export async function pageScript(cli = runningCli(), locale?: string): Promise<string> {
  const script = existsSync(join(cli, 'src', 'main.ts'))
    ? await bundlePage(cli)
    : await readFile(builtPage(cli), 'utf8');
  return locale
    ? `document.documentElement.lang = ${JSON.stringify(locale)};
${script}`
    : script;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

/** The page itself; mounting localizes the title to the studio's chosen language. */
export const pageHtml = (
  product: string,
  hostParts?: HostPartSources,
  local = false,
  theme?: Theme,
) =>
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(studioT('ui.title', { name: product }))}</title><link rel="stylesheet" href="${FONT_SHEET}" referrerpolicy="no-referrer"></head><body><div id="root"${local ? ' data-local-studio' : ''}></div>${hostPartsData(hostParts)}${jsonData('studio-theme', theme)}<script type="module" src="/page.js"></script></body></html>`;

/** JSON data only; HTML delimiters cannot close this element or become executable markup. */
function jsonData(id: string, value: unknown) {
  if (value === undefined) return '';
  const data = JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  return `<script id="${id}" type="application/json">${data}</script>`;
}

const hostPartsData = (sources?: HostPartSources) =>
  sources ? jsonData('studio-host-parts', hostPartSourcesSchema.parse(sources)) : '';

/** Programmatic host setup only; reject unsafe maps before creating the server. */
export function checkedHostParts(sources: HostPartSources | undefined, signedIn: boolean) {
  if (sources === undefined) return undefined;
  if (!signedIn) throw new Error('Host parts require signIn');
  return hostPartSourcesSchema.parse(sources);
}
