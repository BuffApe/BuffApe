import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser } from './commands/prototype/browser.ts';
import { prototypeMetro } from './test/prototype-metro-fixture.ts';

let browser: Awaited<ReturnType<typeof launchBrowser>>;
beforeAll(async () => {
  browser = await launchBrowser();
});
afterAll(async () => {
  await browser?.close();
});
async function listen(server: Server) {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No address');
  return address.port;
}
async function close(server: Server) {
  server.closeAllConnections();
  await new Promise<void>((done) => server.close(() => done()));
}

describe.each([
  '../../apps/playground/app/metro.config.js',
  './templates/product/apps/app/metro.config.cjs',
])('CSP allow-list in headless Chromium: %s', (config) => {
  it.each(['*', '*.localhost', '%2a.localhost', '%2A.localhost', '＊.localhost'])(
    'refuses an outsider that would match launch host %s, while exact-origin and own-tab still paint',
    async (host) => {
      let appOrigin = '';
      const outsider = createServer((_req, res) => {
        res.setHeader('content-type', 'text/html');
        res.end(`<!doctype html><iframe src="${appOrigin}/prototype?apeNav=fixture"></iframe>`);
      });
      const port = await listen(outsider);
      const outsiderOrigin = `http://outsider.localhost:${port}`;
      let metro = prototypeMetro(config, outsiderOrigin);
      const app = createServer((req, res) => {
        res.setHeader('X-Frame-Options', 'DENY');
        metro.middleware(req, res, () => {
          res.setHeader('content-type', 'text/html');
          res.end('<!doctype html><div data-home>Painted prototype home</div>');
        });
      });
      appOrigin = `http://127.0.0.1:${await listen(app)}`;
      const context = await browser.newContext();
      const page = await context.newPage();
      try {
        // Positive control: this same ancestor and child paint with the exact configured origin.
        await page.goto(outsiderOrigin);
        await page.frameLocator('iframe').locator('[data-home]').waitFor();
        metro = prototypeMetro(config, `http://${host}:${port}`);
        const refused: string[] = [];
        page.on('console', (message) => {
          if (message.text().includes('frame-ancestors')) refused.push(message.text());
        });
        await page.reload();
        expect(await page.frameLocator('iframe').locator('[data-home]').count()).toBe(0);
        await expect.poll(() => refused.length).toBeGreaterThan(0);
        const response = await fetch(`${appOrigin}/prototype?apeNav=fixture`);
        expect(response.headers.get('content-security-policy')).toBe("frame-ancestors 'none'");
        expect(metro.env.EXPO_PUBLIC_STUDIO_ORIGIN).toBe('');
        await page.goto(`${appOrigin}/prototype?apeNav=fixture`);
        await page.locator('[data-home]').waitFor(); // Denied framing still has a usable own-tab fallback.
      } finally {
        await context.close();
        await Promise.all([close(app), close(outsider)]);
      }
    },
    20_000,
  );
});
