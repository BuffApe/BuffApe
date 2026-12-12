// Test-only: a fresh product as `ape create` writes it, and what `ape add` and `ape enable` change
// in it. Its config is the product template's `buffcore.config.ts`, loaded the way the CLI's own
// tests load one (the import of `defineProduct` swapped for a local one, then checked by the real
// `defineProduct`). Adding an extension writes the grant `ape add` writes from the package's own
// manifest, and `root` when its pages claim the product's root (`claimsRoot` in the CLI's add):
// the CLI's file edits themselves are its own tests' (`packages/cli/src/extension.test.ts`).
// Limit: the CLI exposes no grant builder (`grant()` in its `add.ts` builds it inline), so `add`
// below mirrors it; a change to what `ape add` grants needs the same change here.

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineProduct, type ExtensionGrant, type ProductConfig } from '@buffcore/config';
import { buffcoreModules } from '@buffcore/modules';
import { BUFFCORE_VERSION, isRootPage, type ModuleManifest, pagesOf } from '@buffcore/server';

const TEMPLATE = fileURLToPath(
  new URL('../../../../cli/templates/product/buffcore.config.ts', import.meta.url),
);

/** `ape create <name>`'s `buffcore.config.ts`, as the product's code reads it. */
export async function freshProduct(name: string): Promise<ProductConfig> {
  const text = (await readFile(TEMPLATE, 'utf8'))
    .replaceAll('{{name}}', name)
    .replaceAll('{{buffcore}}', BUFFCORE_VERSION)
    .replace(
      "import { defineProduct } from '@buffcore/config';",
      'const defineProduct = (config) => config;',
    );
  const dir = await mkdtemp(join(tmpdir(), 'ape-e2e-'));
  try {
    const file = join(dir, 'buffcore.config.ts');
    await writeFile(file, text);
    const config = (await import(pathToFileURL(file).href)).default as ProductConfig;
    return defineProduct(config);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** `ape enable <feature>`. */
export const enable = (product: ProductConfig, feature: ProductConfig['features'][number]) =>
  defineProduct({ ...product, features: [...new Set([...product.features, feature])] });

/** `ape add <package>`: the extension's grant from its manifest, and `root` when it claims it. */
export function add(product: ProductConfig, name: string, manifest: ModuleManifest): ProductConfig {
  const { reads = [], hosts = [], places = [], uploads = [] } = manifest.extension ?? {};
  const placed = [...new Set(places.map((place) => place.host))];
  const grant: ExtensionGrant = {
    package: name,
    reads: [...reads],
    hosts: [...hosts],
    ...(placed.length ? { places: placed } : {}),
    ...(uploads.length ? { uploads: [...uploads] } : {}),
  };
  const pages =
    typeof manifest.pages === 'function'
      ? pagesOf(manifest.pages, { product })
      : (manifest.pages ?? []);
  const root = pages.some((page) => isRootPage(page.path)) ? { root: manifest.key } : {};
  const extensions = { ...product.extensions, [manifest.key]: grant };
  return defineProduct({ ...product, extensions, ...root });
}

const profile = {
  runtime: 'direct',
  candidates: [{ provider: 'anthropic', model: 'claude-haiku-5-5' }],
  instructions: 'v1',
  limits: { maxOutputTokens: 800, timeoutMs: 5000 },
} as const;

/**
 * The composition (`apps/api/src/app.ts`): BuffCore's modules with the settings `ai` and
 * `automation` need (Approvals, where a machine's write waits for a person), then `more`. Tests
 * run AI from fixtures: nothing calls out.
 */
export const modulesOf = (product: ProductConfig, ...more: ModuleManifest[]) => [
  ...buffcoreModules(product, {
    ai: {
      classes: { internal: { providers: ['anthropic'] } },
      profiles: { 'ops.weekly_summary': profile, 'support.draft_reply': profile },
    },
    automation: {
      classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' },
    },
  }),
  ...more,
];
