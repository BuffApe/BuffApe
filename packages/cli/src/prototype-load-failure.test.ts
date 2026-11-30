import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { themes } from '@buffcore/tokens';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { launchBrowser } from './commands/prototype/browser.ts';
import { snapshot } from './commands/prototype/snapshot-command.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const product = vi.hoisted(() => ({ root: '', url: '' }));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => product.root,
  loadEnv: () => ({ APE_ENV: 'development', APE_APP_URL: product.url, APE_ADMIN_URL: product.url }),
}));
const installed = await launchBrowser().then(
  async (browser) => {
    await browser.close();
    return true;
  },
  () => false,
);

describe.skipIf(!installed)('F115a module failures in headless Chromium', () => {
  let server: Server;
  let commit: string;
  let mode:
    | 'vite'
    | 'metro'
    | 'resolve'
    | 'throws'
    | 'healthy'
    | 'large'
    | 'page'
    | 'console'
    | 'late'
    | 'foreign';
  let activeScene = '';
  let foreign = '';
  let dynamic = false;
  let requests: { path: string; agent: string }[];
  const chain = ['prototype/scenes.ts', 'src/surface.ts', 'src/contract.ts', 'src/entity.ts'];
  const secret = 'f115a-planted-secret';

  beforeEach(async () => {
    vi.stubEnv('LC_ALL', 'en');
    vi.stubEnv('F115A_TEST_SECRET', secret);
    product.root = await realpath(await mkdtemp(join(tmpdir(), 'ape-f115a-')));
    for (const dir of ['prototype/data', 'src'])
      await mkdir(join(product.root, dir), { recursive: true });
    await writeFile(
      join(product.root, 'buffcore.config.ts'),
      "export default { locales: ['en'] };",
    );
    await writeFile(join(product.root, 'prototype/data/notes.ts'), 'export const notes = [];');
    for (const file of chain) await writeFile(join(product.root, file), 'export {};');
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: product.root,
        encoding: 'utf8',
        windowsHide: true,
      }).trim();
    git('init', '-q');
    git('add', '.');
    git('-c', 'user.name=T', '-c', 'user.email=t@example.test', 'commit', '-qm', 'fixture');
    commit = git('rev-parse', '--short', 'HEAD');
    requests = [];
    mode = 'vite';
    dynamic = false;
    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (url.pathname === '/_scene') activeScene = url.searchParams.get('key') ?? '';
      requests.push({ path: url.pathname, agent: request.headers['user-agent'] ?? '' });
      if (dynamic && ['/src/main.tsx', '/src/prototype/index.tsx'].includes(url.pathname)) {
        response.setHeader('content-type', 'application/javascript');
        response.end(
          url.pathname === '/src/main.tsx'
            ? "void import('./prototype/index.tsx').then(({ prototype }) => prototype());"
            : "import '/prototype/scenes.ts'; export const prototype = () => {};",
        );
        return;
      }
      const index =
        mode === 'metro' && url.pathname === '/entry.bundle'
          ? chain.length - 1
          : chain.indexOf(url.pathname.slice(1));
      if (index >= 0) {
        response.setHeader('content-type', 'application/javascript');
        if (index < chain.length - 1) {
          response.end(`import '/${chain[index + 1]}';`);
        } else if (mode === 'throws' && activeScene !== 'healthy') {
          response.end(`throw new Error('Entity cannot run in browser ${secret}');`);
        } else if (mode === 'healthy' || activeScene === 'healthy') {
          response.end(
            "document.getElementById('root').innerHTML = '<p translate=\"no\">Ready</p>';",
          );
        } else if (mode === 'console') {
          response.end('console.error("Each child needs a unique key prop");');
        } else if (mode === 'late') {
          response.end('setTimeout(() => { throw new Error("The view failed later"); }, 20);');
        } else {
          response.statusCode = 500;
          const file = join(product.root, chain.at(-1) as string);
          const message =
            mode === 'resolve'
              ? `Failed to resolve module ${secret}\nSecond error must not be shown`
              : `Entity cannot run in browser ${secret}\nSecond error must not be shown`;
          if (mode === 'metro') {
            response.end(
              JSON.stringify({
                type: 'UnableToResolveError',
                originModulePath: file,
                // Expo withMetroErrorReportingResolver: workspace-relative frames, chalk, blank lines.
                message: `${message}\n\n\u001b[1mImport stack:\u001b[22m${chain
                  .toReversed()
                  .map(
                    (part) =>
                      `\n\n\u001b[90m \u001b[39m${part}\n\u001b[90m  |\u001b[39m \u001b[36mimport\u001b[39m \u001b[32m"dependency"\u001b[39m`,
                  )
                  .join('')}`,
                errors: [{ filename: file }],
              }),
            );
          } else if (mode === 'large') {
            response.end(`${message}\n${'x'.repeat(50_000)}`);
          } else response.end(`const error = ${JSON.stringify({ message, id: file })}\n`);
        }
        return;
      }
      response.setHeader('content-type', 'text/html');
      if (mode === 'page' && url.pathname !== '/') {
        response.statusCode = 500;
        response.end(
          `<!doctype html><script>\nconst error = ${JSON.stringify({
            message: `Page cannot compile ${secret}`,
            id: join(product.root, 'prototype/scenes.ts'),
          })}\n</script>`,
        );
        return;
      }
      response.end(`<!doctype html><html lang="${url.searchParams.get('locale') ?? 'en'}"><body>
        <div id="root"></div><script type="module" src="${dynamic ? '/src/main.tsx' : mode === 'foreign' ? foreign : mode === 'metro' ? '/entry.bundle?platform=web' : '/prototype/scenes.ts'}"></script></body></html>`);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Fixture has no port');
    product.url = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    server?.closeAllConnections();
    await new Promise<void>((done) => server?.close(() => done()));
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    process.exitCode = undefined;
    await rm(product.root, { recursive: true, force: true });
  });

  async function run(json: boolean, surface = 'admin', remake = false, keys = ['broken']) {
    await writeFile(
      join(product.root, 'prototype/scenes.ts'),
      `export default ${JSON.stringify({
        theme: { ...themes.neutral, key: 'fixture' },
        scenes: keys.map((key) => ({
          key,
          title: key,
          surface,
          frame: 'phone',
          view: 'View',
          props: {},
        })),
        flows: [],
      })};`,
    );
    const output: string[] = [];
    const keep = (value: unknown) => {
      output.push(String(value));
      return true;
    };
    const spies = [
      vi.spyOn(process.stdout, 'write').mockImplementation(keep),
      vi.spyOn(console, 'log').mockImplementation(keep),
      vi.spyOn(console, 'error').mockImplementation(keep),
    ];
    try {
      await snapshot({ json, sceneTimeout: 3, pages: 1, remake });
      const text = output.join('\n');
      const savedText = await readFile(
        join(product.root, 'prototype/snapshots', commit, 'report.json'),
        'utf8',
      );
      for (const value of [text, savedText]) {
        expect(value).not.toContain(secret);
        expect(value).not.toContain(product.root);
        expect(value).not.toContain('Second error');
      }
      return {
        text,
        out: json ? JSON.parse(output.find((line) => line.startsWith('{')) as string) : undefined,
        saved: JSON.parse(savedText),
        code: Number(process.exitCode ?? 0),
      };
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  }

  it.each([
    ['vite', 'admin', false],
    ['vite', 'admin', true],
    ['metro', 'app', true],
    ['resolve', 'admin', true],
    ['throws', 'app', true],
  ] as const)(
    'names the failed file, imports and first error for %s (%s, JSON %s)',
    async (kind, surface, json) => {
      mode = kind;
      const result = await run(json, surface);
      expect(result.code).toBe(1);
      const script = kind === 'throws';
      const failure = result.saved.scenes[0][script ? 'scriptError' : 'loadFailure'];
      expect(failure).toEqual({
        file: 'src/entity.ts',
        imports: script ? [] : chain,
        error: `${kind === 'resolve' ? 'Failed to resolve module' : 'Entity cannot run in browser'} [redacted]`,
      });
      if (json)
        expect(result.out[script ? 'scriptErrors' : 'loadFailures']).toEqual([
          { scene: 'broken', ...failure },
        ]);
      else {
        for (const file of chain) expect(result.text).toContain(file);
        expect(result.text).toContain(failure.error);
      }
      expect(result.saved.problems[0].detail).toBe(
        `${script ? 'Scene "broken" failed: ' : ''}${failure.error}`,
      );
    },
    20_000,
  );

  it('uses the same void-import entry branch as the playground and templates', async () => {
    for (const path of [
      '../../../apps/playground/admin/src/main.tsx',
      '../templates/product/apps/admin/src/main.tsx',
      '../templates/example/apps/admin/src/main.tsx',
    ]) {
      expect(await readFile(new URL(path, import.meta.url), 'utf8')).toContain(
        "void import('./prototype/index.tsx').then",
      );
    }
  });

  it.each([
    ['throws', 'Entity cannot run in browser [redacted]', true, true],
    ['throws', 'Entity cannot run in browser [redacted]', true, false],
    ['late', 'The view failed later', true, true],
    ['console', 'Each child needs a unique key prop', false, true],
  ] as const)(
    'reports %s honestly through the real dynamic-entry shape (%#)',
    async (kind, message, script, json) => {
      dynamic = true;
      mode = kind;
      const result = await run(json, 'admin', false, ['healthy', 'broken']);
      const error = `Scene "broken" failed: ${message}`;
      expect(result.code).toBe(1);
      expect(result.saved.problems).toMatchObject([{ scene: 'broken', detail: error }]);
      if (json) expect(result.out).not.toHaveProperty('loadFailures');
      const scene = result.saved.scenes.find((entry: { key: string }) => entry.key === 'broken');
      expect(scene).not.toHaveProperty('loadFailure');
      expect(scene.retryError).toBe(error);
      if (script) {
        expect(scene.scriptError).toEqual({ file: 'src/entity.ts', imports: [], error: message });
        if (json)
          expect(result.out.scriptErrors).toEqual([{ scene: 'broken', ...scene.scriptError }]);
        expect(result.text).toContain('src/entity.ts');
        expect(result.text).toContain(message);
        if (!json) {
          const sourceLine = result.text.split('\n').find((line) => line.includes('First error:'));
          expect(sourceLine).toBe(`broken: src/entity.ts. First error: ${message}`);
        }
      } else {
        expect(scene).not.toHaveProperty('scriptError');
        if (json) expect(result.out).not.toHaveProperty('scriptErrors');
      }
    },
    120_000,
  );

  it('names a page which answers 500 without inventing an import chain', async () => {
    mode = 'page';
    const result = await run(true);
    expect(result.code).toBe(1);
    expect(result.out.loadFailures).toEqual([
      {
        scene: 'broken',
        file: 'prototype/scenes.ts',
        imports: [],
        error: 'Page cannot compile [redacted]',
      },
    ]);
  });

  it.each([
    ['console', 'Each child needs a unique key prop'],
    ['late', 'The view failed later'],
  ] as const)(
    'keeps %s errors with healthy modules on the original F111 path',
    async (kind, message) => {
      mode = kind;
      const result = await run(true, 'admin', false, ['healthy', 'broken']);
      expect(result.code).toBe(1);
      const detail = `Scene "broken" failed: ${message}`;
      expect(result.saved.problems).toMatchObject([{ scene: 'broken', detail }]);
      const scene = result.saved.scenes.find((entry: { key: string }) => entry.key === 'broken');
      expect(scene.retryError).toBe(detail);
      expect(scene).not.toHaveProperty('loadFailure');
      expect(result.out).not.toHaveProperty('loadFailures');
      expect(result.out.renderRetried).toEqual([{ scene: 'broken', error: detail }]);
    },
    120_000,
  );

  it('does not reread a failed module on a second loopback origin or expose its path tokens', async () => {
    let hits = 0;
    const other = createServer((_request, response) => {
      hits++;
      response.writeHead(404, { 'access-control-allow-origin': '*' });
      response.end(`Foreign body ${secret}`);
    });
    other.listen(0, '127.0.0.1');
    await once(other, 'listening');
    const address = other.address();
    if (!address || typeof address === 'string') throw new Error('Missing fixture port');
    const origin = `http://127.0.0.1:${address.port}`;
    foreign = `${origin}/s/tok_private_path/sdk.js?token=private-query#private-fragment`;
    mode = 'foreign';
    try {
      const result = await run(true);
      expect(result.code).toBe(1);
      expect(hits).toBe(1);
      expect(result.out.loadFailures).toEqual([
        {
          scene: 'broken',
          file: origin,
          imports: [],
          error: 'Module request failed with HTTP 404.',
        },
      ]);
      expect(result.text).not.toMatch(
        /tok_private_path|private-query|private-fragment|Foreign body/,
      );
    } finally {
      other.closeAllConnections();
      await new Promise<void>((done) => other.close(() => done()));
    }
  }, 120_000);

  it('discards an oversized untrusted body, keeping its failed URL and known imports', async () => {
    mode = 'large';
    const result = await run(true);
    expect(result.code).toBe(1);
    expect(result.out.loadFailures[0]).toMatchObject({
      file: 'src/entity.ts',
      imports: chain,
      error: 'Module request failed with HTTP 500.',
    });
    expect(result.text.length).toBeLessThan(6000);
  });

  it('does no extra requests for a passing scene', async () => {
    mode = 'healthy';
    const result = await run(true);
    expect(result.code).toBe(0);
    expect(result.saved.scenes[0]).not.toHaveProperty('loadFailure');
    expect(result.out).not.toHaveProperty('loadFailures');
    expect(
      requests
        .filter(({ path }) => path.endsWith('.ts'))
        .every(({ agent }) => agent.includes('HeadlessChrome')),
    ).toBe(true);
    const counts = chain.map((file) => requests.filter(({ path }) => path === `/${file}`).length);
    expect(new Set(counts).size).toBe(1);
  }, 20_000);

  it('names a failed remake in output while keeping its committed report unchanged', async () => {
    mode = 'healthy';
    const passed = await run(true);
    expect(passed.code).toBe(0);
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: product.root,
        windowsHide: true,
        stdio: 'pipe',
      });
    git('add', '.');
    git(
      '-c',
      'user.name=T',
      '-c',
      'user.email=t@example.test',
      'commit',
      '-qm',
      'snapshot fixture',
    );
    mode = 'vite';
    const failed = await run(true, 'admin', true);
    expect(failed.code).toBe(1);
    expect(failed.out.loadFailures[0]).toMatchObject({ file: 'src/entity.ts', imports: chain });
    expect(failed.saved).toEqual(passed.saved);
  }, 25_000);

  it('reports an actual Vite resolve error from an admin scene', async () => {
    const require = createRequire(
      new URL('../../../apps/playground/admin/package.json', import.meta.url),
    );
    const vite = await import(pathToFileURL(require.resolve('vite')).href);
    for (let index = 1; index < chain.length; index++)
      await writeFile(
        join(product.root, chain[index] as string),
        index < chain.length - 1
          ? `import './${chain[index + 1]?.split('/').at(-1)}';`
          : `import '${secret}';`,
      );
    await writeFile(
      join(product.root, 'index.html'),
      '<html lang="en"><div id="root"></div><script type="module" src="/prototype/scenes.ts"></script></html>',
    );
    const dev = await vite.createServer({
      root: product.root,
      configFile: false,
      logLevel: 'silent',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false, preTransformRequests: false },
      optimizeDeps: { noDiscovery: true },
      plugins: [
        {
          name: 'fixture-entry',
          enforce: 'pre',
          load(id: string) {
            if (id.endsWith('/prototype/scenes.ts')) return "import '/src/surface.ts';";
          },
        },
      ],
    });
    try {
      await dev.listen();
      product.url = dev.resolvedUrls.local[0].replace(/\/$/, '');
      const result = await run(true);
      expect(result.code).toBe(1);
      expect(result.out.loadFailures[0].error).toContain('Failed to resolve import');
      expect(result.out.loadFailures[0]).toMatchObject({ file: 'src/entity.ts', imports: chain });
    } finally {
      await dev.close();
    }
  }, 25_000);
});
