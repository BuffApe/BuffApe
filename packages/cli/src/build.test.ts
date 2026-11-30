// `ape build`: a product in a temporary git repository, with a fake runner standing in for pnpm,
// Expo, Vite, git archive, Docker and Expo's eas.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { JobInput, JobView } from '@buffcore/build-agent';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANDROID_IMAGE,
  androidFailure,
  androidScript,
  STEP_EXIT,
  VOLUMES,
} from './commands/build/android.ts';
import { addBuildCommand, type BuildDeps, build, sayResult } from './commands/build/index.ts';
import { buildUrls } from './commands/build/ios.ts';
import { type RunOptions, shell } from './commands/build/runner.ts';
import { VIEWER_MARKER } from './commands/build/web.ts';
import { printJson } from './commands/json.ts';

let root = '';
const calls: { command: string; options: RunOptions; script?: string }[] = [];
/** What the fake tools do: a command matching a key exits with its code; outputs are written. */
let fails: Record<string, number> = {};
let page = 'the console';
/** The JavaScript a fake `expo export` writes. */
let bundle = 'console.log("the app")';
let easOut = '';

const run: BuildDeps['run'] = (command, options) => {
  const call: (typeof calls)[number] = { command, options };
  calls.push(call);
  const failing = Object.entries(fails).find(([key]) => command.includes(key));
  if (failing) return { code: failing[1], stdout: '' };
  const out = command.match(/--(?:output-dir|outDir) "([^"]+)"/)?.[1];
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'index.html'), command.includes('vite') ? page : 'the app');
    if (command.includes('expo export')) writeFileSync(join(out, 'entry.js'), bundle);
  }
  if (command.startsWith('docker run')) {
    const mount = (to: string) => command.match(new RegExp(`-v "([^"]+):${to}"`))?.[1] as string;
    call.script = readFileSync(join(mount('/ape:ro'), 'build.sh'), 'utf8');
    mkdirSync(mount('/out'), { recursive: true });
    writeFileSync(join(mount('/out'), 'product.apk'), 'apk');
  }
  return { code: 0, stdout: command.startsWith('eas build') ? easOut : '' };
};

const git = (...args: string[]) =>
  execFileSync(
    'git',
    ['-c', 'core.autocrlf=false', '-c', 'user.name=T', '-c', 'user.email=t@example.test', ...args],
    {
      cwd: root,
      encoding: 'utf8',
    },
  ).trim();
const head = () => git('rev-parse', '--short', 'HEAD');
/** The last call that starts so. */
const last = (start: string) => calls.findLast((call) => call.command.startsWith(start));
const json = (path: string, value: unknown) => writeFile(join(root, path), JSON.stringify(value));
const PLATFORMS = "'web', 'ios', 'android'";
const productConfig = (platforms: string) =>
  `export default { name: 'product', buffcore: '0.8.0', platforms: [${platforms}], locales: ['en'], features: [] };
`;
/** The app's store IDs: one for both phone platforms. */
const appJson = (id: string) =>
  json('apps/app/app.json', { expo: { ios: { bundleIdentifier: id }, android: { package: id } } });

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'ape-build-'));
  calls.length = 0;
  fails = {};
  page = 'the console';
  bundle = 'console.log("the app")';
  easOut = '';
  for (const dir of ['apps/app', 'apps/admin']) await mkdir(join(root, dir), { recursive: true });
  await json('package.json', { name: '@acme/product', packageManager: 'pnpm@9.15.4' });
  await json('apps/app/package.json', { name: 'product-app' });
  await writeFile(join(root, 'buffcore.config.ts'), productConfig(PLATFORMS));
  await appJson('com.acme.product');
  await json('apps/admin/package.json', { name: 'product-admin' });
  await writeFile(join(root, 'pnpm-lock.yaml'), '');
  await writeFile(join(root, '.gitignore'), 'dist/\n.env\n');
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'product');
});
afterEach(async () => {
  for (const name of ['APE_API_URL', 'APE_APP_URL', 'APE_ANDROID_KEYSTORE', 'EXPO_TOKEN'])
    delete process.env[name];
  for (const name of ['APE_ANDROID_KEYSTORE_PASSWORD', 'APE_ANDROID_KEY_ALIAS'])
    delete process.env[name];
  delete process.env.APE_ANDROID_KEY_PASSWORD;
  for (const name of ['APE_IOS_BUILDER', 'APE_IOS_BUILDER_URL', 'APE_IOS_BUILDER_TOKEN'])
    delete process.env[name];
  await rm(root, { recursive: true, force: true });
});

