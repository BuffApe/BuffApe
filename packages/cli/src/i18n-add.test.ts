// A new product starts in English only, and `ape i18n add` offers one more language in one step:
// the code in `locales`, the screens' catalog files and the generated file that loads them, then
// `ape i18n check`, which passes once the strings it lists are written. Fixtures only.
import {
  existsSync,
  globSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineProduct } from '@buffcore/config';
import { BUFFCORE_VERSION } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { create } from './commands/create.ts';
import { checkAll } from './commands/i18n.ts';
import { addLanguage, withLocale } from './commands/i18n-add.ts';
import { catalogFiles } from './commands/i18n-catalogs.ts';
import { floorLocales } from './commands/prototype/snapshot-matrix.ts';

const packages = resolve(import.meta.dirname, '..', '..');
let root: string;
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const composition = (locales: string[]) => ({
  product: defineProduct({
    name: 'demo',
    buffcore: BUFFCORE_VERSION,
    platforms: ['web'],
    features: [],
    locales,
  }),
  modules: [],
});

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  root = mkdtempSync(join(tmpdir(), 'ape-i18n-add-'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  await create('demo', { here: true });
  // The shells as an installed product finds them, so the check knows their strings.
  await mkdir(join(root, 'node_modules', '@buffcore'), { recursive: true });
  for (const shell of ['admin-shell', 'app-shell'])
    symlinkSync(join(packages, shell), join(root, 'node_modules', '@buffcore', shell), 'junction');
}, 60_000);
afterAll(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe('ape create: one language', () => {
  it('offers English only, with no Spanish catalogs, and the snapshot floor draws en and en-XA', async () => {
    expect(read('buffcore.config.ts')).toContain("locales: ['en'],");
    expect(globSync('**/*.es.json', { cwd: root, exclude: ['node_modules/**'] })).toEqual([]);
    expect(globSync('apps/*/src/i18n/es.json', { cwd: root })).toEqual([]);
    expect(floorLocales(['en'])).toEqual(['en', 'en-XA']);
    expect(await checkAll(root, composition(['en']))).toBe(0);
  });
});

describe('ape i18n add', () => {
  it('adds the code to the locales list, keeping the rest of the config', () => {
    expect(withLocale("  locales: ['en'],\n", 'es')).toBe("  locales: ['en', 'es'],\n");
    expect(withLocale("locales: ['en', 'fr',]", 'es')).toBe("locales: ['en', 'fr', 'es']");
    expect(withLocale('platforms: []', 'es')).toBeUndefined();
  });

  it('refuses English, a code that is no language, and one offered already', async () => {
    expect(await addLanguage('en', root, composition(['en']))).toBe(1);
    expect(await addLanguage('not a code', root, composition(['en']))).toBe(1);
    expect(await addLanguage('fr', root, composition(['en', 'fr']))).toBe(0);
    expect(read('buffcore.config.ts')).toContain("locales: ['en'],");
  });

  it('offers Spanish in one step; the check lists its strings and passes once they are written', async () => {
    expect(await addLanguage('es', root, composition(['en']))).toBe(1);
    expect(read('buffcore.config.ts')).toContain("locales: ['en', 'es'],");
    for (const file of ['apps/admin/src/i18n/es.json', 'apps/app/src/i18n/es.json'])
      expect(read(file)).toBe('{}\n');
    expect(read('apps/app/src/i18n/activity.es.json')).toBe('{}\n');
    expect(read('apps/app/src/i18n/catalogs.gen.ts')).toContain(
      "import activityEs from './activity.es.json' with { type: 'json' };",
    );
    expect(read('apps/app/src/i18n/catalogs.gen.ts')).toContain(
      'export const messages = { en, es };',
    );
    expect(read('apps/admin/src/i18n/catalogs.gen.ts')).toContain(
      'export const messages = { en, es };',
    );

    // The strings written (here, a marked copy of the English, as a person or agent would fill them).
    for (const area of [
      'apps/admin/src/i18n/',
      'apps/app/src/i18n/',
      'apps/app/src/i18n/activity.',
    ]) {
      const english = (await import(pathToFileURL(join(root, `${area}en.ts`)).href)).default;
      writeFileSync(join(root, `${area}es.json`), JSON.stringify(english, null, 2));
    }
    expect(await checkAll(root, composition(['en', 'es']))).toBe(0);

    // A product made before catalogs.gen.ts imports its catalogs itself: the check leaves it alone.
    rmSync(join(root, 'apps/admin/src/i18n/catalogs.gen.ts'));
    expect(await checkAll(root, composition(['en', 'es']))).toBe(0);
    writeFileSync(join(root, 'apps/app/src/i18n/catalogs.gen.ts'), '// edited\n');
    expect(await checkAll(root, composition(['en', 'es']))).toBe(1);
    expect(existsSync(join(root, 'apps/app/src/i18n/intl-locales.gen.ts'))).toBe(true);
  }, 60_000);

  it("says when an older product's screens are not wired to catalogs.gen.ts", async () => {
    const log = vi.mocked(console.log);
    const unwired = () =>
      log.mock.calls.flat().filter((line) => String(line).includes('imports catalogs.gen.ts'));
    log.mockClear();
    await catalogFiles(root, ['en', 'es'], true);
    expect(unwired()).toEqual([]);

    // An older product's console imports its catalogs itself.
    const main = join(root, 'apps/admin/src/main.tsx');
    writeFileSync(
      main,
      read('apps/admin/src/main.tsx').replace('./i18n/catalogs.gen.ts', './i18n/en.ts'),
    );
    log.mockClear();
    await catalogFiles(root, ['en', 'es'], true);
    expect(unwired()).toEqual([
      "No screen in apps/admin imports catalogs.gen.ts yet: pass its exports as the catalogs (as in a new product's shell.ts and main.tsx), or its languages won't show.",
    ]);
  });
});
