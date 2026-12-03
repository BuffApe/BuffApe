// A marked screen's picture in Playwright's Chromium: the running app's page at the marked size,
// with the marks drawn and numbered. Skipped when Playwright's Chromium isn't installed.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { MarkShotBody } from '@buffcore/contracts/workbench';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser } from './commands/prototype/browser.ts';
import { ShotMoved, ShotTimeout, shootMarks, shotAddress } from './commands/prototype/mark-shot.ts';

const installed = await launchBrowser().then(
  (browser) => browser.close().then(() => true),
  () => false,
);

const body: MarkShotBody = {
  journey: 'order',
  step: 1,
  locale: 'en',
  mode: 'light',
  view: { width: 390, height: 600 },
  marks: [
    { n: 1, kind: 'comment', box: { x: 40, y: 40, w: 0, h: 0 } },
    { n: 2, kind: 'area', box: { x: 100, y: 200, w: 120, h: 60 } },
    {
      n: 3,
      kind: 'draw',
      points: [
        [50, 400],
        [150, 420],
        [250, 400],
      ],
    },
  ],
};

/** A PNG's size, from its header. */
const size = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

describe.skipIf(!installed)('a marked screen, shot by the snapshot’s browser', () => {
  let browser: Browser;
  let server: Server;
  let other: Server;
  let asked = '';
  const elsewhere: string[] = [];
  const otherPort = () => (other.address() as AddressInfo).port;
  const at = (path: string) =>
    new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`);
  /** The color of one pixel of a PNG, read in the browser. */
  const pixel = async (png: Buffer, x: number, y: number) => {
    const page = await browser.newPage();
    await page.setContent(`<img src="data:image/png;base64,${png.toString('base64')}">`);
    const rgb = await page.evaluate(
      async ([px, py]) => {
        const image = document.querySelector('img') as HTMLImageElement;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d') as CanvasRenderingContext2D;
        context.drawImage(image, 0, 0);
        return [...context.getImageData(px as number, py as number, 1, 1).data].slice(0, 3);
      },
      [x, y],
    );
    await page.close();
    return rgb;
  };
  beforeAll(async () => {
    server = createServer((req, res) => {
      asked = req.url ?? '';
      if (req.url?.startsWith('/hang')) return;
      if (req.url?.startsWith('/away')) {
        res.writeHead(302, { location: `http://127.0.0.1:${otherPort()}/elsewhere` });
        return res.end();
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      if (req.url?.startsWith('/tall'))
        return res.end(
          '<!doctype html><body style="margin:0"><div style="height:1500px;background:#fff"></div><div style="height:2000px;background:#000"></div></body>',
        );
      if (req.url?.startsWith('/leaks'))
        return res.end(
          `<!doctype html><body><img src="http://127.0.0.1:${otherPort()}/pixel"><script>new WebSocket('ws://127.0.0.1:${otherPort()}/socket')</script></body>`,
        );
      res.end('<!doctype html><body style="margin:0;background:#fff"><p>App</p></body>');
    });
    other = createServer((req, res) => {
      elsewhere.push(req.url ?? '');
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!doctype html><body>Another host</body>');
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    // A WebSocket's opening handshake reaches the other host as an upgrade request.
    other.on('upgrade', (req, socket) => {
      elsewhere.push(req.url ?? '');
      socket.destroy();
    });
    await new Promise<void>((done) => other.listen(0, '127.0.0.1', done));
    browser = await launchBrowser();
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    await new Promise((done) => server?.close(done));
    await new Promise((done) => other?.close(done));
  }, 60_000);

  it('opens the app at the marked step and size, and draws the marks on it', async () => {
    const { port } = server.address() as AddressInfo;
    const url = shotAddress(`http://127.0.0.1:${port}`, body, crypto.randomUUID());
    const png = await shootMarks(browser, url, body);
    expect(size(png)).toEqual({ width: 390, height: 600 });
    expect(asked).toMatch(
      /^\/prototype\?embed=1&apeNav=[0-9a-f-]{36}&studioPreview=1&locale=en&mode=light&journey=order&step=1$/,
    );
    // The first mark's dot is drawn where it was made: the page's white is covered there.
    const page = await browser.newPage();
    await page.setContent(`<img src="data:image/png;base64,${png.toString('base64')}">`);
    const pixel = await page.evaluate(async () => {
      const image = document.querySelector('img') as HTMLImageElement;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d') as CanvasRenderingContext2D;
      context.drawImage(image, 0, 0);
      return [...context.getImageData(34, 46, 1, 1).data];
    });
    await page.close();
    expect(pixel.slice(0, 3)).not.toEqual([255, 255, 255]);
  }, 60_000);

  it('gives up on an app that never answers within the limit, and closes its context', async () => {
    const started = Date.now();
    await expect(shootMarks(browser, at('/hang'), body, 1_500)).rejects.toBeInstanceOf(ShotTimeout);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(browser.contexts()).toHaveLength(0);
  }, 60_000);

  it('reaches only the app’s own origin, and refuses a page that moved elsewhere', async () => {
    await shootMarks(browser, at('/leaks'), body);
    expect(elsewhere).toEqual([]);
    await expect(shootMarks(browser, at('/away'), body)).rejects.toBeInstanceOf(ShotMoved);
  }, 60_000);

  it('scrolls the picture as the app was scrolled when marked', async () => {
    const top = await shootMarks(browser, at('/tall'), {
      ...body,
      marks: [body.marks[1] as never],
    });
    const scrolled = await shootMarks(browser, at('/tall'), {
      ...body,
      marks: [body.marks[1] as never],
      scroll: { page: { x: 0, y: 1600 }, inner: { x: 0, y: 0 } },
    });
    expect(await pixel(top, 5, 5)).toEqual([255, 255, 255]);
    expect(await pixel(scrolled, 5, 5)).toEqual([0, 0, 0]);
  }, 60_000);
});
