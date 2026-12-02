import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  type ExportPage,
  exportBase,
  pageScript,
  relocate,
  siteAssets,
  viewerBase,
} from './commands/prototype/export-base.ts';

const roots: string[] = [];
afterAll(() => Promise.all(roots.map((r) => rm(r, { recursive: true, force: true }))));

describe('the export base', () => {
  it('is / by default, ./ for paths relative to the page, or a plain path ending in /', () => {
    expect(exportBase(undefined)).toBe('/');
    expect(exportBase('./')).toBe('./');
    expect(exportBase('.')).toBe('./');
    expect(exportBase('/s/abc/')).toBe('/s/abc/');
    expect(exportBase('/s/abc')).toBe('/s/abc/');
    expect(exportBase('/copies/v1.2_x~y-z/')).toBe('/copies/v1.2_x~y-z/');
  });

  it('refuses anything that is not a plain path, since it reaches a build command', () => {
    const refused = [
      '',
      's/abc/',
      'https://copies.example/s/abc/',
      '//copies.example/s/',
      '/s/../abc/',
      '/s/./abc/',
      '/s/.hidden/',
      '../',
      '/s/abc"/',
      "/s/'abc'/",
      '/s/abc;rm -rf/',
      '/s/$(id)/',
      '/s/a b/',
      '/s/a&b/',
      '/s/a|b/',
      '/s/a`b`/',
      '/s\\abc/',
      '/s/abc/?x=1',
      '/s/abc/#x',
      '/s//abc/',
    ];
    for (const base of refused) expect(() => exportBase(base), base).toThrow(/not a plain path/);
  });

  it('puts the viewer under prototype/ of the root, or beside the page', () => {
    expect(viewerBase('/')).toBe('/prototype/');
    expect(viewerBase('/s/abc/')).toBe('/s/abc/prototype/');
    expect(viewerBase('./')).toBe('./');
  });
});

describe('relocating an export', () => {
  const page = '<!doctype html><html><head><link rel="icon" href="/favicon.ico"></head>';
  async function exported(app: boolean): Promise<string> {
    const out = await mkdtemp(join(tmpdir(), 'ape-export-base-'));
    roots.push(out);
    const put = async (file: string, text: string) => {
      await mkdir(dirname(join(out, file)), { recursive: true });
      await writeFile(join(out, file), text);
    };
    await put('prototype/index.html', `${page}<script src="./assets/a.js"></script>`);
    await put('prototype/_scene/index.html', `${page}<script src="./assets/a.js"></script>`);
    if (app) {
      await put(
        '_scene/index.html',
        `${page}<body><script src="/_expo/static/js/web/e.js" defer></script><a href="//x.example/">x</a>`,
      );
      await put(
        '_expo/static/js/web/e.js',
        'm.exports={uri:"/assets/x.png"};r({"paths":{"7":"/_expo/static/js/web/en.js"}})',
      );
      await put('_expo/static/js/web/e.js.map', '{"file":"/assets/x.png"}');
    }
    return out;
  }

  it('gives each scene page a base found from where it is opened, before anything loads', async () => {
    const out = await exported(true);
    await relocate(out, true, './');
    const admin = await readFile(join(out, 'prototype', '_scene', 'index.html'), 'utf8');
    expect(admin.startsWith(`<!doctype html><html><head>${pageScript('admin', './')}`)).toBe(true);
    expect(admin).not.toContain('replaceState');
    expect(admin).toContain('<script src="./assets/a.js">');
    const app = await readFile(join(out, '_scene', 'index.html'), 'utf8');
    expect(app).toContain('replaceState');
    expect(app).toContain('href="favicon.ico"');
    expect(app).toContain('src="_expo/static/js/web/e.js"');
    expect(app).toContain('href="//x.example/"');
    expect(await readFile(join(out, '_expo', 'static', 'js', 'web', 'e.js'), 'utf8')).toBe(
      'm.exports={uri:(globalThis.__APE_SITE__||"")+"/assets/x.png"};r({"paths":{"7":(globalThis.__APE_SITE__||"")+"/_expo/static/js/web/en.js"}})',
    );
    expect(await readFile(join(out, '_expo', 'static', 'js', 'web', 'e.js.map'), 'utf8')).toBe(
      '{"file":"/assets/x.png"}',
    );
  });

  it('puts the app page’s links under a plain path, where early fetches find them', async () => {
    const out = await exported(true);
    await relocate(out, true, '/s/abc/');
    const viewer = await readFile(join(out, 'prototype', 'index.html'), 'utf8');
    expect(viewer).toContain(pageScript('viewer', '/s/abc/'));
    const app = await readFile(join(out, '_scene', 'index.html'), 'utf8');
    expect(app).toContain(pageScript('app', '/s/abc/'));
    expect(app).toContain('href="/s/abc/favicon.ico"');
    expect(app).toContain('src="/s/abc/_expo/static/js/web/e.js"');
    expect(app).toContain('href="//x.example/"');
  });

  it('touches only the viewer’s scene page when there is no app', async () => {
    const out = await exported(false);
    await relocate(out, false, './');
    const admin = await readFile(join(out, 'prototype', '_scene', 'index.html'), 'utf8');
    expect(admin).toContain('createElement("base")');
  });

  it('moves module exports and call arguments too, never comparisons or other paths', () => {
    const site = '(globalThis.__APE_SITE__||"")+';
    expect(siteAssets('e.exports="/assets/f.ttf";g("/_expo/x.js",["/assets/y"])')).toBe(
      `e.exports=${site}"/assets/f.ttf";g(${site}"/_expo/x.js",[${site}"/assets/y"])`,
    );
    const code = 'a==="/assets/x"||b!=="/assets/";g={a:"/api/x",b:"/assetsx/"};h=`/assets/`';
    expect(siteAssets(code)).toBe(code);
  });
});

