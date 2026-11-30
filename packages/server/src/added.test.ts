// Packages a cloud adds from outside the repository (W4, the kernel contract §9): one optional,
// git-ignored list; the composition loads what it names, and `resolveComposition()` checks each
// like any extension, with the grant its entry carries.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { addedPackages, packageEntry, productRoot, readAddedList } from './added.ts';
import { resolveComposition } from './composition.ts';

const work = mkdtempSync(join(tmpdir(), 'ape-added-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));

/** A product's root with its config, and a file deep inside it, as the composition's would be. */
function product(name: string, list?: object): string {
  const root = join(work, name);
  mkdirSync(join(root, 'apps', 'api', 'src'), { recursive: true });
  writeFileSync(join(root, 'buffcore.config.ts'), 'export default {};\n');
  if (list) {
    mkdirSync(join(root, '.ape'));
    writeFileSync(join(root, '.ape', 'added.json'), JSON.stringify(list));
  }
  return join(root, 'apps', 'api', 'src', 'extensions.gen.ts');
}

/** A package outside the product: what `defineExtension` returns, as plain JavaScript. */
function pkg(name: string, manifest: object): string {
  const dir = join(work, name);
  mkdirSync(dir, { recursive: true });
  const json = { name: `@cloud/${name}`, type: 'module', exports: { '.': './index.js' } };
  writeFileSync(join(dir, 'package.json'), JSON.stringify(json));
  writeFileSync(join(dir, 'index.js'), `export default ${JSON.stringify(manifest)};\n`);
  return dir;
}

const connector = (key: string) => ({
  key,
  description: 'A thin connector to a cloud.',
  scope: 'app',
  extension: { reads: [], hosts: ['api.cloud.example'] },
});

describe('packages added from outside the repository', () => {
  it('adds nothing without a list, so the product never changes', async () => {
    const gen = product('plain');
    expect(await addedPackages(pathToFileURL(gen))).toEqual([]);
    expect(await addedPackages(join(tmpdir(), 'nowhere', 'x.ts'))).toEqual([]);
  });

  it('loads each, checked like any extension, with the grant its entry carries', async () => {
    const dir = pkg('link', connector('link'));
    const list = { link: { package: '@cloud/link', path: dir, hosts: ['api.cloud.example'] } };
    const gen = product('linked', list);
    const added = await addedPackages(pathToFileURL(gen));
    expect(added.map((m) => m.key)).toEqual(['link']);
    const { extensions } = resolveComposition({ modules: added, product: {} });
    expect(extensions.get('link')).toMatchObject({ package: '@cloud/link', added: true });

    const narrow = product('narrow', { link: { ...list.link, hosts: [] } });
    const refused = await addedPackages(narrow);
    expect(() => resolveComposition({ modules: refused })).toThrow(
      'Extension "link" (@cloud/link): it calls api.cloud.example, which its grant doesn\'t give: grant it with its entry in .ape/added.json.',
    );
  });

  it('refuses a package that is not an extension, a wrong key, or a path with no package', async () => {
    const plain = pkg('plain-module', { key: 'plain', description: 'A module.' });
    const at = (list: object) => addedPackages(product(`p${Math.random()}`, list));
    await expect(at({ plain: { package: '@cloud/plain', path: plain } })).rejects.toThrow(
      '.ape/added.json: "plain" (@cloud/plain) isn\'t an extension',
    );
    const other = pkg('other', connector('other'));
    await expect(at({ link: { package: '@cloud/other', path: other } })).rejects.toThrow(
      '.ape/added.json lists @cloud/other as "link", but its key is "other": list it under "other".',
    );
    await expect(
      at({ gone: { package: '@cloud/gone', path: join(work, 'gone') } }),
    ).rejects.toThrow('no package with an entry at');
    await expect(at({ bad: { package: '@cloud/bad' } })).rejects.toThrow(
      '"bad" needs { package, path, reads?, hosts?, places? }',
    );
  });

  it("finds the root, the list and an export's file", () => {
    const gen = product('found', {});
    const root = join(work, 'found');
    expect(productRoot(join(root, 'apps', 'api', 'src'))).toBe(root);
    expect(readAddedList(root)).toEqual({});
    const dir = pkg('entries', connector('entries'));
    expect(packageEntry(dir)).toBe(join(dir, 'index.js'));
    expect(packageEntry(dir, './admin')).toBeUndefined();
    expect(gen).toContain('extensions.gen.ts');
  });
});
