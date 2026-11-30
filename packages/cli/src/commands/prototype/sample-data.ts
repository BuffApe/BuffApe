// The model the sample data in `prototype/data/` implies. Kept apart from the `data` command so
// Record's child loads only this and the model's rules.
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type DataModel, inferModel } from './data-model.ts';

/** The model the sample data in `prototype/data/` implies, each file named from the product's root. */
export async function readModel(root: string): Promise<DataModel> {
  const dir = join(root, 'prototype', 'data');
  const names = (
    await readdir(dir).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    })
  )
    .filter((name) => /\.[cm]?[jt]s$/.test(name) && !/\.test\./.test(name))
    .sort();
  const files: Record<string, Record<string, unknown>> = {};
  for (const name of names)
    files[`prototype/data/${name}`] = await import(pathToFileURL(join(dir, name)).href);
  return inferModel(files);
}
