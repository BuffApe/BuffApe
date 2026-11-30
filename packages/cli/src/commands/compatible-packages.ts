import { dirname, resolve } from 'node:path';
import type { Composition, ModuleManifest } from '@buffcore/server';

export { packageFolder } from './compatible-files.ts';

import { insideRepo } from './extension/catalog-installed.ts';
import { locate } from './inventory.ts';
import { buffcoreModulesDir, repoRootOf } from './inventory-files.ts';

/** The product's source packages; dependency packages keep their own CI/catalog review. */
export async function productPackages(root: string, composition: Composition) {
  const located = await locate(root, composition.product.extensions);
  const repo = repoRootOf(root);
  const core = buffcoreModulesDir(root);
  const packages: { manifest: ModuleManifest; dir?: string }[] = [];
  const skipped: string[] = [];
  for (const manifest of composition.modules) {
    const source = located.modules[manifest.key];
    const file = source && resolve(repo, source);
    if (
      file &&
      (!insideRepo(repo, file) ||
        file.replaceAll('\\', '/').split('/').includes('node_modules') ||
        (core && insideRepo(core, file)))
    )
      skipped.push(manifest.key);
    else packages.push({ manifest, ...(file ? { dir: dirname(file) } : {}) });
  }
  return { packages, skipped };
}
