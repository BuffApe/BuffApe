import { createServer, type Server } from 'node:http';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { launchBrowser } from './commands/prototype/browser.ts';
import { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';

let browser: Browser;
beforeAll(async () => {
  browser = await launchBrowser();
});
afterAll(async () => {
  await browser?.close();
});

const close = (server: Server) =>
  new Promise<void>((done, fail) => {
    server.closeAllConnections();
    server.close((error) => (error ? fail(error) : done()));
  });

/** Both origins are real servers. The hosted cookie deliberately reaches both ports. */
async function fixture(hosted: boolean) {
  const runner = new Runner('.');
  const run = vi.spyOn(runner, 'run').mockReturnValue(true);
  const studio = createUiServer({
    token: 'studio-private-token',
    product: 'Prototype boundary fixture',
    script: async () => '',
    stack: new Stack('.', { app: '', admin: '', api: '' }),
    runner,
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    ...(hosted
      ? {
          signIn: async (req: import('node:http').IncomingMessage) =>
            req.headers.cookie?.includes('studio_session=fixture')
              ? { viewer: { name: 'Reviewer', role: 'owner', rights: 'all' as const, own: true } }
              : null,
        }
      : {}),
  });
  const parent = `http://127.0.0.1:${await listenLocal(studio, 0)}`;
  const child = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html><title>Product</title><body>Sample app</body>');
  });
  const app = `http://127.0.0.1:${await listenLocal(child, 0)}`;
  const context = await browser.newContext();
  await context.addCookies([{ name: 'studio_session', value: 'fixture', url: parent }]);
  const page = await context.newPage();
  await page.goto(app);
  return {
    page,
    parent,
    app,
    run,
    close: async () => {
      await context.close();
      await Promise.all([close(studio), close(child)]);
    },
  };
}

describe.each([false, true])('product-origin requests to the studio (hosted: %s)', (hosted) => {
  it('refuses a simple fetch before it can run a command, even with a valid local token', async () => {
    const f = await fixture(hosted);
    try {
      // Supplying the local token from Node isolates the Origin check from the token check.
      const refused = await fetch(`${f.parent}/api/run`, {
        method: 'POST',
        headers: {
          origin: f.app,
          cookie: 'studio_session=fixture',
          'x-ape-token': 'studio-private-token',
        },
        body: JSON.stringify({ id: 'verify' }),
      });
      expect(refused.status).toBe(403);
      const response = f.page.waitForResponse(`${f.parent}/api/run`);
      await f.page.evaluate(async (parent) => {
        await fetch(`${parent}/api/run`, {
          method: 'POST',
          mode: 'no-cors',
          credentials: 'include',
          body: JSON.stringify({ id: 'verify' }),
        });
      }, f.parent);
      expect((await response).status()).toBe(403);
      expect(f.run).not.toHaveBeenCalled();
      const allowed = await fetch(`${f.parent}/api/run`, {
        method: 'POST',
        headers: {
          origin: f.parent,
          cookie: 'studio_session=fixture',
          'x-ape-token': 'studio-private-token',
        },
        body: JSON.stringify({ id: 'verify' }),
      });
      expect(allowed.status).toBe(202);
      expect(f.run).toHaveBeenCalledOnce();
    } finally {
      await f.close();
    }
  });

  it('refuses form submission and a GET navigation cannot run a write', async () => {
    const f = await fixture(hosted);
    try {
      const response = f.page.waitForResponse(`${f.parent}/api/run`);
      // An unsandboxed product proves the server guard independently of iframe flags.
      await f.page.evaluate((parent) => {
        const form = document.createElement('form');
        form.method = 'POST';
        form.enctype = 'text/plain';
        form.action = `${parent}/api/run`;
        document.body.append(form);
        form.submit();
      }, f.parent);
      expect((await response).status()).toBe(403);
      await f.page.waitForURL(`${f.parent}/api/run`, { waitUntil: 'load' });
      const navigation = await f.page.goto(`${f.parent}/api/run?id=verify`);
      expect(navigation?.status()).toBe(hosted ? 404 : 403);
      expect(f.run).not.toHaveBeenCalled();
    } finally {
      await f.close();
    }
  });

  it('does not let a product read the private studio response through fetch', async () => {
    const f = await fixture(hosted);
    try {
      const result = await f.page.evaluate(async (parent) => {
        try {
          const response = await fetch(`${parent}/api/state`, { credentials: 'include' });
          return { read: true, body: await response.text() };
        } catch {
          return { read: false };
        }
      }, f.parent);
      expect(result).toEqual({ read: false });
      expect(f.run).not.toHaveBeenCalled();
    } finally {
      await f.close();
    }
  });
});
