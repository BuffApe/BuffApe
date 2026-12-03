// @vitest-environment node

import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { launchBrowser } from '../../../../cli/src/commands/prototype/browser.ts';
import { unreadableText } from '../../../../cli/src/commands/prototype/readable.ts';
import {
  type MetroMiddleware,
  prototypeMetro,
} from '../../../../cli/src/test/prototype-metro-fixture.ts';
import { loopFacts } from './test/loop-fixture.tsx';
import { hiddenPane, showPane, stallPane } from './test/prototype-hidden.fixture.ts';

// Keep server-only Node timer types outside this browser package's DOM type graph.
const nodeModule = (file: string) =>
  pathToFileURL(resolve(import.meta.dirname, '../../../../cli/src/commands/ui', file)).href;
const { probeUrl } = await import(nodeModule('app-probe.ts'));
const { localStudioOrigin } = await import(nodeModule('prototype-origin.ts'));
const { Runner } = await import(nodeModule('runner.ts'));
const { createUiServer, listenLocal } = await import(nodeModule('server.ts'));
const { Stack } = await import(nodeModule('stack.ts'));

type Browser = Awaited<ReturnType<typeof launchBrowser>>;
type ChildFrame = NonNullable<ReturnType<Awaited<ReturnType<Browser['newPage']>>['frame']>>;
async function challenge(frame: ChildFrame) {
  await frame.waitForFunction(
    () => !!(window as unknown as { pr1Challenge?: { document: string } }).pr1Challenge?.document,
  );
  return frame.evaluate(
    () =>
      (window as unknown as { pr1Challenge: { document: string; navigation: string } })
        .pr1Challenge,
  );
}
let browser: Browser;
let studioScript: string;
let liveStudioScript: string;
let appScript: string;
let consoleScript: string;
let bundler: { stop: () => void };
const reviewFolder = resolve(
  import.meta.dirname,
  '../../../../../apps/playground/prototype/snapshots/ec2df8ea/pr1-review',
);
const reviewReadings: unknown[] = [];
const journeysFile = new URL(
  '../../../../cli/templates/product/prototype/journeys.ts',
  import.meta.url,
).href;
const { journeys } = await import(journeysFile);
beforeAll(async () => {
  const build = createRequire(new URL('../../../../cli/package.json', import.meta.url))('esbuild');
  bundler = build;
  const appRequire = createRequire(new URL('../../../../app-shell/package.json', import.meta.url));
  const common = {
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    jsx: 'automatic',
    logLevel: 'silent',
    define: {
      'process.env.NODE_ENV': '"production"',
      'process.env.EXPO_PUBLIC_STUDIO_ORIGIN': '"__PR1_STUDIO__"',
    },
    plugins: [
      {
        name: 'scratch-mutations',
        setup(plugin: {
          onLoad: (filter: { filter: RegExp }, load: (args: { path: string }) => unknown) => void;
        }) {
          for (const [file, scratch] of [
            ['PrototypeAppFrame.tsx', process.env.PR1_MUTANT_APP],
            ['home-route.tsx', process.env.PR1_MUTANT_ROUTE],
            ['usePrototypeFrame.ts', process.env.PR1_MUTANT_HOOK],
            ['prototype-document.ts', process.env.PR1_MUTANT_DOCUMENT],
            ['prototype-bridge.ts', process.env.PR1_MUTANT_BRIDGE],
            ['prototype-focus.ts', process.env.PR1_MUTANT_FOCUS],
            ['home-discovery.ts', process.env.F116_MUTANT_DISCOVERY],
          ]) {
            if (scratch && file)
              plugin.onLoad({ filter: new RegExp(`${file.replace('.', '\\.')}$`) }, (args) => ({
                contents: readFileSync(scratch, 'utf8'),
                loader: 'tsx',
                resolveDir: dirname(args.path),
              }));
          }
        },
      },
    ],
  };
  const studio = await build.build({
    ...common,
    entryPoints: [fileURLToPath(new URL('./test/prototype-studio.fixture.tsx', import.meta.url))],
  });
  studioScript = studio.outputFiles[0].text;
  const liveStudio = await build.build({
    ...common,
    stdin: {
      resolveDir: import.meta.dirname,
      contents: `import { mountStudio } from './mount.tsx';
        mountStudio(document.getElementById('root'), { token: 'pr1-fixture-token', locale: 'en' });`,
    },
  });
  liveStudioScript = liveStudio.outputFiles[0].text;
  const consoleBundle = await build.build({
    ...common,
    entryPoints: [fileURLToPath(new URL('./test/prototype-console.fixture.tsx', import.meta.url))],
  });
  consoleScript = consoleBundle.outputFiles[0].text;
  const app = await build.build({
    ...common,
    entryPoints: [fileURLToPath(new URL('./test/prototype-app.fixture.tsx', import.meta.url))],
    alias: {
      'react-native': appRequire.resolve('react-native-web'),
      'react-native-unistyles': fileURLToPath(
        new URL('./test/prototype-unistyles.fixture.ts', import.meta.url),
      ),
      'react-native-svg': fileURLToPath(
        new URL('../../../../ui/src/vitest/svg.ts', import.meta.url),
      ),
    },
  });
  appScript = app.outputFiles[0].text;
  browser = await launchBrowser();
}, 60_000);
afterAll(async () => {
  await browser?.close();
  bundler?.stop();
  if (process.env.PR1_REVIEW_IMAGES === '1')
    writeFileSync(
      join(reviewFolder, 'readings.json'),
      `${JSON.stringify(reviewReadings, null, 2)}\n`,
    );
});
async function listen(server: Server) {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No server address');
  return `http://127.0.0.1:${address.port}`;
}
const close = (server: Server) =>
  new Promise<void>((done) => {
    server.closeAllConnections();
    server.close(() => done());
  });
function wire(origin: string, navigation: string | null) {
  return `<script>
    const wireChannel=new MessageChannel(); window.pr1Port=wireChannel.port1; window.pr1Shown=[];
    wireChannel.port1.onmessage=e=>window.pr1Shown.push(e.data);
    window.pr1Send=data=>{window.pr1Port.postMessage(data);let d;try{d=JSON.parse(data)}catch{return};
      if(d.type==='ape:prototype:reply')window.pr1Port.postMessage(JSON.stringify({...d,type:'ape:prototype:heartbeat',journeys:undefined,counter:1}));};
    const hello=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
    window.addEventListener('message',e=>{if(e.origin!==${JSON.stringify(origin)}||e.source!==parent)return;
      const d=JSON.parse(e.data);if(d.type==='ape:prototype:discover'&&d.hello===hello)
        window.readyData=JSON.stringify({type:'ape:prototype:reply',version:2,navigation:${JSON.stringify(navigation)},document:d.document,journeys:[{key:'only',title:'Only executable journey',steps:1}]});});
    parent.postMessage(JSON.stringify({type:'ape:prototype:hello',version:2,navigation:${JSON.stringify(navigation)},hello}),${JSON.stringify(origin)},[wireChannel.port2]);
  </script>`;
}
/** A document on `from` that replaces itself, same path and query, with the other loopback name. */
function moveScript(from: string, after: number) {
  const to = from === 'localhost' ? '127.0.0.1' : 'localhost';
  return `<script>if(location.hostname===${JSON.stringify(from)})setTimeout(()=>location.replace(location.href.replace(${JSON.stringify(`//${from}:`)},${JSON.stringify(`//${to}:`)})),${after})</script>`;
}
/**
 * The test clock runs faster than the app's beats cross processes (on a loaded machine, by real
 * hundreds of milliseconds): give them real time between steps. A real tab has one clock.
 */
