import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { build, stop } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from './commands/prototype/browser.ts';

const hostEntry = `
import { createRoot } from 'react-dom/client';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { studioCatalog } from './src/workbench/studio/i18n/index.ts';
import { ConsolePreview } from './src/workbench/studio/loop/ConsolePreview.tsx';
globalThis.previewEvents = [];
window.addEventListener('message', (event) => {
  const frame = document.querySelector('iframe');
  globalThis.previewEvents.push({ data: event.data, origin: event.origin,
    hidden: !!frame?.closest('[hidden]'), matchingFrame: event.source === frame?.contentWindow });
});
const translator = createI18n({ catalogs: [studioCatalog], locale: 'en' });
const url = new URLSearchParams(location.search).get('console');
createRoot(document.getElementById('root')).render(
  <I18nProvider translator={translator}><ConsolePreview scene="console" url={url} /></I18nProvider>
);
`;
const sceneEntry = `
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { createPrototype } from './src/prototype/create.tsx';
function ConsoleView({ label }) {
  useEffect(() => { parent.postMessage({ type: 'fixture-mounted' }, '*'); }, []);
  return <p>{label}</p>;
}
const Prototype = createPrototype({ product: { name: 'Fixture', locales: ['en'] },
  scenes: { scenes: [{ key: 'console', title: 'Console', surface: 'admin', frame: 'admin',
    view: 'Console', props: { label: 'Healthy console' } }], flows: [] },
  views: { Console: ConsoleView }
});
createRoot(document.getElementById('root')).render(<Prototype />);
`;

async function bundle(contents: string): Promise<string> {
  const result = await build({
    stdin: {
      contents,
      resolveDir: fileURLToPath(new URL('../../admin-shell/', import.meta.url)),
      loader: 'tsx',
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    minify: true,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  });
  if (!result.outputFiles[0]) throw new Error('Missing fixture bundle');
  return result.outputFiles[0].text;
}
async function serve(script: string): Promise<Server> {
  const server = createServer((req, res) => {
    if (req.url === '/fixture.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      return res.end(script);
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(
      '<!doctype html><html><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>',
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server;
}
async function close(server?: Server) {
  if (!server) return;
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}
type PreviewEvent = {
  data: { type: string; status?: string };
  origin: string;
  hidden: boolean;
  matchingFrame: boolean;
};

it('readies a healthy cross-origin console that starts hidden in Chromium', async () => {
  let scripts: string[];
  try {
    scripts = await Promise.all([bundle(hostEntry), bundle(sceneEntry)]);
  } finally {
    stop();
  }
  let host: Server | undefined;
  let scene: Server | undefined;
  let browser: Awaited<ReturnType<typeof launchBrowser>> | undefined;
  try {
    host = await serve(scripts[0] ?? '');
    scene = await serve(scripts[1] ?? '');
    const hostOrigin = `http://localhost:${(host.address() as AddressInfo).port}`;
    const sceneOrigin = `http://127.0.0.1:${(scene.address() as AddressInfo).port}`;
    expect(sceneOrigin).not.toBe(hostOrigin);
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
    page.setDefaultTimeout(5000);
    await page.goto(`${hostOrigin}/?${new URLSearchParams({ console: sceneOrigin })}`);
    await page.waitForFunction(() =>
      (globalThis as unknown as { previewEvents: PreviewEvent[] }).previewEvents.some(
        (event) => event.data.type === 'fixture-mounted',
      ),
    );
    const events = () =>
      page.evaluate(
        () => (globalThis as unknown as { previewEvents: PreviewEvent[] }).previewEvents,
      );
    expect((await events()).find((event) => event.data.type === 'fixture-mounted')).toMatchObject({
      hidden: true,
      matchingFrame: true,
      origin: sceneOrigin,
    });
    const iframe = page.locator('iframe');
    expect(await iframe.evaluate((node) => (node as HTMLIFrameElement).contentDocument)).toBeNull();
    await page.getByRole('status').filter({ hasText: 'Console preview ready' }).waitFor();
    expect(await iframe.isVisible()).toBe(true);
    expect(await page.getByRole('button', { name: 'Open console viewer' }).isVisible()).toBe(true);
    expect(
      (await events()).filter(
        (event) => event.data.type === 'buffcore:prototype-scene' && event.data.status === 'ready',
      ),
    ).toEqual([
      expect.objectContaining({ origin: sceneOrigin, hidden: true, matchingFrame: true }),
    ]);
  } finally {
    await browser?.close();
    await Promise.all([close(host), close(scene)]);
  }
}, 30_000);
