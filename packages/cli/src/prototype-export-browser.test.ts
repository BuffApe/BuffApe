// Real exports of the playground, built for `--base /s/abc/` and for `--base ./`, each served
// from its own path alone (like a host's per-copy paths) and played inside a frame sandboxed with
// `allow-scripts` only: no storage, cookies or parent access. The server decodes and normalises
// paths as nginx does, so a crafted `//other.host/..%2Fs/abc/…` address reaches the copy: its
// pages must still load nothing from anywhere but the copy's own origin.
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, normalize, posix } from 'node:path';
import type { Browser, Frame, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser } from './commands/prototype/browser.ts';
import { buildSite } from './commands/prototype/export.ts';
import { chromiumInstalled } from './test/prototype-browser.ts';

const BASE = '/s/abc/';
/** Where the `./` export is served: any path, chosen by the host. */
const RELATIVE = '/s/rel/';
const playground = join(import.meta.dirname, '..', '..', '..', 'apps', 'playground');
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};

/** A file server for each export under its path only, normalising paths as nginx does. */
function serve(copies: Record<string, string>, outside: string[]): Server {
  return createServer(async (request, response) => {
    const url = new URL(`http://localhost${request.url ?? '/'}`);
    if (url.pathname === '/host.html') {
      const frame = url.searchParams.get('src') ?? BASE;
      response.setHeader('content-type', types['.html'] as string);
      return response.end(
        `<!doctype html><iframe sandbox="allow-scripts" src="${frame}" style="width:1280px;height:800px"></iframe>`,
      );
    }
    const pathname = posix.normalize(decodeURIComponent(url.pathname));
    const copy = Object.keys(copies).find((path) => pathname.startsWith(path));
    if (!copy) {
      outside.push(pathname);
      response.statusCode = 404;
      return response.end();
    }
    const out = copies[copy] as string;
    const file = normalize(join(out, pathname.slice(copy.length)));
    const found = await stat(file).catch(() => undefined);
    if (found?.isDirectory() && !pathname.endsWith('/')) {
      response.writeHead(301, { location: `${pathname}/${url.search}` });
      return response.end();
    }
    const path = found?.isDirectory() ? join(file, 'index.html') : file;
    const body = await readFile(path).catch(() => undefined);
    if (!body || !file.startsWith(out)) {
      response.statusCode = 404;
      return response.end();
    }
    // A frame without allow-same-origin has an opaque origin: module scripts and fonts are
    // cross-origin fetches there, so the copy's files are served to any origin.
    response.setHeader('access-control-allow-origin', '*');
    response.setHeader('content-type', types[extname(path)] ?? 'application/octet-stream');
    response.end(body);
  });
}

/** The innermost frame whose URL has `part`, once its text has `text`. */
async function frameWith(page: Page, part: string, text: RegExp): Promise<Frame> {
  const deadline = Date.now() + 60_000;
  const seen = new Map<string, string>();
  while (Date.now() < deadline) {
    for (const frame of page.frames()) {
      const body = await frame
        .locator('body')
        .innerText({ timeout: 1_000 })
        .catch(() => '');
      seen.set(frame.url(), body.slice(0, 120));
      if (frame.url().includes(part) && text.test(body)) return frame;
    }
    await page.waitForTimeout(250);
  }
  throw new Error(`No frame at ${part} showed ${text}: ${JSON.stringify([...seen])}`);
}

describe.runIf(chromiumInstalled)('a prototype export served under another path', () => {
  const outside: string[] = [];
  const errors: string[] = [];
  /** Every request a page made to another origin than the server's. */
  const elsewhere: string[] = [];
  let out = '';
  let relative = '';
  let server: Server;
  let browser: Browser;
  let origin = '';

  beforeAll(async () => {
    out = await mkdtemp(join(tmpdir(), 'ape-export-base-'));
    await buildSite(playground, out, { commit: 'test', exportedAt: '' }, BASE);
    relative = await mkdtemp(join(tmpdir(), 'ape-export-relative-'));
    await buildSite(playground, relative, { commit: 'test', exportedAt: '' }, './');
    server = serve({ [BASE]: out, [RELATIVE]: relative }, outside);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    browser = await launchBrowser();
  }, 1_200_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise((resolve) => server?.close(resolve));
    for (const dir of [out, relative]) if (dir) await rm(dir, { recursive: true, force: true });
  });

  async function host(src: string): Promise<Page> {
    const page = await browser.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
      if (!request.url().startsWith(`${origin}/`)) elsewhere.push(request.url());
    });
    await page.goto(`${origin}/host.html?src=${encodeURIComponent(src)}`);
    return page;
  }

  it('opens the viewer from the export root, inside a frame with allow-scripts only', async () => {
    const page = await host(BASE);
    const viewer = await frameWith(page, `${BASE}prototype/`, /\S/);
    await viewer.locator('[data-ape="ape-prototype-viewer"]').waitFor({ timeout: 60_000 });
    // The frame's origin is opaque: storage and cookies throw there, and the page goes on.
    expect(await viewer.evaluate(() => window.origin)).toBe('null');
    await page.close();
  }, 120_000);

  it('plays an app scene and an admin scene from under the base', async () => {
    const page = await host(`${BASE}prototype/?scene=sign-in`);
    await frameWith(page, '/_scene', /sign in/i);
    await page.close();
    const admin = await host(`${BASE}prototype/?scene=admin-notes`);
    await frameWith(admin, `${BASE}prototype/_scene`, /note/i);
    await admin.close();
    expect(errors).toEqual([]);
    // Nothing is fetched outside the copy's path (the console's optional settings file is asked
    // for under it) but the development build's live-reload sockets, which every export's app
    // page tries and goes on without.
    const allowed = ['/hot', '/message'];
    expect([...new Set(outside)].filter((p) => !allowed.includes(p))).toEqual([]);
    expect(elsewhere).toEqual([]);
  }, 180_000);

  it('plays the ./ export from the path it is served under', async () => {
    const page = await host(RELATIVE);
    const viewer = await frameWith(page, `${RELATIVE}prototype/`, /\S/);
    await viewer.locator('[data-ape="ape-prototype-viewer"]').waitFor({ timeout: 60_000 });
    await page.close();
    const app = await host(`${RELATIVE}prototype/?scene=sign-in`);
    await frameWith(app, '/_scene', /sign in/i);
    await app.close();
    const admin = await host(`${RELATIVE}prototype/?scene=admin-notes`);
    await frameWith(admin, `${RELATIVE}prototype/_scene`, /note/i);
    await admin.close();
    expect(errors).toEqual([]);
    expect(elsewhere).toEqual([]);
  }, 180_000);

  it('loads nothing from another host when the address starts with //', async () => {
    const crafted = (copy: string, at: string) =>
      `${origin}//elsewhere.invalid/..%2F${copy.slice(1)}${at}`;
    for (const copy of [BASE, RELATIVE]) {
      // Each scene page opened straight at such an address, then through the viewer.
      const app = await host(crafted(copy, '_scene/?key=sign-in'));
      await frameWith(app, '/_scene', /sign in/i);
      await app.close();
      const admin = await host(crafted(copy, 'prototype/_scene/?key=admin-notes'));
      await frameWith(admin, '/_scene', /note/i);
      await admin.close();
      for (const scene of ['sign-in', 'admin-notes']) {
        const viewer = await host(crafted(copy, `prototype/?scene=${scene}`));
        await frameWith(viewer, '/_scene', scene === 'sign-in' ? /sign in/i : /note/i);
        await viewer.close();
      }
    }
    expect(errors).toEqual([]);
    expect(elsewhere).toEqual([]);
  }, 300_000);
});
