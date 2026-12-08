import { mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { i18n } from './commands/i18n.ts';
import { generatedIntlLoaders, intlLocaleFiles } from './commands/intl-locales.ts';

const playgroundApp = fileURLToPath(new URL('../../../apps/playground/app', import.meta.url));
const templateApp = fileURLToPath(new URL('../templates/product/apps/app', import.meta.url));
const generatedFile = 'src/i18n/intl-locales.gen.ts';
const importsIn = (text: string) =>
  [...text.matchAll(/import\('@formatjs\/(intl-\w+)\/locale-data\/([^']+)\.js'\)/g)].map(
    ([, format, locale]) => `${format}/${locale}`,
  );

it('generates only the configured English and Spanish locale imports for all four APIs', () => {
  expect(importsIn(generatedIntlLoaders(playgroundApp, ['en', 'es']))).toEqual([
    'intl-displaynames/en',
    'intl-displaynames/es',
    'intl-listformat/en',
    'intl-listformat/es',
    'intl-pluralrules/en',
    'intl-pluralrules/es',
    'intl-relativetimeformat/en',
    'intl-relativetimeformat/es',
  ]);
});

it('uses the regional data when present and includes each applicable base fallback once', () => {
  expect(importsIn(generatedIntlLoaders(playgroundApp, ['en-US', 'es-MX', 'es', 'zh-TW']))).toEqual(
    [
      'intl-displaynames/en',
      'intl-displaynames/es-MX',
      'intl-displaynames/es',
      'intl-displaynames/zh-Hant',
      'intl-displaynames/zh',
      'intl-listformat/en',
      'intl-listformat/es-MX',
      'intl-listformat/es',
      'intl-listformat/zh-Hant',
      'intl-listformat/zh',
      'intl-pluralrules/en',
      'intl-pluralrules/es',
      'intl-pluralrules/zh',
      'intl-relativetimeformat/en',
      'intl-relativetimeformat/es-MX',
      'intl-relativetimeformat/es',
      'intl-relativetimeformat/zh-Hant',
      'intl-relativetimeformat/zh',
    ],
  );
});

it('names the unsupported locale instead of generating an English fallback for it', () => {
  expect(() => generatedIntlLoaders(playgroundApp, ['en', 'tlh'])).toThrow(/\btlh\b/);
});

it('keeps the product template (English only) and playground on the generated loaders and pins', async () => {
  const manifest = async (dir: string) =>
    JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')).dependencies;
  const i18nDir = fileURLToPath(new URL('../../i18n', import.meta.url));
  const pinned = await manifest(i18nDir);
  for (const [app, locales] of [
    [templateApp, ['en']],
    [playgroundApp, ['en', 'es']],
  ] as const) {
    const expected = generatedIntlLoaders(playgroundApp, locales);
    expect(await readFile(join(app, generatedFile), 'utf8')).toBe(expected);
    const dependencies = await manifest(app);
    for (const specifier of importsIn(expected)) {
      const pkg = `@formatjs/${specifier.split('/')[0]}`;
      expect(dependencies[pkg]).toBe(pinned[pkg]);
    }
  }
});

it('reports a stale file from ape i18n check and passes after regeneration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ape-intl-locales-'));
  const app = join(root, 'app');
  const file = join(app, generatedFile);
  const dependencies = join(app, 'node_modules');
  let linked = false;
  const previousExitCode = process.exitCode;
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    await mkdir(join(app, 'src', 'i18n'), { recursive: true });
    await mkdir(join(root, 'src'));
    await symlink(join(playgroundApp, 'node_modules'), dependencies, 'junction');
    linked = true;
    await writeFile(join(app, 'package.json'), '{}');
    await writeFile(join(root, 'buffcore.config.ts'), "export default { locales: ['en'] };");
    await writeFile(
      join(root, 'src', 'app.ts'),
      "import product from '../buffcore.config.ts'; export default { product, modules: [] };",
    );
    const stale = generatedIntlLoaders(app, ['en', 'es']);
    await writeFile(file, stale);

    await i18n('check', root);
    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('app/src/i18n/intl-locales.gen.ts'));
    expect(await readFile(file, 'utf8')).toBe(stale);

    await intlLocaleFiles(root, ['en'], true);
    await i18n('check', root);
    expect(process.exitCode).toBe(0);
    expect(error).toHaveBeenCalledTimes(1);
    expect(importsIn(await readFile(file, 'utf8')).every((path) => path.endsWith('/en'))).toBe(
      true,
    );
  } finally {
    process.exitCode = previousExitCode;
    error.mockRestore();
    log.mockRestore();
    if (linked) await unlink(dependencies);
    await rm(root, { force: true, recursive: true });
  }
});
