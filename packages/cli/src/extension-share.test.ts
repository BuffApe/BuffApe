import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { boundaryReaches } from './commands/check-boundaries.ts';
import { create } from './commands/create.ts';
import { newExtension, ShareRefused } from './commands/extension/new.ts';
import { pack } from './commands/extension/pack.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const require = createRequire(import.meta.url);
const bin = join(repo, 'packages/cli/bin/ape.mjs');
const dirs: string[] = [];
const links: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  for (const link of links.splice(0).reverse()) unlinkSync(link);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'ape-share-'));
  dirs.push(dir);
  return dir;
}
const put = (root: string, file: string, text: string) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};

/** A product's config as text; pack reads it without loading code. */
function product(catalog = true) {
  const root = folder();
  put(
    root,
    'buffcore.config.ts',
    `import { defineProduct } from '@buffcore/config';\nexport default defineProduct({\n  name: 'brightpaws',\n  buffcore: '0.8.48',\n${catalog ? "  catalog: { url: 'https://catalog.example.com/v1', key: 'ed25519:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },\n" : ''}  extensions: {\n    sms: { package: 'sms-extension', reads: ['content'], hosts: ['api.texts.example.com'] },\n  },\n});\n`,
  );
  put(
    root,
    'packages/sms/package.json',
    `${JSON.stringify({ name: 'sms-extension', version: '0.1.0', license: 'Apache-2.0', exports: { '.': './src/server.ts', './app': './src/app/index.ts' } }, null, 2)}\n`,
  );
  put(
    root,
    'packages/sms/src/server.ts',
    "export const key = 'sms'; // owner@example.com, 555-0123\n",
  );
  put(root, 'packages/sms/src/app/SmsView.tsx', 'export const SmsView = () => null;\n');
  put(root, 'packages/sms/node_modules/x/index.js', "const email = 'pat.lee@gmail.com';\n");
  return root;
}
const noChecks = async () => ({ ok: true, checks: [] });

describe('ape extension new', () => {
  // The generated package's tests use the dev stack (Postgres and Redis); `ape create --extension`'s
  // test runs them on the same template. Here: the files, boundaries and the package's typecheck.
  it('starts a build-to-share piece in packages/ that passes the extension checks', async () => {
    const dir = folder();
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await create('shop', { here: true });
    await expect(newExtension('Bad', dir)).rejects.toBeInstanceOf(ShareRefused);
    const made = await newExtension('demo', dir);
    expect(made).toMatchObject({ name: 'demo-extension', path: 'packages/demo' });
    await expect(newExtension('demo', dir)).rejects.toThrow('already exists');
    for (const file of [
      'README.md',
      'src/server.ts',
      'src/demo.test.ts',
      'src/migrations/0001-init.ts',
    ])
      expect(existsSync(join(dir, 'packages/demo', file)), file).toBe(true);
    const readme = readFileSync(join(dir, 'packages/demo/README.md'), 'utf8');
    expect(readme).toContain('an extension built to share');
    expect(readFileSync(join(dir, 'packages/demo/src/entity.ts'), 'utf8')).toContain("'demo_");
    // Neutral words: nothing in it names the product.
    expect((await pack('demo', {}, dir, noChecks)).ok).toBe(true);
    const template = JSON.parse(readFileSync(join(dir, 'packages/demo/package.json'), 'utf8'));
    for (const name of new Set([
      ...Object.keys(template.dependencies),
      ...Object.keys(template.devDependencies),
      '@types/node',
      'typescript',
      'vitest',
    ])) {
      const from = ['packages/feedback', 'packages/cli', '.']
        .map((pkg) => join(repo, pkg, 'node_modules', name))
        .find(existsSync);
      if (!from) throw new Error(`Missing workspace dependency: ${name}`);
      const to = join(dir, 'node_modules', name);
      mkdirSync(dirname(to), { recursive: true });
      symlinkSync(realpathSync(from), to, 'junction');
      links.push(to);
    }
    expect(await boundaryReaches(dir)).toEqual([]);
    const tsc = join(dirname(require.resolve('typescript/package.json')), 'bin/tsc');
    const types = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.json'], {
      cwd: join(dir, 'packages/demo'),
      encoding: 'utf8',
      timeout: 120_000,
    });
    expect(types.status, `${types.stdout}${types.stderr}`).toBe(0);
  }, 240_000);
});