/** What `--json` printed, and the exit code. */
const printed = (work: () => Promise<{ ok: boolean }>) => printedBy(() => printJson(work));

/** What a command printed on stdout, as JSON, and the exit code. */
async function printedBy(command: () => Promise<unknown>) {
  const written: string[] = [];
  const write = vi
    .spyOn(process.stdout, 'write')
    .mockImplementation((chunk: string | Uint8Array) => written.push(String(chunk)) > 0);
  try {
    await command();
  } finally {
    write.mockRestore();
  }
  const code = Number(process.exitCode ?? 0);
  process.exitCode = undefined;
  return { out: JSON.parse(written.join('')), code };
}

describe('ape build web', () => {
  it('builds the app and the console for production into the commit’s folder', async () => {
    await writeFile(join(root, '.env'), 'APE_API_URL=https://api.example.test\n');
    const result = await build(undefined, {}, { root, run });
    const folder = `dist/build-${head()}`;
    expect(result).toEqual({
      ok: true,
      platform: 'web',
      commit: head(),
      changed: false,
      folder,
      outputs: [`${folder}/web/app`, `${folder}/web/admin`],
      durationMs: expect.any(Number),
    });
    const [app, admin] = calls;
    expect(app?.command).toMatch(/^pnpm exec expo export --platform web --output-dir /);
    expect(app?.command).not.toContain('--dev');
    expect(app?.options).toMatchObject({
      cwd: join(root, 'apps', 'app'),
      env: { NODE_ENV: 'production', EXPO_PUBLIC_API_URL: 'https://api.example.test' },
    });
    expect(admin?.command).toMatch(/^pnpm exec vite build --outDir .* --emptyOutDir$/);
    expect(admin?.options.env).toEqual({
      NODE_ENV: 'production',
      VITE_APE_RELEASE: head(),
      VITE_API_URL: 'https://api.example.test',
    });
    expect(existsSync(join(root, folder, 'web', 'admin', 'index.html'))).toBe(true);
    expect(sayResult(result)).toContain(`${folder}/web/admin`);
  });

  it('names a build of uncommitted changes apart from the commit’s', async () => {
    await writeFile(join(root, 'apps', 'app', 'new.ts'), '');
    const result = await build('web', {}, { root, run });
    expect(result).toMatchObject({ changed: true, folder: `dist/build-${head()}-changed` });
  });

  it('fails (exit 1) when a build fails or the prototype viewer is in it', async () => {
    fails = { 'expo export': 1 };
    const failed = await printed(() => build('web', {}, { root, run }));
    expect(failed.code).toBe(1);
    expect(failed.out).toMatchObject({ ok: false, outputs: [], error: /web export failed/ });

    fails = {};
    page = `<div class="${VIEWER_MARKER}">`;
    const viewer = await build('web', {}, { root, run });
    expect(viewer).toMatchObject({ ok: false, error: /prototype viewer is in/ });
    expect(sayResult(viewer)).toMatch(/failed: The prototype viewer/);
  });

  it('builds a new product before its first commit, apart from any commit’s', async () => {
    await rm(join(root, '.git'), { recursive: true, force: true });
    const result = await build('web', {}, { root, run });
    expect(result).toMatchObject({ ok: true, commit: null, changed: true });
    expect(result.folder).toBe('dist/build-uncommitted');
    expect(calls.at(-1)?.options.env).not.toHaveProperty('VITE_APE_RELEASE');
    expect(sayResult(result)).toContain('the files here (no commit yet)');
    await expect(build('android', {}, { root, run })).rejects.toThrow(/commit first/);
  });

  it('refuses (exit 2) an unknown platform and --local off iOS', async () => {
    const unknown = await printed(() => build('windows', {}, { root, run }));
    expect(unknown).toEqual({
      code: 2,
      out: { ok: false, error: expect.stringMatching(/no "windows" build/) },
    });
    await expect(build('web', { local: true }, { root, run })).rejects.toThrow(/ios only/);
  });
});

