import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineProduct, FEATURES, type Feature } from '@buffcore/config';
import { findRoot, loadProduct } from '../project.ts';

const isFeature = (name: string): name is Feature => name in FEATURES;

/** Rewrite the `features: [...]` list in buffcore.config.ts, keeping the rest of the file as written. */
async function writeFeatures(root: string, features: readonly string[]): Promise<void> {
  const file = join(root, 'buffcore.config.ts');
  const text = await readFile(file, 'utf8');
  const next = text.replace(
    /features:\s*\[[^\]]*\]/,
    `features: [${features.map((f) => `'${f}'`).join(', ')}]`,
  );
  if (next === text && !text.includes('features:'))
    throw new Error('No features list in buffcore.config.ts');
  await writeFile(file, next);
}

/**
 * `ape enable <feature>`: turns it on with what it needs (`devices` brings `profiles`), and refuses
 * a feature newer than the product's pinned BuffCore. Run `ape migrate` next.
 */
export async function enable(name: string, at?: string): Promise<void> {
  if (!isFeature(name))
    throw new Error(`Unknown feature "${name}". Features: ${Object.keys(FEATURES).join(', ')}`);
  const root = at ?? findRoot();
  const product = await loadProduct(root);
  const add = (f: Feature, into: Set<string>) => {
    into.add(f);
    for (const needed of FEATURES[f].requires) if (isFeature(needed)) add(needed, into);
  };
  const next = new Set<string>(product.features);
  add(name, next);
  const added = [...next].filter((f) => !product.features.includes(f as Feature));
  if (!added.length) return console.log(`"${name}" is already on.`);
  // The same check as loading buffcore.config.ts, before writing it: requirements and the pin.
  defineProduct({ ...product, features: [...next] as Feature[] });
  await writeFeatures(root, [...next]);
  console.log(
    `Turned on: ${added.join(', ')}.\nNext: pass any configuration it needs in app.ts, then run ape migrate.`,
  );
}

/** `ape disable <feature>`: turns it off. Features that need it must go first. */
export async function disable(name: string): Promise<void> {
  if (!isFeature(name)) throw new Error(`Unknown feature "${name}"`);
  const root = findRoot();
  const product = await loadProduct(root);
  if (!product.features.includes(name)) return console.log(`"${name}" is already off.`);
  const dependents = product.features.filter((f) =>
    (FEATURES[f].requires as readonly string[]).includes(name),
  );
  if (dependents.length)
    throw new Error(`Turn off ${dependents.join(', ')} first: they need "${name}".`);
  await writeFeatures(
    root,
    product.features.filter((f) => f !== name),
  );
  console.log(
    `Turned off "${name}". Its code no longer loads. Its tables and data stay until a person decides to export and delete them.`,
  );
}
