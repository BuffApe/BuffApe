import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ADDED_LIST, readAddedList } from '@buffcore/server';
import { developmentOnly, findRoot, loadEnv } from '../../project.ts';
import { realSteps, type Steps } from './steps.ts';

/**
 * `ape export` (the kernel contract §9): hand the product over without what a cloud added from
 * outside its repository. Each added package's tables go through its own down migrations (one
 * package's, newest first; the last added first), then the list goes. Their code was never in the
 * repository, so what is left is the product on free BuffCore: check it as a stranger would, from
 * a fresh clone (install, build, type-check, test).
 */
export async function exportProduct(steps: Steps = realSteps, root = findRoot()): Promise<void> {
  developmentOnly(loadEnv(root), 'export');
  const keys = Object.keys(readAddedList(root));
  if (!keys.length)
    return steps.log('Nothing was added from outside the repository: hand it over as it is.');
  for (const key of [...keys].reverse()) {
    const { held, reverted } = await steps.tables(root, key, true);
    if (held.length)
      throw new Error(
        `${key}'s tables ${held.join(', ')} are still there after its down migrations.`,
      );
    steps.log(`${key}: ${reverted.length ? `reverted ${reverted.join(', ')}` : 'no tables'}`);
  }
  await rm(join(root, ADDED_LIST));
  steps.log(
    `Exported: the added packages' tables are dropped and ${ADDED_LIST} is gone. Check it as a stranger would, from a fresh clone: pnpm install, pnpm build, pnpm typecheck, pnpm test.`,
  );
}
