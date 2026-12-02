// The snapshot waits for a scene's fonts and pictures before each picture, for at most a while.
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser, openPage, openScene, waitForScene } from './commands/prototype/browser.ts';
import { chromiumInstalled } from './test/prototype-browser.ts';

const font = await readFile(
  new URL('../../../apps/playground/design/fonts/InterVariable.woff2', import.meta.url),
);
// A 1 x 1 PNG.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

// The view draws after the page loads, as an app does: text in a slow face, a slow picture, and
// a lazy picture below the fold.
const page = (picture: string) => `<!doctype html><html><head><style>
@font-face{font-family:"Slow Face";src:url(/slow.woff2) format("woff2");font-weight:100 900}
</style></head><body><div id="root"></div><script>
setTimeout(() => {
  document.documentElement.lang = 'en';
  document.getElementById('root').innerHTML =
    '<p style="font-family:Slow Face">Overview</p><img id="slow" src="${picture}" alt="">' +
    '<div style="height:3000px"></div><img id="lazy" loading="lazy" src="/lazy.png" alt="">';
}, 100);
</script></body></html>`;

let server: Server;
let url = '';
beforeAll(async () => {
  server = createServer(async (request, response) => {
    const path = new URL(request.url ?? '/', 'http://x').pathname;
    if (path === '/never.png') return; // never answers
    if (path === '/slow.woff2' || path === '/slow.png') await delay(1_500);
    if (path === '/slow.woff2') response.setHeader('content-type', 'font/woff2');
    else if (path.endsWith('.png')) response.setHeader('content-type', 'image/png');
    else response.setHeader('content-type', 'text/html');
    response.end(
      path === '/slow.woff2'
        ? font
        : path.endsWith('.png')
          ? png
          : page(path === '/stuck' ? '/never.png' : '/slow.png'),
    );
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

describe.skipIf(!chromiumInstalled)('the snapshot’s wait for fonts and pictures', () => {
  it('shoots only once the theme’s face and every picture, lazy ones too, have loaded', async () => {
    const browser = await launchBrowser();
    try {
      const tab = await openPage(browser, { width: 800, height: 600 });
      expect(await openScene(tab, `${url}/scene`, 'en')).toBe(false);
      expect(
        await tab.evaluate(() => ({
          face: [...document.fonts].find((face) => face.family.includes('Slow Face'))?.status,
          pictures: [...document.images].map((image) => image.complete && image.naturalWidth),
        })),
      ).toEqual({ face: 'loaded', pictures: [1, 1] });
    } finally {
      await browser.close();
    }
  }, 60_000);

  it('stops waiting for a picture that never arrives, and says so', async () => {
    const browser = await launchBrowser();
    try {
      const tab = await openPage(browser, { width: 800, height: 600 });
      await tab.goto(`${url}/stuck`, { waitUntil: 'load' });
      const started = Date.now();
      expect(await waitForScene(tab, 'en', { mediaWait: 2_000 })).toBe(true);
      expect(Date.now() - started).toBeLessThan(10_000);
    } finally {
      await browser.close();
    }
  }, 60_000);
});
