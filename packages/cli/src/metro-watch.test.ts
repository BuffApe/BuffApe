import { posix, win32 } from 'node:path';
import { expect, it } from 'vitest';
import { prototypeMetro } from './test/prototype-metro-fixture.ts';

it.each([
  ['../../apps/playground/app/metro.config.js', 'apps/playground/app'],
  ['./templates/product/apps/app/metro.config.cjs', 'apps/app'],
])('scopes generated directory exclusions in %s', (file, app) => {
  const stock = /generated-by-metro/i;
  for (const [paths, base] of [
    [posix, '/repos'],
    [win32, 'C:\\repos'],
    [win32, '\\\\server\\repos'],
  ] as const) {
    const root = paths.join(base, 'coverage', 'my-app[dev]');
    const linked = paths.join(base, '.ape', 'linked');
    const { blockList } = prototypeMetro(file, undefined, undefined, {
      blockList: stock,
      appDir: paths.join(root, app),
      paths,
      linkedShell: paths.join(linked, 'packages', 'app-shell'),
    });
    const patterns = [blockList ?? []].flat();
    expect(patterns[0]).toBe(stock);
    // Metro joins the entries, using the same flags for the whole pattern.
    expect(patterns.every((rule) => rule.flags === stock.flags)).toBe(true);
    const ignores = new RegExp(patterns.map((rule) => rule.source).join('|'), stock.flags);
    for (const workspace of [root, linked]) {
      expect(ignores.test(paths.join(workspace, 'packages/ui/src/index.ts'))).toBe(false);
      for (const folder of ['coverage', '.ape']) {
        expect(ignores.test(paths.join(workspace, folder))).toBe(true);
        const generated = paths.join(workspace, 'packages/ui', folder, 'data.json');
        expect(ignores.test(generated)).toBe(true);
        expect(ignores.test(paths.toNamespacedPath(generated))).toBe(true);
        expect(ignores.test(paths.join(workspace, `${folder}-report`, 'data.json'))).toBe(false);
      }
    }
    expect(ignores.test(paths.join(`${root}-other`, 'coverage', 'data.json'))).toBe(false);
    expect(ignores.test(paths.join(base, 'coverage', 'my-appd', '.ape', 'data.json'))).toBe(false);
  }
});