/** Run a page's script against an address, as the browser would before anything loads. */
function opened(page: ExportPage, base: string, address: string, origin?: string) {
  const url = new URL(address);
  const element: { href?: string } = {};
  const global: Record<string, unknown> = {};
  let replaced: string | undefined;
  const body = pageScript(page, base).replace(/^<script>|<\/script>$/g, '');
  new Function('globalThis', 'location', 'document', 'history', body)(
    global,
    { pathname: url.pathname, search: url.search, hash: url.hash, origin: origin ?? url.origin },
    { createElement: () => element, head: { prepend: () => undefined } },
    { state: null, replaceState: (_s: unknown, _t: string, to: string) => (replaced = to) },
  );
  return {
    base: element.href === undefined ? undefined : new URL(element.href, url).href,
    root: global.__APE_EXPORT__,
    site: global.__APE_SITE__,
    replaced,
  };
}

describe('an export page’s base', () => {
  const host = 'http://copies.test:8080';
  const crafted = (copy: string, page: string) =>
    `${host}//other.example/..%2F${copy.slice(1)}${page}?scene=sign-in`;

  it('is the root built in under a plain path, whatever the address says', () => {
    expect(opened('app', '/s/abc/', crafted('/s/abc/', '_scene/'))).toEqual({
      base: `${host}/s/abc/`,
      root: undefined,
      site: '/s/abc',
      replaced: '/_scene/?scene=sign-in',
    });
    expect(opened('admin', '/s/abc/', crafted('/s/abc/', 'prototype/_scene/'))).toMatchObject({
      base: `${host}/s/abc/prototype/`,
      root: '/s/abc/',
    });
    expect(opened('viewer', '/s/abc/', `${host}//other.example/x`)).toMatchObject({
      root: '/s/abc/',
    });
  });

  it('is found from the address for ./, always a path on the page’s own origin', () => {
    expect(opened('viewer', './', `${host}/s/rel/prototype/`).root).toBe('/s/rel/');
    expect(opened('admin', './', `${host}/s/rel/prototype/_scene`)).toMatchObject({
      base: `${host}/s/rel/prototype/`,
      root: '/s/rel/',
    });
    const app = opened('app', './', crafted('/s/rel/', '_scene/'));
    expect(new URL(app.base as string).origin).toBe(host);
    expect(app).toMatchObject({
      site: '/other.example/..%2Fs/rel',
      replaced: '/_scene/?scene=sign-in',
    });
    for (const [page, at] of [
      ['viewer', 'prototype/'],
      ['admin', 'prototype/_scene/'],
    ] as const) {
      const { root } = opened(page, './', crafted('/s/rel/', at));
      expect(root, page).toBe('/other.example/..%2Fs/rel/');
      expect(root, page).toMatch(/^\/[^/\\]/);
    }
  });

  it('is left unset for ./ when the page is not where it belongs or has no origin', () => {
    expect(opened('app', './', `${host}/s/rel/inbox/`)).toEqual({
      base: undefined,
      root: undefined,
      site: undefined,
      replaced: undefined,
    });
    expect(opened('admin', './', `${host}/s/rel/prototype/_scene/`, 'null').base).toBeUndefined();
  });
});
