import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
import { i18n } from './commands/i18n.ts';
import { en } from './commands/intl-locales.en.ts';
import { es } from './commands/intl-locales.es.ts';
import { generatedIntlLoaders, intlLocaleFiles, intlLocalesText } from './commands/intl-locales.ts';

const playgroundApp = fileURLToPath(new URL('../../../apps/playground/app', import.meta.url));
const generated = ['app', 'src', 'i18n', 'intl-locales.gen.ts'];
const cleanups: Array<() => Promise<void>> = [];
const previousExitCode = process.exitCode;

afterEach(async () => {
  process.exitCode = previousExitCode;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** A product with an app folder; the FormatJS packages are linked only when `packages` is set. */
async function product(platforms: string | undefined, packages: boolean) {
  const root = await mkdtemp(join(tmpdir(), 'ape-intl-platforms-'));
  const app = join(root, 'app');
  const modules = join(app, 'node_modules');
  await mkdir(join(app, 'src', 'i18n'), { recursive: true });
  await mkdir(join(root, 'src'));
  await writeFile(join(app, 'package.json'), '{}');
  const list = platforms ? `, platforms: [${platforms}]` : '';
  await writeFile(join(root, 'buffcore.config.ts'), `export default { locales: ['en']${list} };`);
  await writeFile(
    join(root, 'src', 'app.ts'),
    "import product from '../buffcore.config.ts'; export default { product, modules: [] };",
  );
  if (packages) await symlink(join(playgroundApp, 'node_modules'), modules, 'junction');
  cleanups.push(async () => {
    if (packages) await unlink(modules);
    await rm(root, { force: true, recursive: true });
  });
  return root;
}

const quiet = () => ({
  error: vi.spyOn(console, 'error').mockImplementation(() => {}),
  log: vi.spyOn(console, 'log').mockImplementation(() => {}),
});

it('passes ape i18n check for a web-only product with no generated file and no FormatJS packages', async () => {
  const root = await product("'web'", false);
  const { error } = quiet();
  await i18n('check', root);
  expect(process.exitCode).toBe(0);
  expect(error).not.toHaveBeenCalled();
  expect(existsSync(join(root, ...generated))).toBe(false);
  expect(await readFile(join(root, 'app', 'package.json'), 'utf8')).not.toContain('formatjs');
});

it('does not compare a stale file of a web-only product', async () => {
  const root = await product("'web'", false);
  await writeFile(join(root, ...generated), 'stale');
  const { error } = quiet();
  await i18n('check', root);
  expect(process.exitCode).toBe(0);
  expect(error).not.toHaveBeenCalled();
});

it('still fails ape i18n check for a native product without the generated file', async () => {
  const root = await product("'web', 'ios'", true);
  const { error } = quiet();
  await i18n('check', root);
  expect(process.exitCode).toBe(1);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('app/src/i18n/intl-locales.gen.ts'));
});

it('writes empty loaders for a web-only product, with no packages and one line saying so', async () => {
  const root = await product("'web'", false);
  const { log } = quiet();
  await intlLocaleFiles(root, ['en', 'es'], true, ['web']);
  const text = await readFile(join(root, ...generated), 'utf8');
  expect(text).toBe(generatedIntlLoaders(join(root, 'app'), ['en', 'es'], false));
  // Nothing to resolve: a product's tsc and bundler need none of the four packages.
  expect(text).not.toMatch(/import\(|@formatjs/);
  expect(text).toContain('export const intlLoaders: IntlLoaders = {};');
  expect(log).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalledWith(expect.stringContaining('No phone platform'));
});

it('generates native loaders for a phone product and a product that lists no platforms', async () => {
  const phone = await product("'web', 'android'", true);
  const bare = await product(undefined, true);
  const { log } = quiet();
  await intlLocaleFiles(phone, ['en'], true, ['web', 'android']);
  await intlLocaleFiles(bare, ['en'], true, undefined);
  for (const root of [phone, bare])
    expect(await readFile(join(root, ...generated), 'utf8')).toContain(
      'intl-pluralrules/locale-data/en.js',
    );
  expect(log).toHaveBeenCalledWith(expect.stringContaining('lists no platforms'));
  expect(log).toHaveBeenCalledTimes(3);
});

it('speaks the terminal language of the other commands: LANG=es is Spanish, anything else English', async () => {
  vi.stubEnv('LC_ALL', '');
  vi.stubEnv('LANG', 'es_ES.UTF-8');
  expect(intlLocalesText('intlLocales.stale', { file: 'f.ts' })).toBe(
    'Falta f.ts o está desactualizado. Ejecuta pnpm ape i18n generate.',
  );
  vi.stubEnv('LANG', 'en_US.UTF-8');
  expect(intlLocalesText('intlLocales.stale', { file: 'f.ts' })).toBe(
    'f.ts is missing or stale. Run pnpm ape i18n generate.',
  );
  vi.stubEnv('LC_ALL', 'es');
  expect(intlLocalesText('intlLocales.generate')).toBe(es['intlLocales.generate']);
  expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
});

it('reports a stale file of a native product in Spanish under LANG=es', async () => {
  vi.stubEnv('LC_ALL', '');
  vi.stubEnv('LANG', 'es');
  const root = await product("'web', 'ios'", true);
  await writeFile(join(root, ...generated), 'stale');
  const { error } = quiet();
  await i18n('check', root);
  expect(process.exitCode).toBe(1);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('está desactualizado'));
});