describe('a product linked to BuffCore’s source', () => {
  it('refuses native builds at once (exit 2), the web build still runs', async () => {
    await json('package.json', {
      name: '@acme/product',
      pnpm: { overrides: { '@buffcore/app-shell': 'link:../BuffCore/packages/app-shell' } },
    });
    for (const platform of ['android', 'ios']) {
      const { code, out } = await printed(() => build(platform, {}, { root, run }));
      expect(code).toBe(2);
      expect(out.error).toMatch(/linked to BuffCore's source.*ape unlink.*registry/);
    }
    expect(calls).toEqual([]);
    expect((await build('web', {}, { root, run })).ok).toBe(true);
  });
});

describe('ape build android', () => {
  it('refuses (exit 2) when Docker isn’t running', async () => {
    fails = { 'docker info': 1 };
    const { code, out } = await printed(() => build('android', {}, { root, run }));
    expect(code).toBe(2);
    expect(out.error).toMatch(/^Docker isn't running/);
    expect(calls.map((c) => c.command)).toEqual(['docker info --format "{{.ServerVersion}}"']);
  });

  it('builds the commit in Docker: the pinned image, the named volumes, a test-signed APK', async () => {
    const result = await build('android', {}, { root, run });
    const folder = `dist/build-${head()}`;
    expect(result).toMatchObject({ ok: true, outputs: [`${folder}/android/product.apk`] });
    const [, bundled, archive, docker] = calls;
    // First its JavaScript, bundled as the build bundles it but in plain JavaScript, checked.
    expect(bundled?.command).toMatch(
      /^pnpm exec expo export --platform android --no-bytecode --output-dir ".*android[\\/]bundle"$/,
    );
    expect(bundled?.options).toMatchObject({ cwd: join(root, 'apps', 'app') });
    expect(archive?.command).toMatch(/^git archive --format=tar -o ".*src\.tar" HEAD -- \. /);
    expect(archive?.command).toContain('prototype/snapshots');
    expect(ANDROID_IMAGE).toMatch(/@sha256:[0-9a-f]{64}$/);
    expect(docker?.command).toContain(ANDROID_IMAGE);
    for (const volume of Object.values(VOLUMES)) expect(docker?.command).toContain(`-v ${volume}:`);
    expect(docker?.command).toContain('-v ape-pnpm-android-v2:/pnpm');
    expect(docker?.command).not.toContain('-v ape-pnpm:/pnpm');
    expect(docker?.command).not.toContain('keystore');
    expect(docker?.script).toContain('pnpm install --frozen-lockfile');
    expect(docker?.script).toContain('--filter "product-app..." --filter "@acme/product"');
    expect(docker?.script).toContain('cd apps/app\n');
    expect(docker?.script).toContain('expo prebuild --platform android');
    expect(docker?.script).toContain('./gradlew assembleRelease');
    expect(docker?.script).not.toContain('signing');
  });

  it('bakes the API address in, as the web build does', async () => {
    const was = process.env.APE_API_URL;
    process.env.APE_API_URL = 'https://api.example.test';
    try {
      await build('android', {}, { root, run });
    } finally {
      if (was === undefined) delete process.env.APE_API_URL;
      else process.env.APE_API_URL = was;
    }
    expect(last('docker run')?.command).toContain(
      '-e EXPO_PUBLIC_API_URL="https://api.example.test"',
    );
    expect(last('pnpm exec expo export')?.options.env).toMatchObject({
      EXPO_PUBLIC_API_URL: 'https://api.example.test',
    });
  });

  it('signs with the product’s keystore, its secrets passed by name only', async () => {
    await writeFile(join(root, 'release.keystore'), 'key');
    process.env.APE_ANDROID_KEYSTORE = 'release.keystore';
    await expect(build('android', {}, { root, run })).rejects.toThrow(
      /APE_ANDROID_KEYSTORE_PASSWORD, APE_ANDROID_KEY_ALIAS, APE_ANDROID_KEY_PASSWORD/,
    );
    process.env.APE_ANDROID_KEYSTORE_PASSWORD = 'secret-1';
    process.env.APE_ANDROID_KEY_ALIAS = 'upload';
    process.env.APE_ANDROID_KEY_PASSWORD = 'secret-2';
    await build('android', {}, { root, run });
    const docker = calls.find((c) => c.command.startsWith('docker run'));
    expect(docker?.command).toContain(':/keystore/release.keystore:ro"');
    expect(docker?.command).toContain('-e APE_ANDROID_KEY_PASSWORD');
    expect(docker?.command).not.toMatch(/secret-/);
    expect(docker?.script).toContain(
      'android.injected.signing.store.file=/keystore/release.keystore',
    );

    process.env.APE_ANDROID_KEYSTORE = 'missing.keystore';
    await expect(build('android', {}, { root, run })).rejects.toThrow(/doesn't exist/);
  });

  it('fails (exit 1) naming what failed: pnpm, Expo, Gradle or Docker itself', async () => {
    const failed = async (code: number) => {
      fails = { 'docker run': code };
      const result = await build('android', {}, { root, run });
      expect(result).toMatchObject({ ok: false, outputs: [] });
      return (result as { error: string }).error;
    };
    expect(await failed(STEP_EXIT.pnpm)).toMatch(/see what pnpm said above/);
    expect(await failed(STEP_EXIT.expo)).toMatch(/see what Expo said above/);
    expect(await failed(STEP_EXIT.gradle)).toMatch(/^Gradle failed in Docker/);
    expect(await failed(125)).toMatch(/^Docker stopped the Android build \(exit code 125\)/);
    expect(androidFailure(null)).toMatch(/longer than 90 minutes/);
    // Each step exits with its own code, so the failure says which.
    const plan = { pnpm: '9.15.4', appDir: 'app', appPackage: 'a', productPackage: 'p' };
    const script = androidScript({ ...plan, apk: 'p.apk', keystore: false });
    expect(script).toMatch(/pnpm install .* \|\| exit 81\n/);
    expect(script).toMatch(/expo prebuild .* \|\| exit 82\n/);
    expect(script).toMatch(/gradlew .* \|\| exit 83\n/);
  });

  it('writes a script that copies the APK out for its owner', () => {
    const script = androidScript({
      pnpm: '9.15.4',
      appDir: 'app',
      appPackage: 'p-app',
      productPackage: 'p',
      apk: 'p.apk',
      keystore: false,
    });
    expect(script).toContain('npm install --global --no-fund --no-audit pnpm@9.15.4');
    expect(script).toContain('cp app/build/outputs/apk/release/app-release.apk /out/p.apk');
  });

  it('recovers only the locked Android store and leaves a legacy installer’s files alone', async ({
    skip,
  }) => {
    const local =
      process.platform !== 'win32' &&
      spawnSync('sh', ['-c', 'command -v flock'], { stdio: 'ignore' }).status === 0;
    if (
      !local &&
      spawnSync('docker', ['image', 'inspect', ANDROID_IMAGE], { stdio: 'ignore', timeout: 5000 })
        .status !== 0
    )
      return skip('Needs flock or the cached Android builder image');

    const folder = join(root, 'android-fixture');
    const android = 'src/app/android';
    const release = `${android}/app/build/outputs/apk/release`;
    for (const dir of ['bin', VOLUMES.pnpm, 'ape-pnpm/store', 'out', release])
      await mkdir(join(folder, dir), { recursive: true });
    const script = androidScript({
      pnpm: '9.15.4',
      appDir: 'app',
      appPackage: 'notes-app',
      productPackage: 'notes',
      apk: 'notes.apk',
      keystore: false,
    }).replace(
      /\/(ape|src|pnpm|out)(?=\/|\s|$)/g,
      (_, path) => `"$FIXTURE"/${path === 'pnpm' ? VOLUMES.pnpm : path}`,
    );
    await writeFile(join(folder, 'build.sh'), script);
    await writeFile(join(folder, `${release}/app-release.apk`), 'apk');
    await writeFile(join(folder, 'bin/tar'), '#!/bin/sh\nexit 0\n');
    await writeFile(join(folder, `${android}/gradlew`), '#!/bin/sh\nexit 0\n');
    await writeFile(
      join(folder, 'bin/npm'),
      `#!/bin/sh
if [ "$MODE" = concurrent ]; then touch "$FIXTURE/queued"; fi
`,
    );
    await writeFile(
      join(folder, 'bin/pnpm'),
      `#!/bin/sh
set -eu
if [ "$1" != install ]; then exit 0; fi
test "$3" = --store-dir
store=$4
mkdir -p "$store"
case "$MODE" in
  interrupted) touch "$store/damaged"; kill -KILL "$PPID";;
  failed) touch "$store/damaged"; exit 42;;
  active)
    touch "$store/active"
    for i in $(seq 200); do
      if [ -e "$FIXTURE/release" ]; then break; fi
      sleep 0.02
    done
    test -f "$FIXTURE/release" && test -f "$store/active";;
  concurrent) touch "$FIXTURE/entered"; test -f "$store/active";;
  clean) test ! -e "$store/damaged"; touch "$store/cache";;
esac
`,
    );
    await writeFile(
      join(folder, 'check.sh'),
      `set -eu
export FIXTURE=$1 PATH="$1/bin:$PATH"
unset APE_OWNER
cd "$FIXTURE"
chmod +x bin/* ${android}/gradlew
volume=${VOLUMES.pnpm}
touch "$volume/sibling"
# An older build can still be writing here, with no lock.
touch ape-pnpm/.installing ape-pnpm/store/legacy-active
install() { MODE=$1 sh ./build.sh; }
waitFor() {
  for i in $(seq 200); do
    if [ -e "$1" ]; then return; fi
    sleep 0.02
  done
  return 1
}
code=0
install interrupted || code=$?
test "$code" -ne 0
test -f "$volume/store/damaged"
test -f "$volume/.installing"
install clean
test ! -e "$volume/.installing"
test ! -e "$volume/store/damaged"
test -f ape-pnpm/store/legacy-active
touch "$volume/store/keep"
install clean
test -f "$volume/store/keep"
code=0
install failed || code=$?
test "$code" = ${STEP_EXIT.pnpm}
test -f "$volume/.installing"
install clean
test ! -e "$volume/store/keep"
test -f "$volume/sibling"

trap 'touch "$FIXTURE/release"' EXIT
install active &
active=$!
waitFor "$volume/store/active"
install concurrent &
concurrent=$!
waitFor queued
if flock -n "$volume/.install.lock" true; then exit 1; fi
test ! -e entered
test -f "$volume/store/active"
touch release
wait "$active"
wait "$concurrent"
test -f entered
test -f "$volume/store/cache"
test -f out/notes.apk
test ! -e "$volume/.installing"
`,
    );
    const options = { encoding: 'utf8' as const, timeout: 45_000 };
    if (local) execFileSync('sh', [join(folder, 'check.sh'), folder], options);
    else
      execFileSync(
        'docker',
        [
          'run',
          '--pull',
          'never',
          '--rm',
          '--network',
          'none',
          '--platform',
          'linux/amd64',
          '--mount',
          `type=bind,source=${folder},target=/fixture`,
          ANDROID_IMAGE,
          'sh',
          '/fixture/check.sh',
          '/fixture',
        ],
        options,
      );
  }, 120_000);
});

describe('ape build ios', () => {
  const expo = { builder: 'expo' };

  it('builds on BuffApe’s cloud by default, which refuses until it opens (exit 2)', async () => {
    const refused = await printed(() => build('ios', {}, { root, run }));
    expect(refused.code).toBe(2);
    expect(refused.out.error).toMatch(/aren't open yet.*--builder expo.*--builder mac/);
    process.env.APE_IOS_BUILDER = 'nowhere';
    await expect(build('ios', {}, { root, run })).rejects.toThrow(/no "nowhere" builder/);
    process.env.APE_IOS_BUILDER = 'expo';
    await expect(build('ios', { simulator: true }, { root, run })).rejects.toThrow(
      /--simulator is for --builder mac/,
    );
    await expect(build('ios', { local: true, builder: 'mac' }, { root, run })).rejects.toThrow(
      /goes with --builder expo/,
    );
    await expect(build('web', { builder: 'mac' }, { root, run })).rejects.toThrow(/ios only/);
    expect(calls).toEqual([]);
  });

  it('refuses a Mac build off a Mac, and without eas or a login (exit 2)', async () => {
    const mac = await printed(() =>
      build('ios', { local: true }, { root, run, platform: 'win32' }),
    );
    expect(mac).toEqual({
      code: 2,
      out: { ok: false, error: expect.stringMatching(/needs a Mac/) },
    });

    process.env.APE_IOS_BUILDER = 'expo';
    fails = { 'eas --version': 1 };
    await expect(build('ios', {}, { root, run })).rejects.toThrow(/npm install --global eas-cli/);
    fails = { 'eas whoami': 1 };
    await expect(build('ios', expo, { root, run })).rejects.toThrow(/aren't signed in to Expo/);
    expect(calls.some((c) => c.command.startsWith('eas build'))).toBe(false);
  });

  it('builds on Expo’s service with the person’s login, answering the build’s link', async () => {
    easOut = JSON.stringify([{ artifacts: { buildUrl: 'https://expo.dev/artifacts/1.ipa' } }]);
    const result = await build('ios', { ...expo, json: true }, { root, run });
    expect(result).toMatchObject({ ok: true, outputs: ['https://expo.dev/artifacts/1.ipa'] });
    const eas = last('eas build');
    expect(eas?.command).toBe('eas build --platform ios --wait --non-interactive --json');
    expect(eas?.options).toMatchObject({ cwd: join(root, 'apps', 'app'), capture: true });

    process.env.EXPO_TOKEN = 'token';
    fails = { 'eas whoami': 1 };
    easOut = '';
    const words = await build('ios', expo, { root, run });
    expect(last('eas build')?.options.interactive).toBe(true);
    expect(calls.at(-2)?.command).toMatch(/^pnpm exec expo export --platform ios --no-bytecode /);
    expect(sayResult(words)).toContain("Expo's build service gave its link above");
  });

  it('builds on this Mac with --local, and fails (exit 1) when eas does', async () => {
    process.env.APE_IOS_BUILDER = 'mac';
    const result = await build('ios', { local: true }, { root, run, platform: 'darwin' });
    expect(last('eas build')?.command).toMatch(/--local --output ".*product\.ipa"$/);
    expect(result.outputs).toEqual([`dist/build-${head()}/ios/product.ipa`]);
    fails = { 'eas build': 1 };
    expect(await build('ios', expo, { root, run })).toMatchObject({
      ok: false,
      error: /iOS build failed/,
    });
  });

  describe('on a Mac running the build agent', () => {
    const sent: { archive: string; params: JobInput; out: string }[] = [];
    let job: Partial<JobView> = {};
    const agent: BuildDeps['agent'] = async (address, archive, params, options) => {
      expect(address).toEqual({ url: 'http://mac.test:4590', token: 'mac-token' });
      expect(existsSync(dirname(archive))).toBe(true);
      sent.push({ archive, params, out: options.out });
      options.write('the Mac’s log\n');
      const files = job.state === 'succeeded' ? [join(options.out, 'Playground.app.zip')] : [];
      return { job: job as JobView, files };
    };
    const mac = { builder: 'mac', simulator: true };
    beforeEach(() => {
      sent.length = 0;
      job = { state: 'succeeded' };
      process.env.APE_IOS_BUILDER_URL = 'http://mac.test:4590';
      process.env.APE_IOS_BUILDER_TOKEN = 'mac-token';
    });

    it('sends the commit and the app’s folder, and downloads the build', async () => {
      await writeFile(join(root, '.env'), 'APE_API_URL=http://192.0.2.10:3000\n');
      const said: unknown[] = [];
      const stderr = vi
        .spyOn(process.stderr, 'write')
        .mockImplementation((chunk) => said.push(chunk) > 0);
      const result = await build('ios', mac, { root, run, agent }).finally(() =>
        stderr.mockRestore(),
      );
      const folder = `dist/build-${head()}`;
      expect(result).toMatchObject({ ok: true, outputs: [`${folder}/ios/Playground.app.zip`] });
      expect(last('git archive')?.command).toMatch(
        /^git archive --format=tar -o ".*src\.tar" HEAD -- \. /,
      );
      expect(sent[0]?.params).toEqual({
        engine: 'simulator',
        app: 'apps/app',
        env: { EXPO_PUBLIC_API_URL: 'http://192.0.2.10:3000' },
        commit: head(),
      });
      expect(sent[0]?.out).toBe(join(root, folder, 'ios'));
      expect(said).toEqual(['the Mac’s log\n']);
      expect(existsSync(dirname(sent[0]?.archive ?? ''))).toBe(false);

      process.env.APE_IOS_BUILDER = 'mac';
      delete process.env.APE_API_URL;
      await rm(join(root, '.env'));
      await build('ios', {}, { root, run, agent });
      expect(sent[1]?.params).toMatchObject({ engine: 'eas-local', env: {} });
    });

    it('fails (exit 1) with the Mac’s reason, and refuses (exit 2) without its address', async () => {
      job = { state: 'failed', summary: 'xcodebuild failed with exit code 65.' };
      const failed = await printed(() => build('ios', mac, { root, run, agent }));
      expect(failed.code).toBe(1);
      expect(failed.out.error).toBe(
        'The iOS build failed on the Mac: xcodebuild failed with exit code 65. See its log above.',
      );
      fails = { 'git archive': 128 };
      expect(await build('ios', mac, { root, run, agent })).toMatchObject({ error: /git archive/ });

      delete process.env.APE_IOS_BUILDER_TOKEN;
      const refused = await printed(() => build('ios', mac, { root, run, agent }));
      expect(refused).toMatchObject({
        code: 2,
        out: { error: /APE_IOS_BUILDER_URL and APE_IOS_BUILDER_TOKEN/ },
      });
      expect(sent).toHaveLength(1);
    });
  });

  it('reads the links from eas build --json, and nothing from words', () => {
    expect(buildUrls('{"artifacts":{"buildUrl":"https://x.test/a"}}')).toEqual([
      'https://x.test/a',
    ]);
    expect(buildUrls('[{"artifacts":{}}]')).toEqual([]);
    expect(buildUrls('not json')).toEqual([]);
  });
});

describe('the secret scan of a build', () => {
  /** Samples are put together from parts, so this file does not trip the check it tests. */
  const s = (...parts: string[]) => parts.join('');
  const liveKey = s('sk_', 'live_', '4eC39HqLyjWDarjtT1zdp7dc');
  afterEach(() => delete process.env.EXPO_PUBLIC_STRIPE_KEY);

  it('fails a web build whose JavaScript holds a live key, naming the file and the rule only', async () => {
    bundle = s('const pay = "', liveKey, '";');
    const result = await build('web', {}, { root, run });
    expect(result).toMatchObject({ ok: false, outputs: [expect.any(String), expect.any(String)] });
    expect(result.error).toContain(`dist/build-${head()}/web/app/entry.js: Stripe live key`);
    expect(result.error).toContain('secrets-allow.txt');
    expect(result.error).not.toContain(liveKey.slice(8));
  });

  it('fails on a live key an EXPO_PUBLIC_ setting put in the app, as on any other', async () => {
    process.env.EXPO_PUBLIC_STRIPE_KEY = liveKey;
    bundle = `const key = "${process.env.EXPO_PUBLIC_STRIPE_KEY}";`; // what Expo inlines
    expect(await build('web', {}, { root, run })).toMatchObject({
      ok: false,
      error: /web\/app\/entry\.js: Stripe live key/,
    });
  });

  it('passes an address, publishable keys, the Turnstile site key and the allowlist', async () => {
    await writeFile(
      join(root, 'secrets-allow.txt'),
      `# A fake for the payment tests.\n${liveKey}\n`,
    );
    bundle = [
      'https://api.acme.com/v1',
      s('pk_', 'live_', '51H8x2eC39HqLyjWDarjtT1zdp7dc'),
      '0x4AAAAAAADnPIDROrmt1Wwj',
      liveKey,
    ].join(' ');
    expect(await build('web', {}, { root, run })).toMatchObject({ ok: true });
  });

  it('reads a phone build’s JavaScript first, so a leak stops it before it starts', async () => {
    bundle = s('-----BEGIN ', 'PRIVATE KEY-----');
    const android = await build('android', {}, { root, run });
    const folder = `dist/build-${head()}`;
    expect(android).toMatchObject({ ok: false, outputs: [] });
    expect(android.error).toContain(`${folder}/android/bundle/entry.js: private key block`);
    expect(calls.some((c) => /^(git archive|docker run)/.test(c.command))).toBe(false);

    process.env.APE_IOS_BUILDER = 'expo';
    calls.length = 0;
    expect(await build('ios', {}, { root, run })).toMatchObject({
      error: /ios\/bundle\/entry\.js/,
    });
    expect(calls.some((c) => c.command.startsWith('eas build'))).toBe(false);

    fails = { 'expo export': 1 };
    const ios = await build('ios', {}, { root, run });
    expect(ios).toMatchObject({ ok: false, error: /Bundling the app's JavaScript .* failed/ });
  });
});

describe('the command', () => {
  it('runs as ape build, in words or JSON, exit 2 when it can’t run', async () => {
    const { Command } = await import('commander');
    const program = new Command().exitOverride();
    addBuildCommand(program);
    const asJson = await printedBy(() =>
      program.parseAsync(['node', 'ape', 'build', 'windows', '--json']),
    );
    expect(asJson).toEqual({
      code: 2,
      out: { ok: false, error: expect.stringMatching(/no "windows"/) },
    });

    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await program.parseAsync(['node', 'ape', 'build', 'windows']);
      expect(error).toHaveBeenCalledWith(expect.stringMatching(/no "windows" build/));
      expect(process.exitCode).toBe(2);
    } finally {
      error.mockRestore();
      process.exitCode = undefined;
    }
  });

  it('runs the real tools through the shell, their output kept only when asked', () => {
    const said = shell('node -e "process.stdout.write(String(1 + 1))"', {
      cwd: root,
      capture: true,
    });
    expect(said).toEqual({ code: 0, stdout: '2' });
    expect(shell('node -e "process.exit(3)"', { cwd: root, env: { A: 'b' } }).code).toBe(3);
  });
});

describe('the platforms a phone build needs', () => {
  const expo = { builder: 'expo' };
  const fix = (platform: string) => new RegExp(`ape enable ${platform} --id <reverse.domain.id>`);

  it('refuses a platform the product does not list, naming the fix, before any tool runs', async () => {
    await writeFile(join(root, 'buffcore.config.ts'), productConfig("'web'"));
    for (const platform of ['ios', 'android']) {
      const { code, out } = await printed(() =>
        build(platform, platform === 'ios' ? expo : {}, { root, run }),
      );
      expect(code).toBe(2);
      expect(out.error).toMatch(new RegExp(`^${platform} is not in this product's platforms`));
      expect(out.error).toMatch(fix(platform));
    }
    expect(calls).toEqual([]);
    expect((await build('web', {}, { root, run })).ok).toBe(true);
  });

  it('refuses a store build of ios whose bundle ID is still the placeholder (exit 2)', async () => {
    await appJson('com.example.product');
    const { code, out } = await printed(() => build('ios', expo, { root, run }));
    expect(code).toBe(2);
    expect(out.error).toMatch(
      /^The iOS bundle ID is still com\.example\.product: a store ID cannot/,
    );
    expect(out.error).toMatch(fix('ios'));
    expect(calls).toEqual([]);
  });

  it('refuses a store build of android (a keystore is set) with the placeholder package', async () => {
    await appJson('com.example.product');
    process.env.APE_ANDROID_KEYSTORE = 'release.keystore';
    const { code, out } = await printed(() => build('android', {}, { root, run }));
    expect(code).toBe(2);
    expect(out.error).toMatch(/^The Android package name is still com\.example\.product/);
    expect(out.error).toMatch(fix('android'));
    expect(calls).toEqual([]);
  });

  it('refuses a store build when app.json has no ID at all', async () => {
    await json('apps/app/app.json', { expo: { name: 'product' } });
    await expect(build('ios', expo, { root, run })).rejects.toThrow(
      /not set in apps\/app\/app\.json/,
    );
  });

  it('lets the placeholder build as a test: a test-signed APK, a simulator build, the web', async () => {
    await appJson('com.example.product');
    expect((await build('android', {}, { root, run })).ok).toBe(true);
    expect((await build('web', {}, { root, run })).ok).toBe(true);
    process.env.APE_IOS_BUILDER_URL = 'http://mac.test:4590';
    process.env.APE_IOS_BUILDER_TOKEN = 'mac-token';
    const agent: BuildDeps['agent'] = async () => ({
      job: { state: 'failed', summary: 'no Mac here.' } as JobView,
      files: [],
    });
    const result = await build('ios', { builder: 'mac', simulator: true }, { root, run, agent });
    expect(result).toMatchObject({ ok: false, error: /failed on the Mac: no Mac here/ });
  });

  it('builds a store build once the ID is the product’s own', async () => {
    await appJson('com.acme.product');
    process.env.APE_ANDROID_KEYSTORE = 'release.keystore';
    await expect(build('android', {}, { root, run })).rejects.toThrow(/doesn't exist/);
    easOut = JSON.stringify([{ artifacts: { buildUrl: 'https://expo.dev/artifacts/1.ipa' } }]);
    expect((await build('ios', expo, { root, run })).ok).toBe(true);
  });
});
