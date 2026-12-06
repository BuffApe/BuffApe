import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findRoot } from '../../project.ts';
import { BUFFCORE_RELEASE } from '../../version.ts';
import { writeTemplates } from '../create-template.ts';
import { readEditConfig } from './config-text.ts';
import { t } from './share-text.ts';

const template = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'templates',
  'extension',
);

export class ShareRefused extends Error {}

/**
 * `ape extension new <key>`: a "build to share" piece starts as an extension in the product's
 * `packages/`, from the same template `ape create --extension` writes: its own `<key>_` tables,
 * words keyed `<key>.` that name no product, tests on its own small product, and its README as the
 * agent's guide. The product's workspace already lists `packages/*`, so its tests run with the
 * product's; installing it stays `ape add ./packages/<key>`.
 */
export async function newExtension(key: string, root = findRoot()) {
  if (!/^[a-z][a-z0-9]*$/.test(key)) throw new ShareRefused(t('share.new.key'));
  if (!existsSync(join(root, 'buffcore.config.ts'))) throw new ShareRefused(t('share.new.product'));
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(key))
    throw new ShareRefused(t('share.new.reserved', { key }));
  if ((await readEditConfig(root)).grants[key])
    throw new ShareRefused(t('share.new.installed', { key }));
  const path = `packages/${key}`;
  const dir = join(root, path);
  if (existsSync(dir)) throw new ShareRefused(t('share.new.exists', { path }));
  const Key = key[0]?.toUpperCase() + key.slice(1);
  const { written } = await writeTemplates(
    dir,
    { name: key, key, Key, buffcore: BUFFCORE_RELEASE },
    false,
    [template],
  );
  // Inside a product, the sample product is the one its tests define; this product is its first user.
  const readme = join(dir, 'README.md');
  const text = await readFile(readme, 'utf8');
  await writeFile(
    readme,
    text.replace(
      /^`packages\/\w+` is the extension; this repository is its first sample product\.$/m,
      `\`${path}\` is an extension built to share: its tests run their own small product, and this product is its first user.`,
    ),
  );
  return { key, name: `${key}-extension`, path, written };
}

export async function newExtensionCommand(key: string): Promise<void> {
  try {
    const made = await newExtension(key);
    console.log(t('share.new.made', made));
  } catch (error) {
    if (!(error instanceof ShareRefused)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