describe('ape extension pack', () => {
  it('writes a bundle for a clean package: the package, the checks, the scan, what it touches', async () => {
    const root = product();
    const result = await pack('sms', {}, root, noChecks);
    expect(result).toMatchObject({ ok: true, path: '.ape/pack/sms' });
    const out = join(root, '.ape/pack/sms');
    const submission = JSON.parse(readFileSync(join(out, 'submission.json'), 'utf8'));
    expect(submission).toMatchObject({
      package: 'sms-extension',
      catalog: 'https://catalog.example.com/v1',
      license: 'Apache-2.0',
      touches: { reads: ['content'], hosts: ['api.texts.example.com'], places: [] },
      screens: ['src/app/SmsView.tsx'],
    });
    expect(existsSync(join(out, 'package/src/server.ts'))).toBe(true);
    expect(existsSync(join(out, 'package/node_modules'))).toBe(false);
    expect(JSON.parse(readFileSync(join(out, 'check-report.json'), 'utf8'))).toEqual({
      ok: true,
      checks: [],
    });
    expect(JSON.parse(readFileSync(join(out, 'scan.json'), 'utf8')).findings).toEqual([]);
  });

  it('refuses a secret, a real-looking email and phone, and the product name, listing each', async () => {
    const root = product();
    put(root, 'packages/sms/src/keys.ts', `export const key = 'sk_live_${'a'.repeat(24)}';\n`);
    put(
      root,
      'packages/sms/src/people.ts',
      "export const to = 'pat.lee@gmail.com';\nexport const call = '+1 415 867 5309';\n",
    );
    put(
      root,
      'packages/sms/src/locales/en.ts',
      "export const en = { 'sms.title': 'BrightPaws texts' };\n",
    );
    put(root, 'packages/sms/.env', 'X=1\n');
    const result = await pack('sms', {}, root, noChecks);
    expect(result.ok).toBe(false);
    const messages = result.ok ? [] : result.findings.map((f) => f.message);
    expect(messages).toEqual([
      '.env: a secret or data file, by its name',
      'src/keys.ts:1: a secret (Stripe live key)',
      'src/locales/en.ts:1: the product\'s own name, "brightpaws" (an extension\'s words name no product)',
      'src/people.ts:1: an email address that looks real (use example.com)',
      'src/people.ts:2: a phone number that looks real (use 555-0100 to 555-0199)',
    ]);
    expect(messages.join('\n')).not.toContain('pat.lee');
    expect(existsSync(join(root, '.ape/pack'))).toBe(false);
  });

  it('finds the name in any spelling, and phone numbers in their real shapes only', async () => {
    const root = product();
    const lines = [
      'const client = new BrightPawsClient();',
      'export const brightPawsApi = 1;',
      "const label = 'Bright Paws';",
      "const slug = 'bright-paws';",
      "const uk = '+44 7911 123456';",
      "const us = '4158675309';",
      "const mobile = '07911 123456';",
      // None of these is a phone number or the name.
      "const at = '2026-12-05 10:30'; const when = 1733400000; const v = '1.22.333';",
      "const fake = '555-0123'; const fakeUk = '07700 900123'; const paws = 'bright';",
    ];
    put(root, 'packages/sms/src/words.ts', `${lines.join('\n')}\n`);
    const result = await pack('sms', {}, root, noChecks);
    const found = result.ok ? [] : result.findings.map((f) => `${f.line}:${f.kind}`);
    expect(found).toEqual([
      '1:name',
      '2:name',
      '3:name',
      '4:name',
      '5:phone',
      '6:phone',
      '7:phone',
    ]);
  });

  it('ships text only: UTF-16 is decoded and scanned, an archive or other binary is refused', async () => {
    const root = product();
    const key = `sk_live_${'b'.repeat(24)}`;
    put(root, 'packages/sms/src/notes.txt', '');
    writeFileSync(
      join(root, 'packages/sms/src/notes.txt'),
      Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`key ${key}\r\n`, 'utf16le')]),
    );
    writeFileSync(join(root, 'packages/sms/fixtures.zip'), Buffer.from([0x50, 0x4b, 3, 4, 0, 0]));
    writeFileSync(join(root, 'packages/sms/blob.bin'), Buffer.from([0xc3, 0x28, 0x01]));
    // An image ships, its printable runs scanned.
    writeFileSync(
      join(root, 'packages/sms/icon.png'),
      Buffer.from(`\x89PNG\0\0${key}\0`, 'latin1'),
    );
    const result = await pack('sms', {}, root, noChecks);
    const found = result.ok ? [] : result.findings.map((f) => `${f.file}:${f.kind}`);
    expect(found).toEqual([
      'blob.bin:notText',
      'fixtures.zip:notText',
      'icon.png:secret',
      'src/notes.txt:secret',
    ]);
    expect(existsSync(join(root, '.ape/pack'))).toBe(false);
  });

  it('never ships .git, dotfiles, credentials, .envrc or key and certificate files', async () => {
    const root = product();
    for (const file of [
      '.git/config',
      '.git/objects/ab/cdef',
      '.envrc',
      '.npmrc',
      'config/.secrets.json',
      'credentials.json',
      'src/credentials-prod.json',
      'certs/server.crt',
      'certs/server.key',
      'release.keystore',
      'config/secrets.yaml',
      'config/secrets.yml',
      'secrets.json',
      'gcp/service-account-prod.json',
      'infra/main.tfstate',
      'kubeconfig',
      'deploy.ppk',
      'fonts/inter.woff2',
    ])
      put(root, `packages/sms/${file}`, 'x\n');
    put(root, 'packages/sms/.gitignore', 'dist\n');
    const result = await pack('sms', {}, root, noChecks);
    const found = result.ok ? [] : result.findings.map((f) => `${f.file}:${f.kind}`);
    expect(found).toEqual([
      '.envrc:secretFile',
      '.git/config:hidden',
      '.git/objects/ab/cdef:hidden',
      '.npmrc:secretFile',
      'certs/server.crt:secretFile',
      'certs/server.key:secretFile',
      'config/.secrets.json:hidden',
      'config/secrets.yaml:secretFile',
      'config/secrets.yml:secretFile',
      'credentials.json:secretFile',
      'deploy.ppk:secretFile',
      // woff2 is brotli-compressed: its text cannot be scanned, so it does not ship.
      'fonts/inter.woff2:notText',
      'gcp/service-account-prod.json:secretFile',
      'infra/main.tfstate:secretFile',
      'kubeconfig:secretFile',
      'release.keystore:secretFile',
      'secrets.json:secretFile',
      'src/credentials-prod.json:secretFile',
    ]);
    for (const file of found) rmSync(join(root, 'packages/sms', file.split(':')[0] as string));
    const clean = await pack('sms', {}, root, noChecks);
    expect(clean.ok).toBe(true);
    expect(existsSync(join(root, '.ape/pack/sms/package/.gitignore'))).toBe(true);
  });

  it('writes only inside .ape/pack/ and deletes nothing but its own bundle', async () => {
    const root = product();
    const outside = folder();
    put(outside, 'sms/keep.txt', 'mine\n');
    put(root, '.ape/pack/sms/notes.txt', 'mine\n');
    for (const out of ['packages', outside, '..', '.ape/pack/../../packages', 'C:/temp'])
      expect(await pack('sms', { out }, root, noChecks)).toMatchObject({ ok: false });
    // A folder pack did not write is not replaced either.
    expect(await pack('sms', {}, root, noChecks)).toMatchObject({
      ok: false,
      message: expect.stringContaining('.ape/pack/sms exists and is not a bundle'),
    });
    expect(readFileSync(join(root, 'packages/sms/src/server.ts'), 'utf8')).toContain('sms');
    expect(readFileSync(join(outside, 'sms/keep.txt'), 'utf8')).toBe('mine\n');
    expect(readFileSync(join(root, '.ape/pack/sms/notes.txt'), 'utf8')).toBe('mine\n');
    // Inside .ape/pack/, a bundle replaces only the bundle it wrote before.
    expect(await pack('sms', { out: '.ape/pack/review' }, root, noChecks)).toMatchObject({
      ok: true,
      path: '.ape/pack/review/sms',
    });
    expect((await pack('sms', { out: '.ape/pack/review' }, root, noChecks)).ok).toBe(true);
  });

  it('refuses a link or junction anywhere on the way to the bundle, .ape itself included', async () => {
    const root = product();
    const victim = folder();
    put(victim, 'sms/.ape-pack-bundle', '');
    put(victim, 'sms/keep.txt', 'mine\n');
    mkdirSync(join(root, '.ape/pack'), { recursive: true });
    symlinkSync(victim, join(root, '.ape/pack/j'), 'junction');
    links.push(join(root, '.ape/pack/j'));
    expect(await pack('sms', { out: '.ape/pack/j' }, root, noChecks)).toMatchObject({ ok: false });
    expect(readFileSync(join(victim, 'sms/keep.txt'), 'utf8')).toBe('mine\n');
    const other = product();
    symlinkSync(victim, join(other, '.ape'), 'junction');
    links.push(join(other, '.ape'));
    put(victim, 'pack/sms/.ape-pack-bundle', '');
    put(victim, 'pack/sms/keep.txt', 'mine\n');
    expect(await pack('sms', {}, other, noChecks)).toMatchObject({ ok: false });
    expect(readFileSync(join(victim, 'pack/sms/keep.txt'), 'utf8')).toBe('mine\n');
  });

  it('scans a 1 MB single line in well under a second', async () => {
    const root = product();
    const chunk = `${'a'.repeat(4000)}${'B'.repeat(4000)}x.y+z-`;
    const line = chunk.repeat(Math.ceil(1_000_000 / chunk.length));
    put(root, 'packages/sms/src/huge.svg', `<svg>${line}</svg>\n`);
    const started = performance.now();
    const result = await pack('sms', {}, root, noChecks);
    expect(result.ok).toBe(true);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('passes common code that only looks like a phone or an email, and reviewed values', async () => {
    const root = product();
    const lines = [
      'const max = 2147483647; const umax = 4294967295; const quoted = "2147483647";',
      '<path d="M 210 320 1240 L 300 400 Z" /> <path d="M210 320 1240" />',
      "const icon = 'logo@2x.png'; const big = 'icon@3x.webp';",
      'pnpm add x@1.2.3',
      '"packageManager": "pnpm@9.15.0"',
      "const support = 'help@vendor.io';",
    ];
    put(root, 'packages/sms/src/code.ts', `${lines.join('\n')}\n`);
    const before = await pack('sms', {}, root, noChecks);
    expect(before.ok ? [] : before.findings.map((f) => `${f.line}:${f.kind}`)).toEqual(['6:email']);
    // A value the product reviewed as public, in its secrets allow-list, passes.
    put(root, 'secrets-allow.txt', '# the vendor publishes this\nhelp@vendor.io\n');
    expect((await pack('sms', {}, root, noChecks)).ok).toBe(true);
  });

  it('does not start a key that is installed already or that Windows keeps', async () => {
    const root = product();
    await expect(newExtension('sms', root)).rejects.toThrow('installed already');
    await expect(newExtension('nul', root)).rejects.toThrow('Windows');
    expect(existsSync(join(root, 'packages/nul'))).toBe(false);
  });

  // The exact command, as a person runs it, with every way out of this computer made to fail.
  // It covers pack's own path: this fixture has no composition, so `ape check compatible` stops
  // before its extraction child, and that child starts with only PATH and SYSTEMROOT, not this
  // guard's NODE_OPTIONS. The check report records why it stopped.
  it('runs offline as `ape extension pack`, calling no network, in English and Spanish', () => {
    const root = product();
    const calls = join(root, 'network-calls.txt');
    const guard = join(folder(), 'no-network.mjs');
    writeFileSync(
      guard,
      `import fs from 'node:fs'; import net from 'node:net'; import dns from 'node:dns';
const record = (what) => { fs.appendFileSync(${JSON.stringify(calls)}, what + '\\n'); throw new Error('network: ' + what); };
// A local pipe (tsx's own) stays on this computer; a host and port would leave it.
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const to = Array.isArray(args[0]) ? args[0][0] : args[0];
  return typeof to === 'object' && to && 'path' in to ? connect.apply(this, args) : record('socket');
};
dns.lookup = () => record('dns'); dns.promises.lookup = async () => record('dns');
globalThis.fetch = async () => record('fetch');\n`,
    );
    const run = (lang: string) =>
      spawnSync(process.execPath, [bin, 'extension', 'pack', 'sms'], {
        cwd: root,
        encoding: 'utf8',
        timeout: 180_000,
        env: { ...process.env, LANG: lang, NODE_OPTIONS: `--import=${pathToFileURL(guard).href}` },
      });
    const clean = run('en_US.UTF-8');
    expect(clean.status, clean.stderr).toBe(0);
    expect(clean.stdout).toContain(
      'Bundle written to .ape/pack/sms, for https://catalog.example.com/v1',
    );
    expect(clean.stdout).toContain(
      'It can touch: reads content; hosts api.texts.example.com; places none',
    );
    expect(clean.stdout).toContain('Licence: Apache-2.0');
    expect(existsSync(join(root, '.ape/pack/sms/check-report.json'))).toBe(true);
    put(root, 'packages/sms/src/people.ts', "export const to = 'pat.lee@gmail.com';\n");
    const refused = run('es_ES.UTF-8');
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain('No empaquetada: 1 hallazgo');
    expect(refused.stderr).toContain('src/people.ts:1: una dirección de correo que parece real');
    expect(existsSync(calls) ? readFileSync(calls, 'utf8') : '').toBe('');
  }, 240_000);
});
