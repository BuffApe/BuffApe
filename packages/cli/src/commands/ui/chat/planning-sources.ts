import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stepSaveFiles } from '@buffcore/contracts/workbench';
import { SOURCES_DIR, skippedName } from '../../plan-sources/limits.ts';

/** A file the sources rules keep: hidden files, .git and node_modules are never sources. */
function hasFile(folder: string): boolean {
  try {
    return readdirSync(folder, { withFileTypes: true }).some(
      (entry) =>
        !skippedName(entry.name) &&
        (entry.isFile() || (entry.isDirectory() && hasFile(join(folder, entry.name)))),
    );
  } catch {
    return false;
  }
}

export function hasBrief(product: string): boolean {
  try {
    return readFileSync(join(product, stepSaveFiles.brief[0] as string), 'utf8').trim() !== '';
  } catch {
    return false;
  }
}

/** True while plan/sources/ holds at least one file the sources rules keep. */
export function hasSources(product: string): boolean {
  return hasFile(join(product, SOURCES_DIR));
}

/** A planning turn reads plan/sources/ first while the product has sources and no brief yet. */
export function readsSourcesFirst(product: string): boolean {
  return hasSources(product) && !hasBrief(product);
}
