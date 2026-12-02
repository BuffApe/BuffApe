// Record runs this file only in a fresh, bounded child, never in its own process: it loads the
// product's theme and sample data (code a turn may have written), and writes their hashes and the
// files it loaded to fd 3. It runs in the commit's clean copy; the parent checks each loaded file is
// the copy's or an installed package's. An installed package this file's own imports already loaded
// is not loaded again, so not listed; a workspace package resolves into the copy, never to those.
import { createHash } from 'node:crypto';
import { existsSync, writeSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Theme } from '@buffcore/tokens';
import { designState } from '../design/state.ts';
import { readModel } from './sample-data.ts';

const root = process.argv[2] ?? '';
const loaded = new Set<string>();
// Both counted after this file's own imports, so what loads from here on is the product's: ES
// modules through the hook, and CommonJS ones (a folder without `"type": "module"`) in the cache.
const required = createRequire(import.meta.url).cache;
const before = new Set(Object.keys(required));
registerHooks({
  load(url, context, next) {
    if (url.startsWith('file:')) loaded.add(fileURLToPath(url));
    return next(url, context);
  },
});

/** `design/theme.ts`'s theme as `loadTheme` reads it (JSON), but loaded here, so its files count. */
async function theme(dir: string): Promise<Theme> {
  const module = await import(pathToFileURL(join(dir, 'design', 'theme.ts')).href);
  const read = JSON.parse(JSON.stringify(module.theme ?? null)) as Theme | null;
  if (!read) throw new Error();
  return read;
}

/** The scene keys of the commit's `prototype/scenes.ts` (loaded after the files above are listed). */
async function sceneKeys(dir: string): Promise<string[] | undefined> {
  const file = join(dir, 'prototype', 'scenes.ts');
  if (!existsSync(file)) return undefined;
  const module = await import(pathToFileURL(file).href);
  // The comp's scenes (`comp/`) are snapshotted apart and never belong to a version's report.
  return (module.default.scenes as { key: string }[])
    .map((scene) => scene.key)
    .filter((key) => !key.startsWith('comp/'));
}

try {
  const design = (await designState(root, theme))?.hash ?? '';
  const model = JSON.stringify(await readModel(root));
  const data = createHash('sha256').update(model).digest('hex');
  for (const file of Object.keys(required)) if (!before.has(file)) loaded.add(file);
  const snapshot = [...loaded];
  writeSync(3, JSON.stringify({ design, data, loaded: snapshot, scenes: await sceneKeys(root) }));
  process.exit(0);
} catch (error) {
  console.error(error); // Read only under Record's test-only flag (`lookDebug`); ignored otherwise.
  process.exit(1);
}
