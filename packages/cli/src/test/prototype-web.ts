import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { type AddressInfo, createServer as listenProbe } from 'node:net';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { setTimeout } from 'node:timers/promises';

const LOOPBACK = '127.0.0.1';

/** Let Metro resolve the offline scaffold's packages through their installed paths. */
export async function patchScaffoldMetro(app: string, repo: string) {
  const playground = join(repo, 'apps', 'playground');
  const repoModules = join(repo, 'node_modules');
  const [playgroundModules, ...otherModules] = await Promise.all([
    realpath(join(playground, 'node_modules')),
    realpath(join(playground, 'app', 'node_modules')),
    ...(existsSync(repoModules) ? [realpath(repoModules)] : []),
  ]);
  const modules = [playgroundModules, ...otherModules].map((folder) => folder.split(sep).join('/'));
  const watchFolders = [await realpath(repo), playgroundModules];
  const file = join(app, 'metro.config.cjs');
  const config = await readFile(file, 'utf8');
  const exportLine = 'module.exports = config;';
  if (!config.includes(exportLine)) throw new Error(`Expected Metro config export in ${file}`);

  const override = `// Metro on Linux needs real paths because its file map may skip the scaffold's node_modules links.
config.resolver.nodeModulesPaths = ${JSON.stringify(modules)}.map(path.normalize);
config.resolver.unstable_enableSymlinks = true;
config.resolver.unstable_enablePackageExports = true;
config.watchFolders = [...new Set([
  ...(config.watchFolders ?? []),
  ...${JSON.stringify(watchFolders)},
])];
`;
  await writeFile(
    file,
    config.replace(exportLine, () => `${override}\n${exportLine}`),
  );
}

function expoProcess(app: string, args: readonly string[], temp?: string) {
  const expo = join(
    dirname(createRequire(join(app, 'package.json')).resolve('expo/package.json')),
    'bin',
    'cli',
  );
  const starting = args[0] === 'start';
  // Expo's --localhost binds the hostname, so make Node resolve it to IPv4 first.
  const nodeArgs = starting ? ['--dns-result-order=ipv4first', expo, ...args] : [expo, ...args];
  const child = spawn(process.execPath, nodeArgs, {
    cwd: app,
    env: {
      ...process.env,
      ...(temp ? { TEMP: temp, TMP: temp, TMPDIR: temp } : {}),
      ...(starting
        ? { REACT_NATIVE_PACKAGER_HOSTNAME: LOOPBACK, EXPO_PACKAGER_PROXY_URL: '' }
        : {}),
      NODE_ENV: starting || args.includes('--dev') ? 'development' : 'production',
      BROWSER: 'none',
      CI: '1',
      EXPO_OFFLINE: '1',
      EXPO_NO_DOTENV: '1',
      EXPO_NO_TELEMETRY: '1',
      EXPO_NO_TYPESCRIPT_SETUP: '1',
    },
  });
  let log = '';
  const capture = (chunk: string) => {
    log += chunk;
    // Keep the dev server's last 40 lines, allowing for a trailing newline.
    log = starting ? log.split('\n').slice(-41).join('\n') : log.slice(-8000);
  };
  child.stdout.setEncoding('utf8').on('data', capture);
  child.stderr.setEncoding('utf8').on('data', capture);
  return { child, log: () => log };
}

/** Run the installed Expo CLI offline. */
export async function runExpo(app: string, args: readonly string[], temp?: string): Promise<void> {
  const { child, log } = expoProcess(app, args, temp);
  const [code] = await once(child, 'close');
  if (code !== 0) throw new Error(`expo export: ${log()}`);
}

/** Export a local app with its development routes. */
export function exportWeb(app: string, out: string, temp?: string): Promise<void> {
  return runExpo(
    app,
    ['export', '--platform', 'web', '--dev', '--no-minify', '--output-dir', out],
    temp,
  );
}

async function retryBundle(url: string) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000), redirect: 'manual' });
    const body = await response.text().then(
      (text) => text.slice(0, 2_000),
      (error) => `(unavailable: ${error})`,
    );
    return `Node bundle retry: ${response.status} ${url}\nNode response body: ${body}`;
  } catch (error) {
    return `Node bundle retry failed: ${url}\n${error}`;
  }
}

async function fileSizes(dir: string, matches?: RegExp) {
  try {
    const names = (await readdir(dir)).sort();
    const entries = await Promise.all(
      names
        .filter((name) => matches?.test(name) ?? true)
        .map((name) =>
          stat(join(dir, name)).then(
            ({ size }) => `${name} (${size} bytes)`,
            (error) => `${name} (size unavailable: ${error})`,
          ),
        ),
    );
    return entries.join('\n') || '(none)';
  } catch (error) {
    return `(unavailable: ${error})`;
  }
}

async function describeWebFailure(app: string, log: () => string, bundleUrl?: string) {
  const [retry, fonts, sources] = await Promise.all([
    bundleUrl && retryBundle(bundleUrl),
    fileSizes(join(app, 'assets', 'fonts')),
    fileSizes(join(app, 'src'), /\.ts/),
  ]);
  const tail = log().trimEnd().split('\n').slice(-40).join('\n');
  return [
    ...(retry ? [retry] : []),
    `Metro stdout/stderr (last 40 lines):\n${tail || '(none)'}`,
    `apps/app/assets/fonts/*:\n${fonts}`,
    `apps/app/src/*.ts*:\n${sources}`,
  ].join('\n');
}

/** Start the product's installed Expo / Metro server on a dedicated loopback port. */
export async function startWeb(app: string, temp: string) {
  const probe = listenProbe();
  probe.listen(0, LOOPBACK);
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  const url = `http://${LOOPBACK}:${port}`;
  const { child, log } = expoProcess(
    app,
    ['start', '--web', '--localhost', '--port', String(port)],
    temp,
  );
  const closed = once(child, 'close').catch(() => []);
  const close = async () => {
    if (child.exitCode === null && child.pid) {
      if (process.platform === 'win32') {
        await new Promise<void>((done) => {
          execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => done());
        });
      } else child.kill();
    }
    await closed;
  };
  try {
    const end = performance.now() + 60_000;
    while (child.pid && child.exitCode === null && !child.signalCode && performance.now() < end) {
      const status = await fetch(`${url}/status`, { signal: AbortSignal.timeout(1000) })
        .then((response) => response.text())
        .catch(() => '');
      if (status === 'packager-status:running')
        return {
          url,
          close,
          describeFailure: (bundleUrl?: string) => describeWebFailure(app, log, bundleUrl),
        };
      await setTimeout(200);
    }
    throw new Error('Metro did not become ready');
  } catch (error) {
    await close();
    throw new Error(`expo start: ${log()}`, { cause: error });
  }
}

const types: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain',
};

export async function serveWeb(dir: string) {
  const server = createServer(async (request, response) => {
    try {
      const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
      const file = resolve(dir, `.${path}`);
      if (!file.startsWith(`${dir}${sep}`) || !extname(file)) {
        response.setHeader('content-type', 'text/html; charset=utf-8');
        return response.end(await readFile(join(dir, 'index.html')));
      }
      const bytes = await readFile(file);
      response.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream');
      response.end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((done) => server.listen(0, LOOPBACK, done));
  return {
    url: `http://${LOOPBACK}:${(server.address() as AddressInfo).port}`,
    close: () => server.close(),
  };
}
