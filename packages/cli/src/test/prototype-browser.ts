import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineScenes, FRAME_SIZES } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import { launchBrowser } from '../commands/prototype/browser.ts';
import type { Run } from '../commands/prototype/scene.ts';

export const chromiumInstalled = await launchBrowser().then(
  (browser) => browser.close().then(() => true),
  () => false,
);

/** A scene page like the shells': the language on <html>, the view in #root. */
function scenePage(locale: string): string {
  const pseudo = locale === 'en-XA';
  return `<!doctype html><html lang="${locale}"><body style="margin:0;font:16px sans-serif">
<style>@keyframes fade { from { opacity: 0 } to { opacity: 1 } }</style>
<div id="root">
  <p>${pseudo ? '[Ŵéļçóɱé ···]' : 'Welcome'}</p>
  <p>Sign in</p>
  <p>Groceries for Sunday</p>
  <p style="color:#aaa">${pseudo ? '[Ƒáíñţ ··]' : 'Faint'}</p>
  <p style="animation:fade 400ms 300ms both">Fades in</p>
  <pre translate="no">{ "text": "data shown as JSON" }</pre>
  <div style="width:60px;overflow:hidden;white-space:nowrap">${pseudo ? '[Šáṽé ţĥé ñóţé ·····]' : 'Save'}</div>
  <div style="height:20px;overflow-x:hidden;overflow-y:auto"><p>${pseudo ? '[Šçŕóļļš ··]' : 'Scrolls'}</p><p>2</p></div>
  <button style="width:120px;height:48px">${pseudo ? '[Šáṽé ··]' : 'Save'}</button>
  <button style="width:30px;height:30px" aria-label="${pseudo ? '[Çļóšé ··]' : 'Close'}">×</button>
  <input autofocus aria-label="Note" style="width:200px;height:48px">
</div></body></html>`;
}

/**
 * A phone-width page where boxes run past an edge: one past the screen's, one past a clipping
 * parent's. A wide box in a scrolling parent, and a title cut off with an ellipsis, are fine.
 */
const edgePage = (
  planted: boolean,
  locale: string,
) => `<!doctype html><html lang="${locale}"><body style="margin:0">
<div id="root">
  <div style="width:300px;overflow-x:auto"><div style="width:600px;height:20px">Scrolls</div></div>
  <div style="width:100px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><span>A very long note title</span></div>
  ${planted ? '<div style="width:500px;height:20px">Planted</div>' : ''}
  ${planted ? '<div style="width:100px;overflow:hidden"><button style="width:200px">Cut</button></div>' : ''}
</div></body></html>`;

/** A scene page that draws at once, with one line too faint to read. */
const quickPage = (locale: string) =>
  `<!doctype html><html lang="${locale}"><body style="font-family:Inter,sans-serif"><div id="root"><p style="color:#aaa">Faint</p></div></body></html>`;

const fontPage = (locale: string) =>
  `<!doctype html><html lang="${locale}"><body style="font-family:Inter,system-ui,sans-serif">
  <div id="root">
    <h1>Overview</h1>
    <p>Recent activity</p><p>Another row</p>
    <code style="font:inherit">Code sample</code>
  </div>
</body></html>`;

/** A console scene with an app scene framed in it, and that app scene, which draws late. */
const consolePage = `<!doctype html><html lang="en"><body><div id="root">
  <iframe src="/_scene?key=late&locale=es" title="App"></iframe>
</div></body></html>`;
const lateScenePage = `<!doctype html><html><body><div id="root"></div><script>
  setTimeout(() => {
    document.documentElement.lang = 'es';
    document.getElementById('root').innerHTML = '<p>Dibujada</p>';
  }, 500);
</script></body></html>`;

export const smallScenes = (surfaces: ('app' | 'admin')[] = ['app']) =>
  defineScenes({
    scenes: surfaces.map((surface, i) => ({
      key: `fu1-${i}`,
      title: `FU1 ${i}`,
      surface,
      view: 'V',
      props: {},
    })),
  });
export function browserFixture() {
  let server: Server;
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ape-snapshot-'));
    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (url.pathname === '/m.js') {
        response.setHeader('content-type', 'text/javascript');
        return response.end(`document.getElementById('root').innerHTML = '<p>Drawn</p>';`);
      }
      response.setHeader('content-type', 'text/html; charset=utf-8');
      if (url.searchParams.get('key') === 'module')
        return response.end(
          `<!doctype html><html lang="en"><body><div id="root"></div><script type="module" src="/m.js"></script></body></html>`,
        );
      if (url.pathname === '/console') return response.end(consolePage);
      if (url.searchParams.get('key') === 'fonts')
        return response.end(fontPage(url.searchParams.get('locale') ?? 'en'));
      if (url.searchParams.get('key') === 'late') return response.end(lateScenePage);
      if (url.searchParams.get('key') === 'sticks-out')
        return response.end(edgePage(true, url.searchParams.get('locale') ?? 'en'));
      if (url.searchParams.get('key') === 'holds')
        return response.end(edgePage(false, url.searchParams.get('locale') ?? 'en'));
      if (url.searchParams.get('key')?.startsWith('fu1-'))
        return response.end(quickPage(url.searchParams.get('locale') ?? 'en'));
      if (['home', 'settings'].includes(url.searchParams.get('key') ?? ''))
        return response.end(quickPage(url.searchParams.get('locale') ?? 'en'));
      response.end(scenePage(url.searchParams.get('locale') ?? 'en'));
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  });
  afterAll(async () => {
    server?.close();
    await rm(dir, { recursive: true, force: true });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  const url = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const run = async (name: string): Promise<Run> => {
    const out = join(dir, name);
    await mkdir(out, { recursive: true });
    return {
      looks: [themes.neutral],
      frames: FRAME_SIZES,
      product: 'neutral',
      locales: ['en'],
      first: 'en',
      intl: new Set(),
      urls: { app: url(), admin: url() },
      commit: name,
      out,
      photosOnly: true,
    };
  };

  return {
    run,
    get dir() {
      return dir;
    },
    get url() {
      return url();
    },
  };
}
