import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Platform } from '@buffcore/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { phonePeerRefusal, phonePeers } from './commands/phone-peers.ts';
import type { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal, type Stack } from './commands/ui/server.ts';

vi.setConfig({ testTimeout: 120_000 });

const bin = fileURLToPath(new URL('../bin/ape.mjs', import.meta.url));
const add = 'npx expo install expo-web-browser react-native-webview';
const sentence = (command: string, folder = 'apps/app') =>
  `To install the missing dependencies for phone builds, run ${command} in ${folder}.`;
const en = sentence(add);
const es = `Para instalar las dependencias que faltan para compilar para teléfonos, ejecuta ${add} en apps/app.`;
let root: string;
let server: Server | undefined;

afterEach(async () => {
  if (server) await new Promise<void>((done) => server?.close(() => done()));
  server = undefined;
  if (root) await rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

interface Options {
  /** The config as written, for a computed list; the platforms argument is then ignored. */
  config?: string;
  /** Where the app's manifest lists the peers. */
  listed?: 'dependencies' | 'devDependencies';
  /** Peers present in node_modules: in the app's folder or hoisted at the product's root. */
  installed?: { app?: string[]; root?: string[] };
  layout?: 'apps/app' | 'app';
}

async function install(base: string, names: string[] = []) {
  for (const name of names) {
    await mkdir(join(base, 'node_modules', name), { recursive: true });
    await writeFile(join(base, 'node_modules', name, 'package.json'), '{}');
  }
}

async function product(platforms: Platform[], options: Options = {}) {
  root = await mkdtemp(join(tmpdir(), 'ape-phone-peers-'));
  const app = join(root, ...(options.layout ?? 'apps/app').split('/'));
  await mkdir(app, { recursive: true });
  const shell = { '@buffcore/app-shell': '0.8.31' };
  const peers = Object.fromEntries(phonePeers.map((name) => [name, '*']));
  const manifest =
    options.listed === 'devDependencies'
      ? { dependencies: shell, devDependencies: peers }
      : { dependencies: options.listed ? { ...shell, ...peers } : shell };
  await Promise.all([
    writeFile(
      join(root, 'buffcore.config.ts'),
      options.config ?? `export default ${JSON.stringify({ platforms })};`,
    ),
    writeFile(join(root, 'package.json'), JSON.stringify({ packageManager: 'pnpm@9' })),
    writeFile(join(app, 'package.json'), JSON.stringify(manifest)),
    install(app, options.installed?.app),
    install(root, options.installed?.root),
  ]);
}

function check(env: Record<string, string>) {
  const result = spawnSync(process.execPath, [bin, 'check'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 110_000,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

it.each([
  ['android', 'en', en],
  ['ios', 'en', en],
  ['android', 'es-ES', es],
] as const)('ape check refuses missing peers for %s in %s', async (platform, locale, expected) => {
  await product(['web', platform]);
  expect(check({ LC_ALL: locale })).toEqual({ status: 1, stdout: '', stderr: expected });
});

it('ape check refuses with a computed platforms list, as the config evaluates', async () => {
  await product([], { config: "const p = ['web', 'android']; export default { platforms: p };" });
  expect(check({ LC_ALL: 'en' })).toEqual({ status: 1, stdout: '', stderr: en });
});

it('the words follow LC_ALL, then LANG, like the studio commands', async () => {
  await product(['web', 'android']);
  const env = { LC_ALL: '', LC_MESSAGES: 'en', LANG: 'es_ES.UTF-8' };
  expect(check(env).stderr).toBe(es);
});

it('ape check is silent for a product with its peers, and for web only', async () => {
  await product(['web', 'ios', 'android'], { installed: { app: phonePeers } });
  expect(check({ LC_ALL: 'en' })).toEqual({ status: 0, stdout: '', stderr: '' });
  await rm(root, { recursive: true, force: true });
  await product(['web']);
  expect(check({ LC_ALL: 'en' })).toEqual({ status: 0, stdout: '', stderr: '' });
});

describe('a peer counts as installed when the app can resolve it', () => {
  const cases: [string, Options, string | undefined][] = [
    ['a dependency', { listed: 'dependencies', installed: { app: phonePeers } }, undefined],
    ['a devDependency', { listed: 'devDependencies', installed: { app: phonePeers } }, undefined],
    ['hoisted at the product root', { installed: { root: phonePeers } }, undefined],
    ['listed but not installed', { listed: 'dependencies' }, en],
    ['absent', {}, en],
    [
      'only one of the two',
      { listed: 'dependencies', installed: { app: ['expo-web-browser'] } },
      sentence('npx expo install react-native-webview'),
    ],
    ['absent in the app/ layout', { layout: 'app' }, sentence(add, 'app')],
    ['hoisted in the app/ layout', { layout: 'app', installed: { root: phonePeers } }, undefined],
  ];
  it.each(cases)('%s', async (_name, options, expected) => {
    vi.stubEnv('LC_ALL', 'en');
    await product(['web', 'android'], options);
    expect(phonePeerRefusal(root, ['android'])).toBe(expected);
  });

  it('is silent when the app does not use the app shell', async () => {
    await product(['web', 'android']);
    await writeFile(join(root, 'apps', 'app', 'package.json'), '{}');
    expect(phonePeerRefusal(root, ['android'])).toBeUndefined();
  });
});

it("the phone peers are app-shell's phone-only peers: a change to its peers needs a look here", async () => {
  const shell = join(import.meta.dirname, '../../app-shell/package.json');
  const { peerDependencies, peerDependenciesMeta } = JSON.parse(await readFile(shell, 'utf8'));
  // The other peers are on the web too, come with the product template, or belong to a feature
  // (push); only the two phone peers are imported from `.native` files alone.
  const others = [
    '@react-native-firebase/app',
    '@react-native-firebase/messaging',
    'expo',
    'expo-font',
    'expo-localization',
    'expo-secure-store',
    'react',
    'react-native',
    'react-native-get-random-values',
    'react-native-unistyles',
  ];
  expect(Object.keys(peerDependencies).sort()).toEqual([...others, ...phonePeers].sort());
  for (const name of phonePeers) expect(peerDependenciesMeta[name]?.optional).toBe(true);
});

it('a fresh product from the template passes the phone peers check for web, ios and android', async () => {
  vi.stubEnv('LC_ALL', 'en');
  const template = join(import.meta.dirname, '../templates/product');
  const text = await readFile(join(template, 'apps/app/package.json'), 'utf8');
  const manifest = JSON.parse(text.replaceAll('{{name}}', 'fresh')) as Record<string, object>;
  await product(['web', 'ios', 'android']);
  await writeFile(join(root, 'apps', 'app', 'package.json'), JSON.stringify(manifest));
  // What `pnpm install` leaves: one folder for each dependency the manifest lists.
  const listed = ['dependencies', 'devDependencies'].flatMap((key) =>
    Object.keys(manifest[key] ?? {}),
  );
  await install(join(root, 'apps', 'app'), listed);
  expect(listed).toEqual(expect.arrayContaining(phonePeers));
  expect(phonePeerRefusal(root, ['web', 'ios', 'android'])).toBeUndefined();
});

async function studio(locale = 'en') {
  vi.stubEnv('LC_ALL', locale);
  const token = 'phone-build-test';
  const run = vi.fn(() => true);
  server = createUiServer({
    token,
    product: 'Fixture',
    script: async () => '',
    runner: { cwd: root, run } as unknown as Runner,
    stack: {} as Stack,
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  });
  const port = await listenLocal(server, 0);
  const start = (platform: Platform) =>
    fetch(`http://127.0.0.1:${port}/api/run`, {
      method: 'POST',
      headers: { 'x-ape-token': token },
      body: JSON.stringify({ id: `build:${platform}` }),
    });
  return { run, start };
}

it.each([
  ['android', 'en', en],
  ['ios', 'es-ES', es],
] as const)(
  'Test devices refuses %s before starting the runner in %s',
  async (platform, locale, expected) => {
    await product(['web', platform]);
    const { run, start } = await studio(locale);
    const answer = await start(platform);
    expect(answer.status).toBe(409);
    expect(await answer.json()).toEqual({ error: expected });
    expect(run).not.toHaveBeenCalled();
  },
);

it.each([
  ['a computed platforms list', "const p = ['web', 'android']; export default { platforms: p };"],
  [
    'a spread platforms list',
    "const p = ['web']; export default { platforms: [...p, 'android'] };",
  ],
  ['only the other phone platform listed', "export default { platforms: ['web', 'ios'] };"],
])('Test devices refuses a build:android with %s', async (_name, config) => {
  await product([], { config });
  const { run, start } = await studio();
  const answer = await start('android');
  expect(answer.status).toBe(409);
  expect(await answer.json()).toEqual({ error: en });
  expect(run).not.toHaveBeenCalled();
});

it.each([
  { platform: 'android' as const, options: { installed: { app: phonePeers } } },
  {
    platform: 'android' as const,
    options: { listed: 'devDependencies', installed: { app: phonePeers } } as Options,
  },
  { platform: 'ios' as const, options: { installed: { root: phonePeers } } },
])('Test devices still starts a $platform build when the peers resolve', async (row) => {
  await product(['web', row.platform], row.options);
  const { run, start } = await studio();
  expect((await start(row.platform)).status).toBe(202);
  expect(run).toHaveBeenCalledWith(`build:${row.platform}`, {
    program: 'ape',
    args: ['build', row.platform, '--json'],
    json: true,
  });
});

it('a web run is not touched by the phone peers', async () => {
  await product(['web']);
  const { run, start } = await studio();
  expect((await start('web')).status).toBe(202);
  expect(run).toHaveBeenCalledOnce();
});