const beatsArrive = () => new Promise((resolve) => setTimeout(resolve, 500));
async function channelReply(frame: ChildFrame, data: string) {
  await frame.evaluate(
    (data) => (window as unknown as { pr1Send: (data: string) => void }).pr1Send(data),
    data,
  );
}
type Behavior = 'ready' | 'alive' | 'silent' | 'denied' | 'slow' | 'empty' | 'notes' | 'preload';
async function fixture(
  behavior: Behavior = 'ready',
  home: boolean | 'failed' = true,
  metroFile = '../../apps/playground/app/metro.config.js',
  legacyOrigin = false,
  liveHost?: '127.0.0.1' | 'localhost',
) {
  let studioOrigin = '';
  let appStudioOrigin = '';
  let prototypeHeaders: MetroMiddleware = (_req, _res, next) => next();
  let pendingLoad: ServerResponse | undefined;
  let hangNextDocument = false;
  let toLocalhost = false;
  let failFirst = false;
  let documentLoads = 0;
  // F105: after it answered, the framed document moves itself to the other loopback spelling.
  let moveAfter = 0;
  let moveFrom = '127.0.0.1';
  let executable = journeys;
  const app = createServer((req, res) => {
    if (toLocalhost && req.headers.host?.startsWith('127.0.0.1')) {
      // A dev server that answers on localhost for the 127.0.0.1 address the studio was given.
      res.writeHead(302, {
        location: `http://localhost:${req.headers.host.split(':')[1]}${req.url}`,
      });
      res.end();
      return;
    }
    prototypeHeaders(req, res, () => {});
    if (res.writableEnded) return;
    const path = new URL(req.url ?? '/', 'http://fixture').pathname;
    if (path === '/hold.js') {
      res.setHeader('content-type', 'text/javascript');
      res.setHeader('cache-control', 'no-store');
      pendingLoad = res;
      return;
    }
    if (path === '/redirect') {
      res.writeHead(302, { location: `${studioOrigin}/` });
      res.end();
      return;
    }
    if (path === '/app.js') {
      res.setHeader('content-type', 'text/javascript');
      res.end(appScript.replaceAll('__PR1_STUDIO__', appStudioOrigin));
      return;
    }
    if (new URL(req.url ?? '/', 'http://fixture').searchParams.has('attackerMessage')) {
      res.setHeader('content-type', 'text/html');
      res.end(
        `<!doctype html><script>parent.postMessage(new URL(location.href).searchParams.get('attackerMessage'), ${JSON.stringify(studioOrigin)})</script>`,
      );
      return;
    }
    res.setHeader('content-type', 'text/html');
    const navigation = new URL(req.url ?? '/', 'http://fixture').searchParams.get('apeNav');
    if (navigation && ++documentLoads === 1 && failFirst) {
      res.end('<!doctype html><p>The first document did not start.</p>');
      return;
    }
    if (hangNextDocument) {
      res.end(`<!doctype html><p>Stalled replacement</p><script>
        window.replayed=[];for(const raw of [window.name,sessionStorage.getItem('pr1-copied')]){try{const d=JSON.parse(raw);if(d?.document)window.replayed.push(d)}catch{}}
        window.replayCount=0;let counter=1000;setInterval(()=>{for(const d of window.replayed){
          parent.postMessage(JSON.stringify({type:'ape:prototype:heartbeat',version:2,navigation:d.navigation,document:d.document,counter:++counter}),${JSON.stringify(studioOrigin)});window.replayCount++;}},3000);
        </script><script async src="/hold.js"></script>`);
      return;
    }
    if (behavior === 'preload') {
      res.end(
        `<!doctype html><div>Waiting for load</div>${wire(studioOrigin, navigation)}<script async src="/hold.js"></script>`,
      );
      return;
    }
    if (behavior === 'slow') {
      res.end('<!doctype html><script src="/hold.js"></script>');
      return;
    }
    if (behavior === 'denied') res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
    res.end(
      `<!doctype html><html><head><style>html,body,#root{height:100%;margin:0}#root{display:flex;flex-direction:column}*{box-sizing:border-box}</style></head><body><div id="root"></div><script>window.pr1Journeys=${JSON.stringify(executable)}</script>${behavior === 'empty' || behavior === 'notes' ? `<script>history.replaceState(null,"",location.href+"&${behavior}=1")</script>` : ''}${behavior === 'silent' ? wire(studioOrigin, navigation) : '<script type="module" src="/app.js"></script>'}${behavior === 'alive' ? '<script async src="/hold.js"></script>' : ''}${moveAfter ? moveScript(moveFrom, moveAfter) : ''}</body></html>`,
    );
  });
  const appOrigin = await listen(app);
  const state = loopFacts();
  state.work = { worktrees: [], clashes: [], merging: null };
  state.versions = [];
  state.viewer = { name: 'Reviewer', role: 'owner', rights: 'all', own: true };
  state.committedLevel = state.effectiveLevel = 'guide';
  state.appUrl = appOrigin;
  state.stack = {
    state: 'running',
    app: appOrigin,
    admin: '',
    api: '',
    answers: { app: true, admin: true, api: true },
  };
  const root = mkdtempSync(join(tmpdir(), 'buffcore-pr1-studio-'));
  let launchEnvironment: NodeJS.ProcessEnv | undefined;
  const stack = new Stack(
    root,
    { app: appOrigin, admin: '', api: '' },
    (spec: { environment?: NodeJS.ProcessEnv }) => {
      launchEnvironment = spec.environment;
      return Object.assign(new EventEmitter(), { exitCode: null }) as ChildProcess;
    },
    async () => false,
  );
  const studio = createUiServer({
    token: 'pr1-fixture-token',
    product: 'PR1 temporary product',
    script: async () =>
      liveHost ? liveStudioScript : `window.pr1Facts=${JSON.stringify(state)};\n${studioScript}`,
    stack,
    runner: new Runner(root),
    plan: () => {
      if (home === 'failed') throw new Error('Failed plan read');
      return { changes: [], seeds: [], prototypeHome: home };
    },
  });
  studioOrigin = localStudioOrigin(await listenLocal(studio, 0)) ?? '';
  const configuredStudio = liveHost ? studioOrigin.replace('127.0.0.1', liveHost) : studioOrigin;
  const outsider = createServer((req, res) => {
    if (req.url?.startsWith('/console.js')) {
      res.setHeader('content-type', 'text/javascript');
      res.end(consoleScript);
      return;
    }
    res.setHeader('content-type', 'text/html');
    if (req.url?.startsWith('/console?')) {
      res.end(
        '<!doctype html><div id="root"></div><script type="module" src="/console.js"></script>',
      );
      return;
    }
    res.end(
      `<!doctype html><iframe src="${appOrigin}${new URL(req.url ?? '/', 'http://fixture').searchParams.get('route') ?? '/prototype'}?embed=1&apeNav=${crypto.randomUUID()}"></iframe>`,
    );
  });
  const otherOrigin = await listen(outsider);
  if (liveHost) {
    state.appUrl = appOrigin.replace('127.0.0.1', liveHost);
    state.stack.app = state.appUrl;
    state.stack.api = otherOrigin.replace('127.0.0.1', liveHost);
  }
  const consoleOrigin = otherOrigin.replace('127.0.0.1', 'localhost');
  stack.begin();
  await vi.waitFor(() => expect(launchEnvironment).toBeDefined());
  const metro = prototypeMetro(
    metroFile,
    liveHost
      ? configuredStudio
      : legacyOrigin
        ? studioOrigin.replace('127.0.0.1', 'localhost')
        : launchEnvironment?.EXPO_PUBLIC_STUDIO_ORIGIN,
    consoleOrigin,
  );
  prototypeHeaders = metro.middleware;
  // Also exercise upgraded app-shell against a product still passing the old raw launch value.
  appStudioOrigin = legacyOrigin
    ? studioOrigin.replace('127.0.0.1', 'localhost')
    : (metro.env.EXPO_PUBLIC_STUDIO_ORIGIN ?? '');
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    hasTouch: true,
  });
  await context.addInitScript({
    content: `globalThis.__name = (fn) => fn;window.pr1MessageCount=0;
    const portPost=MessagePort.prototype.postMessage;MessagePort.prototype.postMessage=function(...args){try{const d=JSON.parse(args[0]);if(d.type==='ape:prototype:heartbeat')window.pr1HeartbeatCounter=d.counter;}catch{}return portPost.apply(this,args)};
    window.addEventListener('message', e => {window.pr1MessageCount++;if(typeof e.data==='string'&&e.data.length<=512){try{const d=JSON.parse(e.data);if(d.type==='ape:prototype:discover'){window.pr1Challenge=d;window.pr1ChallengeCount=(window.pr1ChallengeCount??0)+1}}catch{}}});`,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  return {
    page,
    appOrigin,
    studioOrigin,
    configuredStudio,
    consoleOrigin,
    otherOrigin,
    state,
    probeFrame: () => probeUrl(state.appUrl ?? appOrigin, studioOrigin),
    stopApp: () => close(app),
    failFirstDocument: () => {
      failFirst = true;
    },
    documentLoads: () => documentLoads,
    hangNextDocument: () => {
      hangNextDocument = true;
    },
    oneStep: () => {
      executable = journeys.slice(0, 1).map((journey: (typeof journeys)[number]) => ({
        ...journey,
        steps: journey.steps.slice(0, 1),
      }));
    },
    /** The app address as given to the studio: localhost, while the studio page is on 127.0.0.1. */
    spelledLocalhost: () => {
      const given = appOrigin.replace('127.0.0.1', 'localhost');
      state.appUrl = given;
      state.stack = { ...state.stack, app: given };
    },
    toLocalhost: () => {
      toLocalhost = true;
    },
    /** The framed document on `from` replaces itself with the other spelling after `after` ms. */
    moveLater: (after: number, from = '127.0.0.1') => {
      moveAfter = after;
      moveFrom = from;
    },
    many: (count: number, heavy = false) => {
      const first = journeys[0];
      executable = Array.from({ length: count }, (_, index) => ({
        ...first,
        key: `many-${index + 1}`,
        ...(heavy
          ? {
              title: `Heavy ${index + 1} ${'T'.repeat(220)}`,
              steps: Array.from(
                { length: 1000 },
                (_, step) => first.steps[step % first.steps.length],
              ),
            }
          : {}),
      }));
    },
    releaseLoad: async () => {
      await vi.waitFor(() => expect(pendingLoad).toBeDefined());
      pendingLoad?.end('// loaded');
      pendingLoad = undefined;
    },
    open: async (locale = 'en', mode = 'light', flag?: string) => {
      const search = new URLSearchParams({ locale, mode });
      if (flag) search.set(flag, '1');
      await page.goto(`${configuredStudio}/?${search}${liveHost ? '#/prototype' : ''}`);
      await page.locator('main h1').waitFor();
    },
    close: async () => {
      await context.close();
      stack.release();
      await Promise.all([close(app), close(studio), close(outsider)]);
      if (!root.startsWith(join(tmpdir(), 'buffcore-pr1-studio-')))
        throw new Error('Unexpected product path');
      rmSync(root, { recursive: true, force: true });
    },
  };
}
type StudioBrowserPage = Awaited<ReturnType<Browser['newPage']>>;
const appFrame = (page: StudioBrowserPage) => page.frameLocator('[data-prototype-home]');
const readyPicker = (page: StudioBrowserPage) =>
  page.locator('[data-journey-picker]:enabled:not([aria-disabled="true"])');
async function paneChallenge(page: StudioBrowserPage) {
  const frame = await (await page.locator('[data-prototype-home]').elementHandle())?.contentFrame();
  if (!frame) throw new Error('No app frame');
  // Poll from the test process: an occluded frame has no animation-frame polling either.
  await expect
    .poll(() =>
      frame.evaluate(() => !!(window as unknown as { pr1Challenge?: unknown }).pr1Challenge),
    )
    .toBe(true);
}
const hasFocus = (target: ReturnType<StudioBrowserPage['locator']>) =>
  target.evaluate((node) => node === document.activeElement);
const waitForLayout = (page: StudioBrowserPage, width: number) =>
  page
    .locator(`[data-prototype-layout][data-layout="${width === 390 ? 'narrow' : 'wide'}"]`)
    .waitFor();

async function clickWithoutFocus(button: ReturnType<StudioBrowserPage['locator']>, touch: boolean) {
  // Match browsers that don't give a button native focus on a pointer click.
  await button.evaluate((node) => {
    node.addEventListener('mousedown', (event) => event.preventDefault(), { once: true });
    node.addEventListener('click', () => node.blur(), { capture: true, once: true });
  });
  if (touch) await button.tap();
  else await button.click();
}

function twoComparableVersions(state: ReturnType<typeof loopFacts>) {
  const record = loopFacts().versions?.[0];
  const latest = record?.versions.at(-1);
  if (!record?.approved || !latest) throw new Error('No version fixture');
  record.approved.version = 1;
  record.versions.push({ ...latest, version: 3 });
  state.versions = [record];
}

const focusedName = (page: StudioBrowserPage) =>
  page.evaluate(() => {
    const node = document.activeElement;
    return (
      node &&
      [
        node.tagName,
        node.getAttribute('aria-label'),
        node.getAttribute('id'),
        node.matches('button, a') ? node.textContent?.trim() : undefined,
      ]
        .filter(Boolean)
        .join(' ')
    );
  });

async function showJourneys(page: StudioBrowserPage) {
  const picker = readyPicker(page);
  await picker.waitFor();
  if ((await picker.getAttribute('aria-expanded')) !== 'true') await picker.click();
}

async function touchTargets(buttons: ReturnType<StudioBrowserPage['locator']>, width: number) {
  expect(await buttons.count()).toBeGreaterThan(0);
  for (const button of await buttons.all()) {
    const box = await button.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
  }
}

describe('the product home inside the actual studio frame, across two real origins', () => {
  it.each(['127.0.0.1', 'localhost'] as const)(
    'F117: %s restores the preview step after an outage and a failed source read',
    async (host) => {
      const f = await fixture('notes', true, undefined, false, host);
      const { page } = f;
      let hold = false;
      let held = 0;
      const release = Promise.withResolvers<void>();
      const confirmSource = Promise.withResolvers<void>();
      try {
        await page.route('**/api/studio', async (route) => {
          if (hold) {
            held++;
            await release.promise;
            await route.abort().catch(() => {});
            return;
          }
          await route.fulfill({ json: f.state });
        });
        await page.clock.install();
        await f.open();
        expect(
          [f.configuredStudio, f.state.stack.app, f.state.stack.api].map(
            (url) => new URL(url).hostname,
          ),
        ).toEqual([host, host, host]);
        // Local Studio canonically redirects localhost; the iframe follows the resulting site.
        expect(new URL(page.url()).origin).toBe(f.studioOrigin);
        await showJourneys(page);
        await page.locator('[data-journey-choice="first-note"]').click();
        const iframe = page.locator('[data-prototype-home]');
        const overlay = page.locator('[data-preview-player]');
        const caption = overlay.getByText('The empty page invites the first note.', {
          exact: true,
        });
        await overlay.getByRole('button', { name: 'Next' }).click();
        await caption.waitFor();
        const previous = new URL((await iframe.getAttribute('src')) ?? '');
        // Next was told to the running app: the address still holds the document's first choice.
        expect(previous.searchParams.has('step')).toBe(false);
        expect(await f.probeFrame()).toBe(true);

        hold = true;
        await page.clock.runFor(6_000);
        await expect.poll(() => held).toBeGreaterThan(0);
        for (let minute = 0; minute < 6; minute++) await page.clock.fastForward(60_000);
        await page.getByText(/studio has not answered/i).waitFor();
        expect(await iframe.count()).toBe(0);
        expect(await f.probeFrame()).toBe(true);

        let sourceReads = 0;
        await page.route('**/api/state', async (route) => {
          sourceReads++;
          if (sourceReads <= 2) await route.fulfill({ status: 503 });
          else {
            await confirmSource.promise;
            await route.fulfill({ json: { prototypeHome: true } });
          }
        });
        hold = false;
        release.resolve();
        await Promise.all([
          page.waitForResponse(
            (response) =>
              new URL(response.url()).pathname === '/api/state' && response.status() === 503,
          ),
          page.evaluate(() => {
            window.dispatchEvent(new Event('blur'));
            window.dispatchEvent(new Event('focus'));
          }),
        ]);
        await readyPicker(page).first().waitFor();
        const fallback = new URL((await iframe.getAttribute('src')) ?? '');
        expect(fallback.searchParams.has('journey')).toBe(false);
        expect(fallback.searchParams.has('step')).toBe(false);
        await page.clock.runFor(5200);
        await expect.poll(() => sourceReads).toBe(2);
        await page.clock.runFor(5200);
        await expect.poll(() => sourceReads).toBe(3);
        expect(await iframe.getAttribute('src')).toBe(fallback.href);
        confirmSource.resolve();
        // The fallback's picker is already shown, so wait for the frame itself to move back.
        await expect
          .poll(async () => (await iframe.getAttribute('src')) !== fallback.href, {
            timeout: 15_000,
          })
          .toBe(true);
        await readyPicker(page).first().waitFor();
        const restored = new URL((await iframe.getAttribute('src')) ?? '');
        expect(restored.origin).toBe(previous.origin);
        expect(restored.searchParams.get('journey')).toBe('first-note');
        expect(restored.searchParams.get('step')).toBe('1');
        expect(restored.searchParams.get('apeNav')).not.toBe(previous.searchParams.get('apeNav'));
        await caption.waitFor();
      } finally {
        release.resolve();
        confirmSource.resolve();
        await f.close();
      }
    },
    120_000,
  );
  it.each([false, true])(
    'F116 round: localhost launch origin plays on the numeric studio (occluded=%s)',
    async (occluded) => {
      const f = await fixture('ready', true, '../../apps/playground/app/metro.config.js', true);
      try {
        f.spelledLocalhost();
        await hiddenPane(f.page, occluded);
        await f.open();
        expect(new URL(f.page.url()).hostname).toBe('127.0.0.1');
        await readyPicker(f.page).first().waitFor();
        expect(await f.probeFrame()).toBe(true);
      } finally {
        await f.close();
      }
    },
    120_000,
  );
  it.each(['show', 'no event'] as const)(
    'F116 round: a never-loaded document gets one fresh frame (%s)',
    async (mode) => {
      const f = await fixture();
      try {
        f.failFirstDocument();
        await f.page.clock.install();
        await hiddenPane(f.page, true);
        await f.open();
        await f.page.locator('[data-prototype-home]').waitFor({ state: 'attached' });
        await f.page.clock.runFor(12_000);
        await f.page.locator('[data-app-status="failed"]').waitFor();
        expect(f.documentLoads()).toBe(1);
        if (mode === 'show') {
          await f.page.evaluate(() => {
            const pane = (window as unknown as { f116Pane: { hidden: boolean } }).f116Pane;
            pane.hidden = true;
            document.dispatchEvent(new Event('visibilitychange'));
          });
          await showPane(f.page);
        }
        await f.page.clock.runFor(mode === 'show' ? 3_000 : 30_000);
        await readyPicker(f.page).first().waitFor();
        expect(f.documentLoads()).toBe(2);
      } finally {
        await f.close();
      }
    },
    120_000,
  );

  it.each(['127.0.0.1', 'localhost'])(
    'F116: %s opens and reloads while occluded, with no animation frames',
    async (host) => {
      const f = await fixture();
      try {
        if (host === 'localhost') f.spelledLocalhost();
        await f.page.clock.install();
        await hiddenPane(f.page, true);
        await f.open();
        await paneChallenge(f.page);
        // Timers may run at 1/s while the embedder suppresses every animation frame.
        await f.page.clock.runFor(24_000);
        await readyPicker(f.page).first().waitFor();
        for (let minute = 0; minute < 6; minute++) await f.page.clock.fastForward(60_000);
        await showPane(f.page);
        await f.page.clock.runFor(3_000);
        await readyPicker(f.page).first().waitFor();
        await f.page.reload();
        await paneChallenge(f.page);
        await f.page.clock.runFor(24_000);
        await readyPicker(f.page).first().waitFor();
        await showPane(f.page);
        await f.page.clock.runFor(3_000);
        await readyPicker(f.page).first().waitFor();
        expect(await f.probeFrame()).toBe(true);
      } finally {
        await f.close();
      }
    },
    60_000,
  );
  it.each(['127.0.0.1', 'localhost'])(
    'F116: %s recovers the same live frame after six paused minutes, no visibility event, and a late hello',
    async (host) => {
      const f = await fixture();
      try {
        if (host === 'localhost') f.spelledLocalhost();
        await f.page.clock.install();
        await hiddenPane(f.page, true);
        await f.open();
        await paneChallenge(f.page);
        await showPane(f.page);
        await readyPicker(f.page).first().waitFor();
        const original = await f.page.locator('[data-prototype-home]').elementHandle();
        await stallPane(f.page);
        // Both clocks pause for two long spells; no app timer or animation frame runs.
        for (let pause = 0; pause < 2; pause++) await f.page.clock.fastForward(180_000);
        await f.page.locator('[data-app-status="failed"]').waitFor();
        await showPane(f.page, true, false);
        await f.page.clock.runFor(3_000);
        await readyPicker(f.page).first().waitFor();
        expect(
          await f.page
            .locator('[data-prototype-home]')
            .evaluate((node, old) => node === old, original),
        ).toBe(true);
        // Full reload with both contexts occluded. Hold the app's module (no hello yet).
        let release = () => {};
        const held = new Promise<void>((done) => {
          release = done;
        });
        await f.page.route('**/app.js', async (route) => {
          await held;
          await route.continue();
        });
        await f.page.reload({ waitUntil: 'domcontentloaded' });
        await f.page.locator('[data-prototype-home]').waitFor({ state: 'attached' });
        await f.page.clock.runFor(24_000);
        await f.page.locator('[data-app-status="failed"]').waitFor();
        expect(await f.page.locator('[data-prototype-home]').count()).toBe(1);
        release();
        await f.page.clock.runFor(3_000);
        await readyPicker(f.page).first().waitFor();
        await f.page.unroute('**/app.js');
        await showPane(f.page);
        await f.page.clock.runFor(3_000);
        await readyPicker(f.page).first().waitFor();
        expect(await f.probeFrame()).toBe(true);
      } finally {
        await f.close();
      }
    },
    60_000,
  );
  it.each(['127.0.0.1', 'localhost'])(
    'F116: %s opens and reloads with visibility hidden, then recovers when shown',
    async (host) => {
      const f = await fixture();
      try {
        if (host === 'localhost') f.spelledLocalhost();
        await f.page.clock.install();
        await hiddenPane(f.page, true, true);
        await f.open();
        for (let opening = 0; opening < 2; opening++) {
          await paneChallenge(f.page);
          for (let minute = 0; minute < 6; minute++) await f.page.clock.fastForward(60_000);
          expect(
            await f.page.locator('[data-app-status="failed"], [data-app-status="silent"]').count(),
          ).toBe(0);
          // Visibility and timers resume before the embedder supplies its first paint.
          await showPane(f.page, false);
          await f.page.clock.runFor(3_000);
          await readyPicker(f.page).first().waitFor();
          if (opening === 0) await f.page.reload();
        }
      } finally {
        await f.close();
      }
    },
    60_000,
  );
  it.each(['127.0.0.1', 'localhost'])(
    'F116: %s still reports a stopped app at the hello deadline',
    async (host) => {
      const f = await fixture();
      try {
        if (host === 'localhost') f.spelledLocalhost();
        await f.stopApp();
        expect(await f.probeFrame()).toBe(false);
        await f.page.clock.install();
        await f.open();
        await f.page.locator('[data-prototype-home]').waitFor({ state: 'attached' });
        await f.page.clock.runFor(24_000);
        await f.page.locator('[data-app-status="failed"]').waitFor();
        expect(await readyPicker(f.page).count()).toBe(0);
      } finally {
        await f.close();
      }
    },
    60_000,
  );
  it.each(['reload', 'replacement'])(
    'liveness table: a ready frame replaced by a forever-interactive %s loses Play (Snapshot stays on) without load',
    async (kind) => {
      const f = await fixture();
      try {
        await f.page.clock.install();
        await f.open();
        await readyPicker(f.page).first().waitFor();
        const snapshot = f.page.getByRole('button', { name: 'Take snapshot', exact: true });
        expect(await snapshot.isEnabled()).toBe(true);
        const frame = await (
          await f.page.locator('[data-prototype-home]').elementHandle()
        )?.contentFrame();
        if (!frame) throw new Error('No app frame');
        const old = await challenge(frame);
        await frame.evaluate((old) => {
          window.name = JSON.stringify(old);
          sessionStorage.setItem('pr1-copied', JSON.stringify(old));
        }, old);
        f.hangNextDocument();
        if (kind === 'reload') {
          await frame.evaluate(() => location.reload()).catch(() => {});
        } else {
          const url = new URL(frame.url());
          url.searchParams.set('replacement', '1');
          await frame.goto(url.href, { waitUntil: 'domcontentloaded' });
        }
        await frame.waitForFunction(() => document.readyState === 'interactive');
        expect(new URL(frame.url()).searchParams.get('apeNav')).toBe(old.navigation);
        await f.page.clock.runFor(9_000);
        expect(
          await frame.evaluate(
            () => (window as unknown as { replayed: unknown[] }).replayed.length,
          ),
        ).toBe(2);
        expect(
          await frame.evaluate(() => (window as unknown as { replayCount: number }).replayCount),
        ).toBeGreaterThan(0);
        await f.page.clock.runFor(9_000);
        await f.page.getByText('The app did not load here', { exact: true }).waitFor();
        expect(await readyPicker(f.page).count()).toBe(0);
        // Take snapshot does not wait for the preview: the snapshot renders in its own browser.
        expect(await snapshot.isEnabled()).toBe(true);
        expect(await f.page.locator('[data-prototype-home]').count()).toBe(1);
        expect(await f.page.locator('[data-prototype-home]').isVisible()).toBe(false);
        expect(await f.page.getByRole('link', { name: 'Open app in new tab' }).count()).toBe(1);
      } finally {
        await f.close();
      }
    },
    30_000,
  );
  it('liveness table: the real runtime keeps Play and Snapshot enabled through successive heartbeat deadlines', async () => {
    const f = await fixture('alive');
    try {
      await f.page.clock.install();
      await f.open();
      await readyPicker(f.page).first().waitFor();
      const frame = await (
        await f.page.locator('[data-prototype-home]').elementHandle()
      )?.contentFrame();
      if (!frame) throw new Error('No app frame');
      expect(await frame.evaluate(() => document.readyState)).toBe('interactive');
      for (let counter = 1; counter <= 6; counter++) {
        await f.page.clock.runFor(3_000);
        await frame.waitForFunction(
          (counter) =>
            (window as unknown as { pr1HeartbeatCounter: number }).pr1HeartbeatCounter >= counter,
          counter,
        );
        expect(await readyPicker(f.page).count()).toBe(1);
        expect(
          await f.page.getByRole('button', { name: 'Take snapshot', exact: true }).isEnabled(),
        ).toBe(true);
      }
      expect(await f.page.getByText('The app did not load here', { exact: true }).count()).toBe(0);
    } finally {
      await f.close();
    }
  }, 30_000);
  it.each(['reload', 'replacement'])(
    'document table: %s with the same apeNav drops readiness, rejects the old nonce and renews its watchdog',
    async (kind) => {
      const f = await fixture('preload');
      try {
        await f.open();
        const frame = await (
          await f.page.locator('[data-prototype-home]').elementHandle()
        )?.contentFrame();
        if (!frame) throw new Error('No app frame');
        await frame.waitForFunction(() => document.readyState === 'interactive');
        await f.releaseLoad();
        const first = await challenge(frame);
        const reply = async (data: string) => channelReply(frame, data);
        const old = await frame.evaluate(
          () => (window as unknown as { readyData: string }).readyData,
        );
        await reply(old);
        await readyPicker(f.page).waitFor();
        await f.page.clock.install();
        if (kind === 'reload') {
          const request = f.page.waitForRequest(
            (r) => r.isNavigationRequest() && r.frame() === frame,
          );
          await frame.evaluate(() => location.reload()).catch(() => {});
          await request;
          await frame.waitForFunction(() => document.readyState === 'interactive');
        } else {
          const url = new URL(frame.url());
          url.searchParams.set('replacement', '1');
          await frame.goto(url.href, { waitUntil: 'domcontentloaded' });
        }
        await f.releaseLoad();
        const second = await challenge(frame);
        expect(second.navigation).toBe(first.navigation);
        await expect.poll(() => readyPicker(f.page).count()).toBe(0);
        expect(
          await f.page.getByRole('button', { name: 'Take snapshot', exact: true }).isEnabled(),
        ).toBe(true);
        await reply(old);
        expect(await readyPicker(f.page).count()).toBe(0);
        expect(second.document).not.toBe(first.document);
        await f.page.clock.fastForward(9_000);
        const ready = JSON.stringify({
          type: 'ape:prototype:ready',
          version: 2,
          navigation: second.navigation,
        });
        await reply(ready);
        await reply(ready);
        expect((await challenge(frame)).document).toBe(second.document);
        expect(
          await frame.evaluate(
            () => (window as unknown as { pr1ChallengeCount: number }).pr1ChallengeCount,
          ),
        ).toBe(1);
        if (kind === 'replacement') {
          await f.page.clock.fastForward(1001);
          await f.page.getByText('The app did not answer', { exact: true }).waitFor();
        } else {
          const fresh = await frame.evaluate(
            () => (window as unknown as { readyData: string }).readyData,
          );
          await reply(fresh);
          await readyPicker(f.page).waitFor();
          await reply(JSON.stringify({ ...JSON.parse(fresh), journeys: [] }));
          for (let counter = 1; counter <= 4; counter++) {
            await f.page.clock.runFor(3_000);
            await reply(
              JSON.stringify({
                ...JSON.parse(fresh),
                type: 'ape:prototype:heartbeat',
                journeys: undefined,
                counter,
              }),
            );
          }
          expect(await readyPicker(f.page).count()).toBe(1);
        }
      } finally {
        await f.close();
      }
    },
    30_000,
  );
  it.each([
    ['../../apps/playground/app/metro.config.js', '/prototype/'],
    ['../../apps/playground/app/metro.config.js', '//prototype///'],
    ['./templates/product/apps/app/metro.config.cjs', '/prototype/'],
    ['./templates/product/apps/app/metro.config.cjs', '//prototype///'],
  ])(
    'route table admits studio and legacy console, refuses outsider: %s %s',
    async (config, path) => {
      const f = await fixture('ready', true, config);
      try {
        await f.open();
        await readyPicker(f.page).waitFor();
        const src = new URL(
          (await f.page.locator('[data-prototype-home]').getAttribute('src')) ?? '',
        );
        await f.page.evaluate((src) => {
          const frame = document.createElement('iframe');
          frame.dataset.routeProbe = 'yes';
          frame.src = src;
          frame.style.cssText = 'width:390px;height:300px';
          document.body.append(frame);
        }, `${f.appOrigin}${path}${src.search}`);
        await f.page
          .frameLocator('[data-route-probe]')
          .locator('[data-testid="prototype-app"]')
          .waitFor();
        const blocked: string[] = [];
        f.page.on('console', (message) => {
          if (message.text().includes('frame-ancestors')) blocked.push(message.text());
        });
        await f.page.goto(`${f.otherOrigin}/?route=${encodeURIComponent(path)}`);
        await expect.poll(() => blocked.length).toBeGreaterThan(0);
        expect(
          await f.page.frameLocator('iframe').locator('[data-testid="prototype-app"]').count(),
        ).toBe(0);
        await f.page.goto(`${f.consoleOrigin}/console?app=${encodeURIComponent(f.appOrigin)}`);
        await f.page.frameLocator('iframe').locator('[data-testid="prototype-app"]').waitFor();
      } finally {
        await f.close();
      }
    },
  );
  it('accepts an interactive document only on its current hello port; Play is told on that port, with no reload', async () => {
    const f = await fixture('preload');
    try {
      await f.page.clock.install();
      await f.open();
      const current = async () => {
        const frame = await (
          await f.page.locator('[data-prototype-home]').elementHandle()
        )?.contentFrame();
        if (!frame) throw new Error('No frame');
        await challenge(frame);
        return frame;
      };
      const frame = await current();
      expect(await frame.evaluate(() => document.readyState)).toBe('interactive');
      const old = await frame.evaluate(
        () => (window as unknown as { readyData: string }).readyData,
      );
      await frame.evaluate(({ data, origin }) => parent.postMessage(data, origin), {
        data: old,
        origin: f.studioOrigin,
      });
      expect(await readyPicker(f.page).count()).toBe(0);
      // This document plays the studio's show messages, as a current prototype home says.
      const { navigation, document } = JSON.parse(old);
      await channelReply(
        frame,
        JSON.stringify({ type: 'ape:prototype:player', version: 2, navigation, document }),
      );
      await channelReply(frame, old);
      await showJourneys(f.page);
      await f.page.getByRole('button', { name: 'Only executable journey' }).waitFor();
      for (let counter = 2; counter <= 5; counter++) {
        await f.page.clock.runFor(3_000);
        await channelReply(
          frame,
          JSON.stringify({
            ...JSON.parse(old),
            type: 'ape:prototype:heartbeat',
            journeys: undefined,
            counter,
          }),
        );
      }
      expect(await frame.evaluate(() => document.readyState)).toBe('interactive');
      expect(
        await f.page.getByRole('button', { name: 'Take snapshot', exact: true }).isEnabled(),
      ).toBe(true);
      const address = await f.page.locator('[data-prototype-home]').getAttribute('src');
      await f.page.getByRole('button', { name: 'Only executable journey' }).click();
      // The same document is told the journey on its private port: no reload, hello or nonce.
      await frame.waitForFunction(
        () => (window as unknown as { pr1Shown: string[] }).pr1Shown.length > 0,
      );
      const shown = await frame.evaluate(
        () => (window as unknown as { pr1Shown: string[] }).pr1Shown,
      );
      expect(shown.map((data) => JSON.parse(data))).toEqual([
        {
          type: 'ape:prototype:show',
          version: 2,
          navigation: JSON.parse(old).navigation,
          document: JSON.parse(old).document,
          journey: 'only',
          step: 0,
        },
      ]);
      expect(await f.page.locator('[data-prototype-home]').getAttribute('src')).toBe(address);
      expect(frame.isDetached()).toBe(false);
      await showJourneys(f.page);
      await f.page.locator('[data-journey-choice="only"]').waitFor();
    } finally {
      await f.close();
    }
  });
  it.each([
    '../../apps/playground/app/metro.config.js',
    './templates/product/apps/app/metro.config.cjs',
  ])(
    '%s: legacy console App frame and real studio both paint the home across origins',
    async (metroFile) => {
      const f = await fixture('ready', true, metroFile);
      try {
        await f.open();
        await readyPicker(f.page).first().waitFor();
        await f.page.goto(`${f.consoleOrigin}/console?app=${encodeURIComponent(f.appOrigin)}`);
        const iframe = f.page.locator('iframe');
        await iframe.waitFor();
        expect(new URL((await iframe.getAttribute('src')) ?? '').origin).toBe(f.appOrigin);
        expect(new URL((await iframe.getAttribute('src')) ?? '').searchParams.has('apeNav')).toBe(
          false,
        );
        await f.page.frameLocator('iframe').locator('[data-testid="prototype-app"]').waitFor();
      } finally {
        await f.close();
      }
    },
  );
  it.each([
    '../../apps/playground/app/metro.config.js',
    './templates/product/apps/app/metro.config.cjs',
  ])(
    'the real ape ui listener alone is admitted by %s; the hostname alias opens that listener',
    async (metroFile) => {
      const f = await fixture('ready', true, metroFile);
      try {
        expect(f.studioOrigin).not.toBe(f.consoleOrigin);
        await f.open();
        await readyPicker(f.page).first().waitFor();
        const response = await fetch(`${f.appOrigin}/prototype?apeNav=fixture`);
        expect(response.headers.get('content-security-policy')).toBe(
          `frame-ancestors ${f.studioOrigin}`,
        );
        expect((await fetch(`${f.appOrigin}/`)).headers.get('content-security-policy')).toBeNull();
        const alias = f.studioOrigin.replace('127.0.0.1', 'localhost');
        await f.page.goto(alias);
        await readyPicker(f.page).first().waitFor();
        expect(new URL(f.page.url()).origin).toBe(f.studioOrigin);
        const violations: string[] = [];
        f.page.on('console', (message) => {
          if (message.text().includes('frame-ancestors')) violations.push(message.text());
        });
        for (const refused of [f.consoleOrigin, f.otherOrigin]) {
          const before = violations.length;
          await f.page.goto(refused);
          await expect.poll(() => violations.length).toBeGreaterThan(before);
          const frame = await (
            await f.page.locator('iframe').first().elementHandle()
          )?.contentFrame();
          expect(frame).toBeTruthy();
          expect(await frame?.locator('[data-testid="prototype-app"]').count()).toBe(0);
        }
      } finally {
        await f.close();
      }
    },
  );
  it.each([
    ['en', 'native'],
    ['es', 'native'],
    ['en', 'wide'],
    ['es', 'wide'],
  ])(
    '%s (%s font): one picker, with bounded Back and Next under the live app, never reloading it',
    async (locale, font) => {
      const f = await fixture();
      try {
        await f.page.setViewportSize({ width: 1440, height: 900 });
        await f.open(locale);
        const picker = readyPicker(f.page);
        await picker.waitFor();
        if (font === 'wide')
          await f.page.addStyleTag({ content: '* { font-family: monospace !important; }' });
        expect(await picker.count()).toBe(1);
        await picker.focus();
        await f.page.keyboard.press('Enter');
        const first = f.page.locator('[data-journey-choice]').first();
        await first.waitFor();
        expect(await first.getAttribute('title')).toBe(await first.textContent());
        await first.click();
        await appFrame(f.page).locator('[data-real-screen="sign-in"]').waitFor();
        const player = f.page.locator('[data-preview-player]');
        const next = player.getByRole('button', { name: locale === 'en' ? 'Next' : 'Siguiente' });
        const back = player.getByRole('button', { name: locale === 'en' ? 'Back' : 'Atrás' });
        await back.waitFor();
        expect(await back.isDisabled()).toBe(true);
        const frame = f.page.locator('[data-prototype-home]');
        const address = await frame.getAttribute('src');
        const device = await f.page.locator('[data-preview-device]').boundingBox();
        const bar = await player.boundingBox();
        if (!device || !bar) throw new Error('No device or step bar');
        // The step bar sits under the device frame, never over the app.
        expect(bar.y).toBeGreaterThanOrEqual(device.y + device.height);
        await next.click();
        await appFrame(f.page).locator('[data-error]').waitFor();
        await back.click();
        // Back is a message to the same document: wait for it to replay the first step.
        await expect.poll(() => appFrame(f.page).locator('[data-error]').count()).toBe(0);
        await appFrame(f.page).locator('[data-real-screen="sign-in"]').waitFor();
        await next.click();
        await appFrame(f.page).locator('[data-error]').waitFor();
        await next.click();
        await appFrame(f.page).locator('[data-real-screen="home"]').waitFor();
        expect(await next.isDisabled()).toBe(true);
        expect(await frame.getAttribute('src')).toBe(address);
        expect(await f.page.getByText(/Loading your app|Cargando tu app/).count()).toBe(0);
        expect(await appFrame(f.page).locator('[data-testid="prototype-player"]').count()).toBe(0);
        expect(await f.page.evaluate(() => window.pr1Writes)).toEqual([]);
      } finally {
        await f.close();
      }
    },
    30_000,
  );

  it('ignores hostile data, wrong/null origins, another same-origin frame, stale IDs and later replies; messages cannot write or read studio state', async () => {
    const f = await fixture('silent');
    try {
      await f.open();
      const iframe = f.page.locator('[data-prototype-home]');
      await iframe.waitFor({ state: 'attached' });
      const navigation = new URL((await iframe.getAttribute('src')) ?? '').searchParams.get(
        'apeNav',
      );
      let valid = JSON.stringify({
        type: 'ape:prototype:reply',
        version: 2,
        navigation,
        document: crypto.randomUUID(),
        journeys: [{ key: 'only', title: 'Only executable journey', steps: 1 }],
      });
      const frame = await (await iframe.elementHandle())?.contentFrame();
      if (!frame) throw new Error('No child frame');
      await frame.waitForLoadState('load');
      valid = JSON.stringify({ ...JSON.parse(valid), document: (await challenge(frame)).document });
      for (const data of [
        '{',
        'x'.repeat(16385),
        JSON.stringify({ type: 'approve', navigation }),
        valid.replace(String(navigation), crypto.randomUUID()),
      ])
        await channelReply(frame, data);
      await f.page.evaluate(
        ({ src }) => {
          const other = document.createElement('iframe');
          other.src = src;
          other.hidden = true;
          other.dataset.attacker = 'yes';
          other.onload = () => {
            other.dataset.loaded = 'yes';
          };
          document.body.append(other);
        },
        { src: `${f.appOrigin}/prototype?attackerMessage=${encodeURIComponent(valid)}` },
      );
      await f.page.waitForFunction(
        () => document.querySelector<HTMLElement>('[data-attacker]')?.dataset.loaded === 'yes',
      );
      // Synthetic null/wrong-origin events also meet the real receiver; neither settles the attempt.
      await f.page.evaluate((data) => {
        for (const origin of ['null', 'https://foreign.example.test'])
          window.dispatchEvent(new MessageEvent('message', { data, origin, source: window }));
      }, valid);
      expect(await readyPicker(f.page).count()).toBe(0);
      expect(
        await f.page.getByRole('button', { name: 'Take snapshot', exact: true }).isEnabled(),
      ).toBe(true);
      expect(
        await f.page.getByRole('button', { name: 'Record version', exact: true }).isDisabled(),
      ).toBe(true);
      expect(
        await frame.evaluate(() => {
          try {
            return typeof (parent as unknown as { pr1Writes: unknown }).pr1Writes;
          } catch {
            return 'refused';
          }
        }),
      ).toBe('refused');
      await channelReply(frame, valid);
      await showJourneys(f.page);
      await f.page.getByRole('button', { name: 'Only executable journey' }).waitFor();
      expect(
        await f.page.getByRole('button', { name: 'Record version', exact: true }).isDisabled(),
      ).toBe(true);
      await frame.evaluate(({ data, origin }) => parent.postMessage(data, origin), {
        data: JSON.stringify({
          type: 'ape:prototype:reply',
          version: 2,
          navigation,
          document: JSON.parse(valid).document,
          journeys: [],
        }),
        origin: f.studioOrigin,
      });
      expect(await f.page.getByRole('button', { name: 'Only executable journey' }).count()).toBe(1);
      expect(await f.page.evaluate(() => window.pr1Writes)).toEqual([]);
    } finally {
      await f.close();
    }
  });

  it.each(['silent', 'denied', 'slow'] as const)(
    '%s: an answering app offers its own tab when the preview cannot open',
    async (behavior) => {
      const f = await fixture(behavior);
      try {
        await f.page.clock.install();
        if (behavior === 'denied') {
          await f.page.addInitScript(() => {
            document.addEventListener(
              'load',
              ({ target }) => {
                if (target instanceof HTMLIFrameElement && target.matches('[data-prototype-home]'))
                  target.setAttribute('data-f66-loaded', '');
              },
              true,
            );
          });
        }
        if (behavior === 'slow') {
          const bundle = f.page.waitForRequest(`${f.appOrigin}/hold.js`);
          await f.page.goto(f.studioOrigin, { waitUntil: 'domcontentloaded' });
          await bundle;
        } else {
          await f.open();
        }
        const refusal = f.page.getByText(
          'The app is running but blocks this page from showing it. Restart the app from the studio.',
        );
        if (behavior === 'denied') {
          await f.page
            .locator('[data-prototype-home][data-f66-loaded]')
            .waitFor({ state: 'attached' });
          expect(await refusal.count()).toBe(0);
          expect(await f.probeFrame()).toBe('blocked');
          await f.page.evaluate(
            (stack) => window.pr1Update({ stack: { ...stack, appFrame: 'blocked' } }),
            f.state.stack,
          );
          await refusal.waitFor();
        } else {
          if (behavior === 'silent') {
            const frame = await f.page.locator('[data-prototype-home]').elementHandle();
            const app = await frame?.contentFrame();
            if (!app) throw new Error('No app frame');
            await app.waitForFunction(() => 'readyData' in window);
          }
          expect(await f.page.getByRole('link', { name: 'Open app in new tab' }).count()).toBe(0);
          await f.page.clock.runFor(12_000);
          await f.page
            .getByText(
              behavior === 'silent' ? 'The app did not answer' : 'The app did not load here',
              { exact: true },
            )
            .waitFor();
          expect(await refusal.count()).toBe(0);
        }
        expect(await f.page.locator('[data-prototype-home]').count()).toBe(
          behavior === 'denied' ? 0 : 1,
        );
        const tab = f.page.getByRole('link', { name: 'Open app in new tab' });
        expect(await tab.getAttribute('href')).toBe(
          `${f.appOrigin}/prototype?locale=en&mode=light`,
        );
        expect(await tab.getAttribute('target')).toBe('_blank');
        expect(await tab.getAttribute('rel')).toBe('noopener noreferrer');
      } finally {
        await f.close();
      }
    },
  );

  it('sandbox refuses top links, popups and top redirects; an in-frame redirect to studio fails closed', async () => {
    const f = await fixture();
    try {
      await f.page.clock.install();
      await f.open();
      await readyPicker(f.page).first().waitFor();
      const frame = await (
        await f.page.locator('[data-prototype-home]').elementHandle()
      )?.contentFrame();
      if (!frame) throw new Error('No frame');
      await frame.evaluate((origin) => {
        const a = document.createElement('a');
        a.target = '_top';
        a.href = `${origin}/escape`;
        a.textContent = 'Escape';
        a.style.position = 'fixed';
        a.style.insetBlockStart = '0';
        a.style.insetInlineStart = '0';
        document.body.append(a);
      }, f.appOrigin);
      await frame.getByText('Escape', { exact: true }).click();
      expect(new URL(f.page.url()).origin).toBe(f.studioOrigin);
      expect(await frame.evaluate(() => window.open('/popup') === null)).toBe(true);
      await frame.evaluate((origin) => {
        try {
          if (top) top.location.href = `${origin}/escape`;
        } catch {}
      }, f.appOrigin);
      expect(new URL(f.page.url()).origin).toBe(f.studioOrigin);
      expect(f.page.context().pages()).toHaveLength(1);
      expect(await f.page.locator('[data-prototype-home]').getAttribute('sandbox')).toBe(
        'allow-scripts allow-same-origin',
      );
      await f.page.locator('[data-prototype-home]').evaluate((node) => {
        node.addEventListener('load', () => node.setAttribute('data-redirect-loaded', 'yes'), {
          once: true,
        });
      });
      await frame.goto(`${f.appOrigin}/redirect`).catch(() => {});
      await f.page.waitForFunction(
        () =>
          document.querySelector('[data-prototype-home]')?.getAttribute('data-redirect-loaded') ===
          'yes',
      );
      await f.page.clock.runFor(12_000);
      await f.page.getByText('The app did not load here', { exact: true }).waitFor();
      expect(new URL(f.page.url()).origin).toBe(f.studioOrigin);
      expect(await f.page.evaluate(() => window.pr1Writes)).toEqual([]);
    } finally {
      await f.close();
    }
  });

  it('keeps the full-height preview in the first screen across locales and text sizes', async () => {
    const f = await fixture('notes');
    try {
      await f.page.setViewportSize({ width: 1440, height: 900 });
      for (const locale of ['en', 'es', 'en-XA']) {
        for (const scale of [100, 125]) {
          await f.open(locale);
          await readyPicker(f.page).waitFor();
          await f.page.addStyleTag({
            content: `html { font-size: ${scale}% !important; } * { font-family: monospace !important; }`,
          });
          const box = await f.page.locator('[data-preview-device]').boundingBox();
          const bar = await f.page.locator('[data-prototype-header]').boundingBox();
          expect(box?.height).toBeGreaterThan(500);
          expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(900);
          expect(box?.y).toBeGreaterThan((bar?.y ?? 0) + (bar?.height ?? 0));
          expect(await f.page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);
        }
      }
    } finally {
      await f.close();
    }
  }, 60_000);

  it.each(['en', 'es', 'en-XA', 'ar-XB'])(
    '%s: light/dark, laptop/phone, readable text and no horizontal scroll',
    async (locale) => {
      const f = await fixture('notes');
      try {
        for (const width of [1280, 390])
          for (const mode of ['light', 'dark']) {
            await f.page.setViewportSize({ width, height: width === 1280 ? 800 : 844 });
            await f.open(locale, mode);
            await readyPicker(f.page).waitFor();
            expect(await f.page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
            expect(await f.page.locator('html').getAttribute('dir')).toBe(
              locale === 'ar-XB' ? 'rtl' : 'ltr',
            );
            expect(await unreadableText(f.page)).toEqual([]);
            if (process.env.PR1_REVIEW_IMAGES === '1' && ['en', 'es'].includes(locale)) {
              const handle = await f.page.locator('[data-prototype-home]').elementHandle();
              const frame = await handle?.contentFrame();
              if (!frame) throw new Error('No Notes home');
              await frame.locator('[data-testid="prototype-app"]').waitFor();
              const row = await f.page.locator('[data-prototype-header]').boundingBox();
              const parentContrast = await unreadableText(f.page);
              const appContrast = await unreadableText(frame);
              expect(appContrast).toEqual([]);
              reviewReadings.push({
                width,
                mode,
                locale,
                studioOrigin: f.studioOrigin,
                bottom: (row?.y ?? 0) + (row?.height ?? 0),
                overflow: false,
                parentContrast,
                appContrast,
              });
              mkdirSync(reviewFolder, { recursive: true });
              await f.page.screenshot({
                path: join(reviewFolder, `ready-${locale}-${mode}-${width}.png`),
                fullPage: true,
              });
            }
            if (width === 1280) {
              const row = await f.page.locator('[data-prototype-header]').boundingBox();
              expect((row?.y ?? 0) + (row?.height ?? 0)).toBeLessThanOrEqual(800);
            }
          }
      } finally {
        await f.close();
      }
    },
    60_000,
  );

  it('a missing home has no frame or Play and explains its next step', async () => {
    const f = await fixture('ready', false);
    try {
      await f.open();
      await f.page
        .getByText('No prototype app yet', {
          exact: true,
        })
        .waitFor();
      expect(await f.page.locator('[data-prototype-home]').count()).toBe(0);
      expect(await readyPicker(f.page).count()).toBe(0);
      expect(
        await f.page
          .getByRole('button', {
            name: 'Ask the design agent',
            exact: true,
          })
          .count(),
      ).toBe(1);
    } finally {
      await f.close();
    }
  });
  it('a failed home read leaves the real preview playable', async () => {
    const f = await fixture('ready', 'failed');
    try {
      await f.open();
      await showJourneys(f.page);
      expect(await f.page.locator('[data-journey-choice]').count()).toBeGreaterThan(0);
    } finally {
      await f.close();
    }
  });

  it.each([
    ['40 journeys', 40, false],
    ['8 journeys of 1000 steps with 220-character titles', 8, true],
  ] as const)(
    'F99: an app with %s answers, beats and lists every journey in the studio frame',
    async (_name, count, heavy) => {
      const f = await fixture();
      try {
        f.many(count, heavy);
        await f.open();
        await readyPicker(f.page).first().waitFor();
        const frame = await (
          await f.page.locator('[data-prototype-home]').elementHandle()
        )?.contentFrame();
        if (!frame) throw new Error('No app frame');
        await frame.waitForFunction(
          () =>
            ((window as unknown as { pr1HeartbeatCounter?: number }).pr1HeartbeatCounter ?? 0) >= 1,
        );
        await showJourneys(f.page);
        expect(await f.page.locator('[data-journey-choice]').count()).toBe(count);
        expect(await f.page.getByText('The app did not load here', { exact: true }).count()).toBe(
          0,
        );
        expect(await f.page.locator('[data-prototype-left-out]').count()).toBe(0);
      } finally {
        await f.close();
      }
    },
    60_000,
  );
  it('F99: an app that answers from localhost for a 127.0.0.1 address still plays', async () => {
    const f = await fixture();
    try {
      f.toLocalhost();
      await f.open();
      await readyPicker(f.page).first().waitFor();
      const frame = await (
        await f.page.locator('[data-prototype-home]').elementHandle()
      )?.contentFrame();
      expect(frame?.url().startsWith('http://localhost:')).toBe(true);
      await showJourneys(f.page);
      expect(await f.page.locator('[data-journey-choice]').count()).toBeGreaterThan(0);
    } finally {
      await f.close();
    }
  }, 60_000);
  it('F99: an app addressed as localhost, framed by a studio page on 127.0.0.1, answers and plays', async () => {
    const f = await fixture();
    try {
      f.spelledLocalhost();
      await f.open();
      expect(new URL(f.page.url()).hostname).toBe('127.0.0.1');
      await readyPicker(f.page).first().waitFor();
      const frame = await (
        await f.page.locator('[data-prototype-home]').elementHandle()
      )?.contentFrame();
      expect(frame?.url().startsWith(`http://${new URL(f.studioOrigin).hostname}:`)).toBe(true);
      await showJourneys(f.page);
      expect(await f.page.locator('[data-journey-choice]').count()).toBeGreaterThan(0);
    } finally {
      await f.close();
    }
  }, 60_000);
  it('F105: a framed app that moves itself to localhost keeps its frame and plays for over a minute', async () => {
    const f = await fixture();
    try {
      f.spelledLocalhost();
      f.moveLater(4_000, '127.0.0.1');
      await f.page.clock.install();
      await f.open();
      expect(new URL(f.page.url()).hostname).toBe('127.0.0.1');
      await readyPicker(f.page).first().waitFor();
      const iframe = f.page.locator('[data-prototype-home]');
      const original = await iframe.elementHandle();
      const frame = await original?.contentFrame();
      if (!frame) throw new Error('No app frame');
      expect(new URL(frame.url()).hostname).toBe('127.0.0.1');
      const navigation = new URL(frame.url()).searchParams.get('apeNav');
      await f.page.clock.runFor(4_000);
      await expect.poll(() => new URL(frame.url()).hostname).toBe('localhost');
      expect(new URL(frame.url()).searchParams.get('apeNav')).toBe(navigation);
      for (let second = 0; second < 66; second += 3) {
        await f.page.clock.runFor(3_000);
        await beatsArrive();
        expect(await f.page.locator('[data-prototype-home]').count()).toBe(1);
        for (const text of ['The app did not answer', 'The app did not load here'])
          expect(await f.page.getByText(text, { exact: true }).count()).toBe(0);
      }
      await readyPicker(f.page).first().waitFor();
      expect(await iframe.evaluate((node, start) => node === start, original)).toBe(true);
      await showJourneys(f.page);
      expect(await f.page.locator('[data-journey-choice]').count()).toBeGreaterThan(0);
    } finally {
      await f.close();
    }
  }, 120_000);
  it.each([
    ['hidden', 60_000],
    ['visible', 60_000],
    ['visible', 15_000],
    ['dead', 60_000],
    ['dead', 15_000],
  ] as const)(
    'F105: a playing frame whose beats stall for a throttled spell (%s, %i ms) stays, and wakes',
    async (mode, stall) => {
      const f = await fixture();
      try {
        await f.page.addInitScript(() => {
          const w = window as unknown as { pr1Hidden?: boolean };
          Object.defineProperty(document, 'hidden', { get: () => !!w.pr1Hidden });
          Object.defineProperty(document, 'visibilityState', {
            get: () => (w.pr1Hidden ? 'hidden' : 'visible'),
          });
        });
        const setHidden = async (hidden: boolean) => {
          for (const frame of f.page.frames())
            await frame.evaluate((hidden) => {
              (window as unknown as { pr1Hidden?: boolean }).pr1Hidden = hidden;
              document.dispatchEvent(new Event('visibilitychange'));
            }, hidden);
        };
        await f.page.clock.install();
        await f.open();
        await readyPicker(f.page).first().waitFor();
        const iframe = f.page.locator('[data-prototype-home]');
        const original = await iframe.elementHandle();
        const frame = await original?.contentFrame();
        if (!frame) throw new Error('No app frame');
        // The app's timers stop (a throttled or frozen frame): no beat reaches the studio.
        await frame.evaluate(() => {
          const stop = (window as unknown as { pr1Stall?: boolean }).pr1Stall;
          if (stop) return;
          (window as unknown as { pr1Stall?: boolean }).pr1Stall = true;
          const post = MessagePort.prototype.postMessage;
          MessagePort.prototype.postMessage = function (this: MessagePort, ...args) {
            if ((window as unknown as { pr1Stalled?: boolean }).pr1Stalled) return;
            return post.apply(this, args as Parameters<typeof post>);
          };
          (window as unknown as { pr1Stalled?: boolean }).pr1Stalled = true;
        });
        if (mode === 'hidden') await setHidden(true);
        // A throttled or sleeping tab: its timers fire once, `stall` late, as fastForward does.
        await f.page.clock.fastForward(stall);
        if (mode === 'hidden') {
          expect(await f.page.locator('[data-prototype-home]').count()).toBe(1);
          await setHidden(false);
        }
        if (mode === 'dead') {
          // Honest status: one more window with no beat disables controls and hides the frame.
          await f.page.clock.runFor(11_000);
          await f.page.getByText('The app did not load here', { exact: true }).waitFor();
          expect(await f.page.locator('[data-prototype-home]').count()).toBe(1);
          expect(await f.page.locator('[data-prototype-home]').isVisible()).toBe(false);
          return;
        }
        await frame.evaluate(() => {
          (window as unknown as { pr1Stalled?: boolean }).pr1Stalled = false;
        });
        for (let second = 0; second < 30; second += 3) {
          await f.page.clock.runFor(3_000);
          await beatsArrive();
          expect(await f.page.locator('[data-prototype-home]').count()).toBe(1);
          expect(await f.page.getByText('Your app is not running', { exact: true }).count()).toBe(
            0,
          );
        }
        await readyPicker(f.page).first().waitFor();
        expect(await iframe.evaluate((node, start) => node === start, original)).toBe(true);
      } finally {
        await f.close();
      }
    },
    120_000,
  );
  it('F99: a reply of 65,537 characters is refused and the studio says its length', async () => {
    const f = await fixture('silent');
    try {
      await f.open();
      const iframe = f.page.locator('[data-prototype-home]');
      const frame = await (await iframe.elementHandle())?.contentFrame();
      if (!frame) throw new Error('No child frame');
      await frame.waitForLoadState('load');
      await challenge(frame);
      await channelReply(frame, 'x'.repeat(65_537));
      await f.page
        .getByText('The app’s reply is 65,537 characters; the studio accepts up to 65,536.')
        .waitFor();
      expect(await f.page.locator('[data-prototype-home]').count()).toBe(0);
    } finally {
      await f.close();
    }
  }, 60_000);
  it('F99: a localhost app framed by a studio on 127.0.0.1 plays when every store in the frame throws', async () => {
    // Chromium's own third-party blocking is a profile setting that headless Chromium ignores, so
    // the frame's stores throw the SecurityError a blocking browser raises on access.
    const f = await fixture();
    try {
      f.spelledLocalhost();
      await f.page.addInitScript(() => {
        if (window === window.top) return;
        const blocked = () => {
          throw new DOMException('Access is denied for this document.', 'SecurityError');
        };
        for (const [owner, name] of [
          [window, 'localStorage'],
          [window, 'sessionStorage'],
          [window, 'indexedDB'],
          [document, 'cookie'],
        ] as const)
          Object.defineProperty(owner, name, { configurable: true, get: blocked, set: blocked });
      });
      await f.open();
      await readyPicker(f.page).first().waitFor();
      const frame = await (
        await f.page.locator('[data-prototype-home]').elementHandle()
      )?.contentFrame();
      if (!frame) throw new Error('No app frame');
      expect(
        await frame.evaluate(() => {
          try {
            return localStorage.length;
          } catch (error) {
            return (error as Error).name;
          }
        }),
      ).toBe('SecurityError');
      await frame.waitForFunction(
        () =>
          ((window as unknown as { pr1HeartbeatCounter?: number }).pr1HeartbeatCounter ?? 0) >= 1,
      );
      await showJourneys(f.page);
      expect(await f.page.locator('[data-journey-choice]').count()).toBeGreaterThan(0);
    } finally {
      await f.close();
    }
  }, 60_000);
  it('an empty journey file stays usable and one missed probe leaves its preview open', async () => {
    const f = await fixture('empty');
    try {
      await f.open();
      await showJourneys(f.page);
      await f.page
        .getByText('No playable journeys yet. You can still try the app yourself.')
        .waitFor();
      expect(await f.page.locator('[data-journey-choice]').count()).toBe(0);
      const iframe = f.page.locator('[data-prototype-home]');
      const original = await iframe.elementHandle();
      await f.page.evaluate(
        (state) =>
          window.pr1Update({
            appUrl: undefined,
            stack: {
              ...state.stack,
              state: 'stopped',
              answers: { app: false, admin: false, api: false },
            },
          }),
        f.state,
      );
      expect(await iframe.evaluate((node, start) => node === start, original)).toBe(true);
      expect(await f.page.getByText('Your app is not running', { exact: true }).count()).toBe(0);
    } finally {
      await f.close();
    }
  });

  it('keeps the same playing frame across polling and hiding the page pane', async () => {
    const f = await fixture('notes');
    try {
      const { page } = f;
      await page.setViewportSize({ width: 390, height: 900 });
      await f.open();
      await showJourneys(page);
      await page.locator('[data-journey-choice]').first().click();
      await readyPicker(page).waitFor();
      const iframe = page.locator('[data-prototype-home]');
      const original = await iframe.elementHandle();
      const src = await iframe.getAttribute('src');
      // The journey plays in the same document: its step bar shows, under the app.
      await page.locator('[data-preview-player]').waitFor();
      await page.evaluate(
        (stack) => window.pr1Update({ stack: { ...stack, output: 'GET /' } }),
        f.state.stack,
      );
      expect(await iframe.evaluate((node, start) => node === start, original)).toBe(true);
      await page.getByRole('tab', { name: 'Agent' }).tap();
      expect(await iframe.isVisible()).toBe(false);
      await page.evaluate(
        (stack) =>
          window.pr1Update({
            appUrl: undefined,
            stack: {
              ...stack,
              output: 'Missed probe',
              answers: { app: false, admin: true, api: true },
              appRecent: true,
            },
          }),
        f.state.stack,
      );
      await page.getByRole('tab', { name: 'Page' }).tap();
      await readyPicker(page).waitFor();
      expect(await iframe.evaluate((node, start) => node === start, original)).toBe(true);
      expect(await iframe.getAttribute('src')).toBe(src);
    } finally {
      await f.close();
    }
  }, 120_000);

  it('storage denial does not send credentials or guess sign-in trouble; help explicitly offers the app tab', async () => {
    const f = await fixture();
    try {
      await f.page.addInitScript(() => {
        Storage.prototype.getItem = () => {
          throw new DOMException('Denied', 'SecurityError');
        };
        Storage.prototype.setItem = () => {
          throw new DOMException('Denied', 'SecurityError');
        };
      });
      await f.open();
      await readyPicker(f.page).waitFor();
      expect(await f.page.getByText('The app needs its own tab', { exact: true }).count()).toBe(0);
      await f.page.getByRole('button', { name: 'Preview options' }).click();
      await f.page.getByRole('button', { name: 'Trouble signing in?', exact: true }).click();
      await f.page.getByText('The app needs its own tab', { exact: true }).waitFor();
      expect(await f.page.locator('[data-prototype-home]').count()).toBe(1);
      expect(await f.page.getByRole('link', { name: 'Open app in new tab' }).count()).toBe(1);
      await f.page
        .getByRole('dialog', { name: 'Trouble signing in?' })
        .getByRole('button', { name: 'Close' })
        .click();
      expect(await readyPicker(f.page).count()).toBe(1);
    } finally {
      await f.close();
    }
  });

  it('SS-A review: the phone journey sheet wraps Tab both ways and Escape restores the picker', async () => {
    const f = await fixture('notes');
    try {
      await f.page.setViewportSize({ width: 390, height: 844 });
      await f.open();
      const picker = readyPicker(f.page);
      await picker.waitFor();
      await picker.press('Enter');
      const sheet = f.page.getByRole('dialog', { name: 'Try a journey' });
      const close = sheet.getByRole('button', { name: 'Close' });
      const last = sheet.locator('[data-journey-choice]').last();
      await sheet.waitFor();
      await f.page.keyboard.press('Shift+Tab');
      expect(await last.evaluate((node) => node === document.activeElement)).toBe(true);
      await f.page.keyboard.press('Tab');
      expect(await close.evaluate((node) => node === document.activeElement)).toBe(true);
      await f.page.keyboard.press('Shift+Tab');
      expect(await last.evaluate((node) => node === document.activeElement)).toBe(true);
      await f.page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'hidden' });
      expect(await picker.evaluate((node) => node === document.activeElement)).toBe(true);
    } finally {
      await f.close();
    }
  });

  it.each(
    [390, 1440].flatMap((width) =>
      (
        [
          'Next',
          'Back',
          'one step',
          'picker',
          'data',
          'help',
          'Compare',
          'heading',
          'ready version',
          'Approve',
          'snapshot',
          'pair',
        ] as const
      ).map((control) => ({ width, control })),
    ),
  )(
    'SS-A focus rule 1: advances focus when $control becomes unavailable at $width px',
    async ({ width, control }) => {
      const f = await fixture(['picker', 'data', 'help'].includes(control) ? 'notes' : 'ready');
      try {
        const { page } = f;
        const record = loopFacts().versions?.[0];
        const latest = record?.versions.at(-1);
        if (!record?.approved || !latest) throw new Error('No version fixture');
        record.approved.version = 1;
        record.versions.push({ ...latest, version: 3 });
        f.state.versions = [record];
        await page.setViewportSize({ width, height: 900 });
        if (['picker', 'data', 'help'].includes(control)) await page.clock.install();
        await f.open();
        await readyPicker(page).waitFor();
        const picker = page.locator('[data-journey-picker]');
        const options = page.getByRole('button', { name: 'Preview options' });
        const compare = page.getByRole('button', { name: 'Compare', exact: true });
        const player = page.getByRole('region', { name: 'The journey playing' });
        let destination = picker;
        if (control === 'Next' || control === 'Back' || control === 'one step') {
          await showJourneys(page);
          await page.locator('[data-journey-choice="j1"]').press('Enter');
          const next = player.getByRole('button', { name: 'Next' });
          const back = player.getByRole('button', { name: 'Back' });
          await readyPicker(page).waitFor();
          await next.press('Enter');
          await readyPicker(page).waitFor();
          if (control === 'one step') {
            await next.focus();
            f.oneStep();
            const frame = await (
              await page.locator('[data-prototype-home]').elementHandle()
            )?.contentFrame();
            if (!frame) throw new Error('No app frame');
            await frame.goto(frame.url(), { waitUntil: 'domcontentloaded' });
            await player.getByText('Step 1 of 1').waitFor();
            expect(await next.isDisabled()).toBe(true);
            expect(await back.isDisabled()).toBe(true);
          } else {
            const activated = control === 'Next' ? next : back;
            destination = control === 'Next' ? back : next;
            await activated.press('Enter');
            await readyPicker(page).waitFor();
            expect(await activated.isDisabled()).toBe(true);
          }
        } else if (control === 'Compare' || control === 'heading') {
          if (control === 'heading') {
            await compare.press('Enter');
            await page.getByRole('region', { name: 'Compare the versions' }).waitFor();
            destination = page.locator('#studio-prototype-heading');
          }
          await compare.focus();
          await page.evaluate(() => window.pr1Update({ versions: [] }));
          await expect.poll(() => compare.isDisabled()).toBe(true);
        } else if (control === 'ready version' || control === 'Approve') {
          const ready = page.getByRole('button', {
            name: control === 'ready version' ? 'Compare v1 with v3' : 'Approve',
            exact: true,
          });
          await ready.focus();
          await page.evaluate(
            (versions) => window.pr1Update({ versions }),
            [{ ...record, approved: { ...record.approved, version: 3 } }],
          );
          await ready.waitFor({ state: 'hidden' });
          destination = compare;
        } else if (control === 'snapshot') {
          const snapshot = page.getByRole('button', { name: 'Take snapshot', exact: true });
          expect(await snapshot.isEnabled()).toBe(true);
          await snapshot.focus();
          await page.evaluate(
            (stack) =>
              window.pr1Update({
                appUrl: undefined,
                stack: {
                  ...stack,
                  state: 'stopped',
                  answers: { app: false, admin: false, api: false },
                },
              }),
            f.state.stack,
          );
          await expect.poll(() => snapshot.isDisabled()).toBe(true);
          destination = readyPicker(page);
        } else if (control === 'pair') {
          await compare.press('Enter');
          const from = page.getByRole('combobox', { name: 'Compare from' });
          await from.focus();
          await page.evaluate(
            (versions) => window.pr1Update({ versions }),
            [{ ...record, versions: record.versions.slice(1) }],
          );
          await expect.poll(() => from.isDisabled()).toBe(true);
          destination = page.getByRole('button', { name: /Close compare/ });
        } else {
          if (control === 'picker') {
            await showJourneys(page);
            const choice = page.locator('[data-journey-choice]').first();
            await choice.focus();
            expect(await hasFocus(choice)).toBe(true);
            destination =
              width === 390
                ? page
                    .getByRole('dialog', { name: 'Try a journey' })
                    .getByRole('button', { name: 'Close' })
                : options;
          } else {
            await options.press('Enter');
            const helpItem = page.getByRole('button', { name: 'Trouble signing in?' });
            if (control === 'data') {
              const full = page.getByRole('button', { name: 'Full', exact: true });
              await full.focus();
              expect(await hasFocus(full)).toBe(true);
              destination = helpItem;
            } else {
              await helpItem.press('Enter');
              const help = page.getByRole('dialog', { name: 'Trouble signing in?' });
              await help.getByRole('link', { name: 'Open app in new tab' }).focus();
              destination = help.getByRole('button', { name: 'Close' });
            }
          }
          f.hangNextDocument();
          const frame = await (
            await page.locator('[data-prototype-home]').elementHandle()
          )?.contentFrame();
          if (!frame) throw new Error('No app frame');
          await frame.goto(frame.url(), { waitUntil: 'domcontentloaded' });
          await page.clock.runFor(12_000);
          await page.getByText('The app did not load here', { exact: true }).waitFor();
        }
        expect
          .soft(
            await hasFocus(destination),
            `${width} px / ${control} / focus on ${await focusedName(page)}`,
          )
          .toBe(true);
      } finally {
        await f.close();
      }
    },
    60_000,
  );

  it.each(
    [390, 1440].flatMap((width) =>
      (
        [
          ['Try a journey', 'Try a journey'],
          ['Preview options', 'Preview options'],
          ['Preview options', 'Trouble signing in?'],
          ['Compare', 'Compare the versions'],
          ['Compare v1 with v3', 'Compare the versions'],
        ] as const
      ).map(([opener, panel]) => ({ width, opener, panel })),
    ),
  )(
    'SS-A pointer focus at $width px: Escape closes $panel and returns to $opener',
    async ({ width, opener, panel }) => {
      const f = await fixture('notes');
      try {
        const { page } = f;
        twoComparableVersions(f.state);
        await page.setViewportSize({ width, height: 900 });
        await f.open();
        await readyPicker(page).waitFor();
        expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
        const trigger = page.getByRole('button', { name: opener, exact: true });
        await clickWithoutFocus(trigger, width === 390);
        if (panel === 'Trouble signing in?') {
          const options = page.getByRole(width === 390 ? 'dialog' : 'region', {
            name: 'Preview options',
          });
          await options.waitFor();
          expect(await hasFocus(options)).toBe(true);
          await clickWithoutFocus(
            page.getByRole('button', { name: panel, exact: true }),
            width === 390,
          );
        }
        const modal =
          panel === 'Trouble signing in?' || (width === 390 && panel !== 'Compare the versions');
        const content = page.getByRole(modal ? 'dialog' : 'region', { name: panel });
        await content.waitFor();
        if (panel === 'Trouble signing in?') expect(await hasFocus(content)).toBe(true);
        await page.keyboard.press('Escape');
        await expect.poll(() => content.count(), { timeout: 900 }).toBe(0);
        expect(await hasFocus(trigger)).toBe(true);
      } finally {
        await f.close();
      }
    },
  );

  it.each([
    ['Try a journey', 'journeys'],
    ['Preview options', 'options'],
    ['Preview options', 'signin'],
    ['Compare', 'compare'],
    ['Compare v1 with v3', 'compare'],
  ])(
    'SSA-2 resize closes %s (%s) and focuses the exact opener in both directions',
    async (name, panelName) => {
      const f = await fixture('notes');
      try {
        const { page } = f;
        twoComparableVersions(f.state);
        for (const [before, after] of [
          [390, 1440],
          [1440, 390],
        ] as const) {
          await page.setViewportSize({ width: before, height: 900 });
          await f.open();
          await readyPicker(page).waitFor();
          const trigger = page.getByRole('button', { name, exact: true });
          await clickWithoutFocus(trigger, before === 390);
          if (panelName === 'signin')
            await page.getByRole('button', { name: 'Trouble signing in?' }).press('Enter');
          const panel = page.locator(`#studio-prototype-panel-${panelName}`);
          const first = panel.getByRole('button').filter({ visible: true }).first();
          await first.focus();
          expect(await hasFocus(first)).toBe(true);

          await page.setViewportSize({ width: after, height: 900 });
          await waitForLayout(page, after);
          expect.soft(await panel.count()).toBe(0);
          expect
            .soft(await hasFocus(trigger), `${before} -> ${after} / ${await focusedName(page)}`)
            .toBe(true);
        }
      } finally {
        await f.close();
      }
    },
  );

  it('SSA-2 returns focus when the Preview options opener closes the panel', async () => {
    const f = await fixture('notes');
    try {
      const { page } = f;
      await page.setViewportSize({ width: 1440, height: 900 });
      await f.open();
      const opener = page.getByRole('button', { name: 'Preview options', exact: true });
      const options = page.getByRole('region', { name: 'Preview options', exact: true });
      await clickWithoutFocus(opener, false);
      await options.getByRole('button', { name: 'Trouble signing in?' }).focus();
      await clickWithoutFocus(opener, false);
      expect(await options.count()).toBe(0);
      expect(await hasFocus(opener)).toBe(true);
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await waitForLayout(page, width);
        expect(await hasFocus(opener)).toBe(true);
      }
    } finally {
      await f.close();
    }
  });

  it.each([390, 1440])(
    'SSA-2 fix returns focus after an outside pointer click at %i px',
    async (width) => {
      const f = await fixture('notes');
      try {
        const { page } = f;
        await page.setViewportSize({ width, height: 900 });
        await f.open();
        const opener = page.getByRole('button', { name: 'Preview options', exact: true });
        const options = page.locator('#studio-prototype-panel-options');
        await opener.click();
        await options.waitFor();
        expect(await hasFocus(options)).toBe(true);
        if (width === 390) await page.touchscreen.tap(8, 8);
        else
          await page
            .getByRole('region', { name: 'Versions and approval' })
            .getByRole('status')
            .click();
        expect(await options.count()).toBe(0);
        await expect.poll(() => hasFocus(opener)).toBe(true);

        if (width === 1440) {
          await opener.click();
          const theme = page.getByRole('button', { name: 'Dark mode', exact: true });
          await theme.click();
          await page.evaluate(() => new Promise<void>((done) => setTimeout(done, 0)));
          expect(await options.count()).toBe(0);
          expect(await hasFocus(theme)).toBe(true);
        }
      } finally {
        await f.close();
      }
    },
  );

  it('SSA-2 last fix restores the Preview options opener after a canceled outside touch', async () => {
    const f = await fixture('notes');
    try {
      const { page } = f;
      await page.setViewportSize({ width: 390, height: 900 });
      await f.open();
      const opener = page.getByRole('button', { name: 'Preview options', exact: true });
      const options = page.getByRole('dialog', { name: 'Preview options', exact: true });
      await opener.tap();
      expect(await hasFocus(options)).toBe(true);

      const touch = await page.context().newCDPSession(page);
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: 8, y: 8 }],
      });
      expect(await options.count()).toBe(0);
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await expect.poll(() => hasFocus(opener)).toBe(true);
    } finally {
      await f.close();
    }
  });

  it('SSA-2 keeps the same iframe, typed draft and scroll through both layout switches', async () => {
    const f = await fixture('notes');
    try {
      const { page } = f;
      await page.setViewportSize({ width: 1440, height: 640 });
      await f.open();
      await readyPicker(page).waitFor();
      await page.getByRole('button', { name: 'Preview options' }).click();
      await page.getByRole('button', { name: 'Full', exact: true }).click();
      const field = appFrame(page).getByRole('textbox', { name: 'Write a note' });
      await appFrame(page).getByText('Groceries for Sunday', { exact: true }).waitFor();
      await field.click();
      await page.keyboard.type('Sunday market');
      const selector = await field.evaluate((node) => {
        for (let parent = node.parentElement; parent; parent = parent.parentElement) {
          if (parent.scrollHeight - parent.clientHeight < 75) continue;
          if (!['auto', 'scroll'].includes(getComputedStyle(parent).overflowY)) continue;
          parent.setAttribute('data-preview-scroll', '');
          parent.scrollTop = 75;
          return '[data-preview-scroll]';
        }
        throw new Error('Expected the notes list to scroll');
      });
      const scroll = appFrame(page).locator(selector);
      const frame = page.locator('iframe[data-prototype-home]');
      const original = await frame.elementHandle();
      if (!original) throw new Error('Missing preview iframe');
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 640 });
        await waitForLayout(page, width);
        expect(await frame.evaluate((current, initial) => current === initial, original)).toBe(
          true,
        );
        expect(await field.inputValue()).toBe('Sunday market');
        expect(await scroll.evaluate((node) => node.scrollTop)).toBe(75);
      }
    } finally {
      await f.close();
    }
  });

  it('SSA-2 preserves the selected Agent or Page and its focus through a resize', async () => {
    const f = await fixture('notes');
    try {
      const { page } = f;
      await page.setViewportSize({ width: 390, height: 900 });
      await f.open();
      const agentTab = page.getByRole('tab', { name: 'Agent' });
      const pageTab = page.getByRole('tab', { name: 'Page' });
      await agentTab.tap();
      expect(await hasFocus(agentTab)).toBe(true);
      const composer = page.getByRole('textbox', { name: 'About: Prototype' });
      await composer.click();
      await page.keyboard.type('Keep this draft');
      await page.setViewportSize({ width: 1440, height: 900 });
      await waitForLayout(page, 1440);
      expect(await hasFocus(composer)).toBe(true);
      expect(await composer.inputValue()).toBe('Keep this draft');
      await page.setViewportSize({ width: 390, height: 900 });
      await waitForLayout(page, 390);
      expect(await agentTab.getAttribute('aria-selected')).toBe('true');
      expect(await hasFocus(composer)).toBe(true);
      await agentTab.press('Home');
      expect(await hasFocus(pageTab)).toBe(true);
      const options = page.getByRole('button', { name: 'Preview options' });
      await options.press('Enter');
      await page.keyboard.press('Escape');
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await waitForLayout(page, width);
        expect(await hasFocus(options)).toBe(true);
      }
      expect(await pageTab.getAttribute('aria-selected')).toBe('true');
      expect(await page.getByRole('tabpanel', { name: 'Page' }).isVisible()).toBe(true);
    } finally {
      await f.close();
    }
  });

  it('SSA-2 fix keeps the page and local Agent draft across desktop navigation', async () => {
    const f = await fixture('notes');
    try {
      const { page } = f;
      await page.setViewportSize({ width: 1440, height: 900 });
      await f.open();
      const main = page.locator('#studio-page');
      const original = await main.elementHandle();
      const agent = page.getByRole('complementary', { name: 'Your agent' });
      const draft = agent.getByRole('textbox');
      await draft.fill('A release question');
      await page
        .getByRole('navigation', { name: 'The loop' })
        .getByRole('button', { name: /^Release/ })
        .click();
      await agent.getByRole('textbox', { name: 'About: Release' }).waitFor();
      expect(await main.evaluate((node, start) => node === start, original)).toBe(true);
      expect(await draft.inputValue()).toBe('A release question');
    } finally {
      await f.close();
    }
  });

  it.each(['Page', 'Agent'])(
    'SSA-2 fix moves focus from the %s tab into its desktop pane',
    async (name) => {
      const f = await fixture('notes');
      try {
        const { page } = f;
        await page.setViewportSize({ width: 390, height: 900 });
        await f.open();
        const tab = page.getByRole('tab', { name, exact: true });
        await tab.tap();
        expect(await hasFocus(tab)).toBe(true);
        await page.setViewportSize({ width: 1440, height: 900 });
        await waitForLayout(page, 1440);
        const pane = page.locator(`[data-studio-pane="${name.toLowerCase()}"]`);
        expect(await hasFocus(pane)).toBe(true);
      } finally {
        await f.close();
      }
    },
  );

  it('SSA-2 fix returns focus to the selected phone tab and keeps the hidden Agent draft', async () => {
    const f = await fixture('notes');
    try {
      const { page } = f;
      await page.setViewportSize({ width: 1440, height: 900 });
      await f.open();
      const draft = page.getByRole('textbox', { name: 'About: Prototype' });
      await draft.fill('Keep my question');
      expect(await hasFocus(draft)).toBe(true);
      await page.setViewportSize({ width: 390, height: 900 });
      await waitForLayout(page, 390);
      const tab = page.getByRole('tab', { name: 'Page' });
      expect(await hasFocus(tab)).toBe(true);
      expect(await page.locator('[data-studio-pane="agent"][hidden][inert] textarea').count()).toBe(
        0,
      );
      await tab.press('End');
      expect(await draft.inputValue()).toBe('Keep my question');
      await page.getByRole('tab', { name: 'Page' }).tap();
      await page.getByRole('tab', { name: 'Agent' }).tap();
      expect(await draft.inputValue()).toBe('Keep my question');
    } finally {
      await f.close();
    }
  });

  it('SSA-2 fix takes the Agent pane minimum width from the theme', async () => {
    const f = await fixture('notes');
    try {
      const { page } = f;
      await page.setViewportSize({ width: 800, height: 900 });
      await f.open();
      await page.addStyleTag({ content: '[data-prototype-layout] { --width-margin: 300px }' });
      expect(
        (await page.getByRole('complementary', { name: 'Your agent' }).boundingBox())?.width,
      ).toBe(240);
    } finally {
      await f.close();
    }
  });

  it('SSA-2 a completed agent focus request does not reclaim focus when Page gets wider', async () => {
    const f = await fixture('notes');
    try {
      const { page } = f;
      await page.setViewportSize({ width: 390, height: 900 });
      await f.open();
      await page.evaluate(() => window.pr1FocusAgent());
      const composer = page.getByRole('textbox', { name: 'About: Prototype' });
      await expect.poll(() => hasFocus(composer)).toBe(true);
      const pageTab = page.getByRole('tab', { name: 'Page' });
      await pageTab.tap();
      const options = page.getByRole('button', { name: 'Preview options' });
      await options.press('Enter');
      await page.keyboard.press('Escape');
      await page.setViewportSize({ width: 1440, height: 900 });
      await waitForLayout(page, 1440);
      await composer.waitFor();
      expect(await hasFocus(options)).toBe(true);
      await page.setViewportSize({ width: 390, height: 900 });
      await waitForLayout(page, 390);
      expect(await pageTab.getAttribute('aria-selected')).toBe('true');
    } finally {
      await f.close();
    }
  });

  it.each(['Brief', 'Release'])(
    'SSA-2 last fix focuses the %s composer when Agent reopens',
    async (name) => {
      const f = await fixture('notes');
      try {
        const { page } = f;
        await page.setViewportSize({ width: 1440, height: 900 });
        await f.open();
        await page
          .getByRole('navigation', { name: 'The loop' })
          .getByRole('button', { name: new RegExp(`^${name}`) })
          .click();
        const composer = page.getByRole('textbox', { name: `About: ${name}` });
        await page.evaluate(() => window.pr1FocusAgent());
        await expect.poll(() => hasFocus(composer)).toBe(true);

        const toggle = page.getByRole('button', { name: 'Agent panel', exact: true });
        await toggle.click();
        expect(await composer.count()).toBe(0);
        await toggle.click();
        await composer.waitFor();
        await expect.poll(() => hasFocus(composer)).toBe(true);
      } finally {
        await f.close();
      }
    },
  );

  it.each([390, 1440])(
    'SSA-2 failed checks move focus and scroll to the findings at %i px',
    async (width) => {
      const f = await fixture('notes');
      try {
        const { page } = f;
        await page.setViewportSize({ width, height: 900 });
        await f.open('en', 'light', 'failedSnapshot');
        const bar = page.getByRole('region', { name: 'Versions and approval', exact: true });
        const action = bar.getByRole('button', { name: 'See the problem', exact: true });
        const problems = page.getByRole('region', { name: 'Snapshot problems', exact: true });
        expect(await problems.getByRole('listitem').innerText()).toContain(
          'The note text overflows.',
        );
        if (width === 390) await touchTargets(action, width);
        expect(await action.getAttribute('aria-controls')).toBe(await problems.getAttribute('id'));
        const main = page.getByRole('main');
        const bottom = await main.evaluate((node) => node.getBoundingClientRect().bottom);
        expect((await problems.boundingBox())?.y).toBeGreaterThanOrEqual(bottom);
        if (width === 390) await action.tap();
        else await action.click();
        expect(await hasFocus(problems)).toBe(true);
        expect((await problems.boundingBox())?.y).toBeLessThan(bottom);
        expect(await main.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
      } finally {
        await f.close();
      }
    },
  );

  it.each([true, false])(
    'SSA-2 fix puts the phone approval reason below the buttons (failed checks: %s)',
    async (failed) => {
      const f = await fixture('notes');
      try {
        const { page } = f;
        await page.setViewportSize({ width: 390, height: 900 });
        if (!failed) {
          twoComparableVersions(f.state);
          const record = f.state.versions?.[0];
          if (!record) throw new Error('No version fixture');
          record.approvalRefusal = 'The review window closed.';
        }
        await f.open('en', 'light', failed ? 'failedSnapshot' : undefined);
        const bar = page.getByRole('region', { name: 'Versions and approval' });
        if (failed) await bar.getByText('The checks found 1 problem.', { exact: true }).waitFor();
        else await bar.getByRole('button', { name: 'Compare v1 with v3' }).waitFor();
        const reason = bar.getByText(
          failed ? 'Approve opens when the problem is fixed.' : 'The review window closed.',
          { exact: true },
        );
        expect(await reason.count()).toBe(1);
        const approve = bar.getByRole('button', { name: 'Approve', exact: true });
        const compare = bar.getByRole('button', { name: 'Compare', exact: true });
        expect(await approve.isDisabled()).toBe(true);
        expect(await approve.getAttribute('aria-describedby')).toBe(
          await reason.getAttribute('id'),
        );
        for (const button of [approve, compare]) {
          const box = await button.boundingBox();
          expect((await reason.boundingBox())?.y).toBeGreaterThan(
            (box?.y ?? 0) + (box?.height ?? 0),
          );
        }
      } finally {
        await f.close();
      }
    },
  );

  it('SSA-2 draws the phone preview without a border on its first frame at 390 px', async () => {
    const f = await fixture('notes');
    try {
      const { page } = f;
      await page.setViewportSize({ width: 390, height: 900 });
      await page.addInitScript(() => {
        const read = () => {
          const preview = document.querySelector<HTMLElement>('[data-preview-device]');
          if (!preview) return;
          const width = getComputedStyle(preview).borderTopWidth;
          document.documentElement.dataset.firstPreview = `${preview.dataset.previewDevice}/${width}`;
          beforePaint.disconnect();
        };
        // Record the initial committed DOM before either paint or a later layout correction.
        const beforePaint = new MutationObserver(read);
        beforePaint.observe(document, { childList: true, subtree: true });
        const firstFrame = () => {
          const preview = document.querySelector<HTMLElement>('[data-preview-device]');
          if (!preview) return requestAnimationFrame(firstFrame);
          document.documentElement.dataset.firstPreviewFrame =
            getComputedStyle(preview).borderTopWidth;
        };
        requestAnimationFrame(firstFrame);
      });
      await f.open();
      await readyPicker(page).waitFor();
      expect(await page.locator('html').getAttribute('data-first-preview')).toBe('unframed/0px');
      expect(await page.locator('html').getAttribute('data-first-preview-frame')).toBe('0px');
    } finally {
      await f.close();
    }
  });

  it('SS-A focus rule 2: leaves, escapes and chooses across every panel at 390 and 1440 px', async () => {
    const cases = [
      'Try a journey',
      'Preview options',
      'Trouble signing in?',
      'Compare the versions',
    ] as const;
    for (const width of [390, 1440]) {
      for (const name of cases) {
        const f = await fixture('notes');
        try {
          const { page } = f;
          const record = loopFacts().versions?.[0];
          const latest = record?.versions.at(-1);
          if (!record?.approved || !latest) throw new Error('No version fixture');
          record.approved.version = 1;
          record.versions.push({ ...latest, version: 3 });
          f.state.versions = [record];
          await page.setViewportSize({ width, height: 900 });
          const modal =
            name === 'Trouble signing in?' || (width === 390 && name !== 'Compare the versions');
          for (const action of ['Escape', 'choose', 'Tab', 'Shift+Tab'] as const) {
            await f.open();
            await readyPicker(page).waitFor();
            const label =
              name === 'Compare the versions'
                ? action === 'Escape'
                  ? 'Compare v1 with v3'
                  : 'Compare'
                : name === 'Trouble signing in?'
                  ? 'Preview options'
                  : name;
            const trigger = page.getByRole('button', { name: label, exact: true });
            await trigger.press('Enter');
            if (name === 'Trouble signing in?')
              await page.getByRole('button', { name }).press('Enter');
            const panel = page.getByRole(modal ? 'dialog' : 'region', { name });
            await panel.waitFor();
            const buttons = panel.getByRole('button');
            let destination = trigger;
            if (action === 'Escape') {
              await buttons.first().focus();
              await page.keyboard.press('Escape');
            } else if (action === 'choose') {
              if (name === 'Trouble signing in?') {
                const popup = page.waitForEvent('popup');
                await panel.getByRole('link', { name: 'Open app in new tab' }).press('Enter');
                await (await popup).close();
              } else if (name === 'Try a journey') {
                destination = page.locator('[data-journey-picker]');
                const frame = page.locator('[data-prototype-home]');
                const address = await frame.getAttribute('src');
                await panel.locator('[data-journey-choice]').first().press('Enter');
                // The running app is told the journey: no reload, and the picker keeps focus.
                await page.locator('[data-preview-player]').waitFor();
                expect.soft(await frame.getAttribute('src')).toBe(address);
                expect.soft(await destination.isEnabled()).toBe(true);
              } else {
                await (name === 'Preview options'
                  ? panel.getByRole('button', { name: 'Empty' })
                  : buttons.last()
                ).press('Enter');
              }
            } else if (modal) {
              // Tab stays in a modal. Move focus as a host control can when the modal loses its scope.
              destination = page.getByRole('button', { name: 'Approve', exact: true });
              await buttons.first().focus();
              await destination.focus();
            } else if (action === 'Shift+Tab') {
              if (name === 'Compare the versions') {
                await panel.getByRole('combobox', { name: 'Compare from' }).focus();
              } else {
                await buttons.first().focus();
                await page.keyboard.press('Shift+Tab');
                expect.soft(await hasFocus(trigger), `${width} px / ${name} / trigger`).toBe(true);
              }
              destination =
                name === 'Preview options'
                  ? readyPicker(page)
                  : page.getByRole('button', { name: 'Approve', exact: true });
              await page.keyboard.press('Shift+Tab');
            } else {
              await buttons.last().focus();
              await page.keyboard.press('Tab');
              destination =
                name === 'Try a journey'
                  ? page.getByRole('button', { name: 'Preview options' })
                  : name === 'Preview options'
                    ? page.locator('[data-prototype-home]')
                    : page.getByRole('button', { name: 'Take snapshot', exact: true });
            }
            const outcome = `${width} px / ${name} / ${action}`;
            await expect.poll(() => panel.count(), { message: outcome, timeout: 800 }).toBe(0);
            expect
              .soft(await hasFocus(destination), `${outcome} / focus on ${await focusedName(page)}`)
              .toBe(true);
            expect
              .soft(await page.evaluate(() => document.activeElement !== document.body), outcome)
              .toBe(true);
          }
        } finally {
          await f.close();
        }
      }
    }
  }, 90_000);

  it.each([
    ['en', 'The welcome after sign-up.', 'The empty page invites the first note.'],
    ['es', 'La bienvenida después de registrarte.', 'La página vacía invita a la primera nota.'],
  ])('SS-A review: shows the executable step captions in %s', async (locale, first, second) => {
    const f = await fixture('notes');
    try {
      await f.open(locale);
      await showJourneys(f.page);
      await f.page.locator('[data-journey-choice="first-note"]').click();
      const overlay = f.page.locator('[data-preview-player]');
      await overlay.getByText(first, { exact: true }).waitFor();
      await overlay.getByRole('button', { name: locale === 'en' ? 'Next' : 'Siguiente' }).click();
      await overlay.getByText(second, { exact: true }).waitFor();
    } finally {
      await f.close();
    }
  });

  it.each([390, 1440])(
    'SS-A review: preview options has the drawn rows at %i px',
    async (width) => {
      const f = await fixture('notes');
      try {
        await f.page.setViewportSize({ width, height: 900 });
        await f.open();
        await readyPicker(f.page).waitFor();
        await f.page.getByRole('button', { name: 'Preview options' }).click();
        const menu = f.page.getByRole(width === 390 ? 'dialog' : 'region', {
          name: 'Preview options',
        });
        const buttons = await menu.getByRole('button').allTextContents();
        expect(buttons.filter(Boolean)).toEqual([
          ...(width === 1440 ? ['Phone', 'Tablet', 'Desktop'] : []),
          'Full',
          'Empty',
          'Loading',
          'Could not load',
          'Trouble signing in?',
        ]);
        expect(await menu.getByRole('link').count()).toBe(0);
      } finally {
        await f.close();
      }
    },
  );

  it.each(['', 'journey=', 'journey=unknown'])(
    'the app home stays usable for an absent or unknown journey: %s',
    async (query) => {
      const f = await fixture();
      try {
        await f.page.goto(`${f.appOrigin}/prototype?embed=1&${query}`);
        await f.page.locator('[data-real-screen="home"]').waitFor();
        expect(await f.page.locator('[data-testid="prototype-player"]').count()).toBe(0);
      } finally {
        await f.close();
      }
    },
  );

  it('refuses same-origin embedding and rejects mixed content before mounting an iframe', async () => {
    const f = await fixture();
    try {
      await f.open();
      await readyPicker(f.page).waitFor();
      await f.page.evaluate((appUrl) => window.pr1Update({ appUrl }), f.studioOrigin);
      await f.page.getByText('The app cannot be shown here', { exact: true }).waitFor();
      expect(await f.page.locator('[data-prototype-home]').count()).toBe(0);
      await f.page.route('https://secure.example.test/**', async (route) => {
        const url = new URL(route.request().url());
        const response = await fetch(`${f.studioOrigin}${url.pathname}${url.search}`, {
          headers: { 'x-ape-token': route.request().headers()['x-ape-token'] ?? '' },
        });
        await route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: await response.text(),
        });
      });
      await f.page.goto('https://secure.example.test/');
      await f.page.getByText('The app cannot be shown here', { exact: true }).waitFor();
      expect(await f.page.locator('[data-prototype-home]').count()).toBe(0);
      expect(await f.page.getByRole('link', { name: 'Open app in new tab' }).count()).toBe(1);
    } finally {
      await f.close();
    }
  });
  it('loads scene tools only on request and contains every scene frame by the same flags', async () => {
    const f = await fixture();
    try {
      await f.open();
      await readyPicker(f.page).waitFor();
      expect(await f.page.locator('iframe').count()).toBe(1);
      await f.page.locator('[data-section="scenes"] summary').click();
      await f.page.locator('iframe[data-frame]').first().waitFor({ state: 'attached' });
      for (const frame of await f.page.locator('iframe').all()) {
        expect(await frame.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin');
        expect(new URL((await frame.getAttribute('src')) ?? '', f.studioOrigin).origin).not.toBe(
          f.studioOrigin,
        );
      }
    } finally {
      await f.close();
    }
  });
  it('keeps a bounded, unbroken journey title readable at phone width', async () => {
    const f = await fixture('silent');
    try {
      await f.page.setViewportSize({ width: 390, height: 844 });
      await f.open();
      const handle = await f.page.locator('[data-prototype-home]').elementHandle();
      const frame = await handle?.contentFrame();
      if (!frame) throw new Error('No home frame');
      await frame.waitForLoadState('load');
      const documentNonce = (await challenge(frame)).document;
      const navigation = new URL(
        (await f.page.locator('[data-prototype-home]').getAttribute('src')) ?? '',
      ).searchParams.get('apeNav');
      await frame.evaluate(
        ({ navigation, documentNonce }) =>
          (window as unknown as { pr1Send: (data: string) => void }).pr1Send(
            JSON.stringify({
              type: 'ape:prototype:reply',
              version: 2,
              navigation,
              document: documentNonce,
              journeys: [{ key: 'long', title: 'x'.repeat(240), steps: 1 }],
            }),
          ),
        { origin: f.studioOrigin, navigation, documentNonce },
      );
      await showJourneys(f.page);
      const play = f.page.getByRole('button', { name: `${'x'.repeat(240)}` });
      await play.waitFor();
      expect(await f.page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      expect(
        await play
          .locator('span')
          .evaluateAll((nodes) => nodes.every((node) => node.scrollWidth <= node.clientWidth + 1)),
      ).toBe(true);
    } finally {
      await f.close();
    }
  });
  it('keeps the approved toolbar, options, player and Send at 44 px on the real phone step', async () => {
    const f = await fixture('notes');
    try {
      const records = loopFacts().versions;
      if (records?.[0]?.approved) records[0].approved.version = 1;
      f.state.versions = records;
      await f.page.setViewportSize({ width: 390, height: 844 });
      await f.page.emulateMedia({ reducedMotion: 'reduce' });
      await f.open();
      await readyPicker(f.page).waitFor();
      await touchTargets(f.page.locator('[data-prototype-simple] button'), 390);
      const frame = f.page.locator('[data-preview-device="unframed"]');
      expect((await frame.boundingBox())?.width).toBe(390);
      expect(
        await frame.evaluate((element) => getComputedStyle(element).borderBlockStartWidth),
      ).toBe('0px');
      await showJourneys(f.page);
      const journeys = f.page.getByRole('dialog', { name: 'Try a journey' });
      await journeys.getByRole('heading', { name: 'For Member' }).waitFor();
      await touchTargets(journeys.getByRole('button'), 390);
      await journeys.locator('[data-journey-choice]').first().click();
      const player = f.page.getByRole('region', { name: 'The journey playing' });
      await player.waitFor();
      await touchTargets(player.getByRole('button'), 390);
      // At phone width too the step bar is under the app, not over it, and fits the width.
      const device = await frame.boundingBox();
      const bar = await player.boundingBox();
      if (!device || !bar) throw new Error('No device or step bar');
      expect(bar.y).toBeGreaterThanOrEqual(device.y + device.height);
      expect(bar.x + bar.width).toBeLessThanOrEqual(390);
      expect(await f.page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      await f.page.getByRole('button', { name: 'Preview options' }).click();
      const options = f.page.getByRole('dialog', { name: 'Preview options' });
      expect(await options.getByRole('region', { name: 'Device' }).count()).toBe(0);
      await touchTargets(options.getByRole('button'), 390);
      await options.getByRole('button', { name: 'Close' }).click();
      await f.page.getByRole('tab', { name: 'Agent' }).click();
      await touchTargets(f.page.getByRole('button', { name: 'Send' }), 390);
    } finally {
      await f.close();
    }
  }, 30_000);

  it('uses the selected device and actual named data seeds at desktop width', async () => {
    const f = await fixture('notes');
    try {
      await f.page.setViewportSize({ width: 1440, height: 900 });
      await f.open();
      await readyPicker(f.page).waitFor();
      const preview = f.page.locator('[data-preview-device]');
      const options = f.page.getByRole('button', { name: 'Preview options' });
      await options.click();
      await f.page.getByRole('button', { name: 'Tablet', exact: true }).click();
      expect(await preview.getAttribute('data-preview-device')).toBe('tablet');
      await options.click();
      await f.page.getByRole('button', { name: 'Desktop', exact: true }).click();
      const device = await preview.boundingBox();
      expect(await preview.getAttribute('data-preview-device')).toBe('desktop');
      expect(device?.height).toBeGreaterThan(440);
      for (const [label, data] of [
        ['Empty', 'empty'],
        ['Loading', 'loading'],
        ['Could not load', 'error'],
        ['Full', 'full'],
      ]) {
        const address = await f.page.locator('[data-prototype-home]').getAttribute('src');
        await options.click();
        await f.page.getByRole('button', { name: label, exact: true }).click();
        await readyPicker(f.page).waitFor();
        // The running app is told the seed: the same document, its address unchanged.
        expect(await f.page.locator('[data-prototype-home]').getAttribute('src')).toBe(address);
        if (data === 'error')
          await appFrame(f.page).getByText('The notes did not load. Try again.').waitFor();
        if (data === 'empty')
          await appFrame(f.page).getByText('No notes yet. Write your first one above.').waitFor();
      }
    } finally {
      await f.close();
    }
  }, 30_000);
});
