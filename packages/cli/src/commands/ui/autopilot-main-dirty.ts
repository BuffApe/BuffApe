import { join } from 'node:path';
import { dirtyPaths, leftovers, statusArgs } from '../change-merge-clean.ts';
import { hostGit, localGitEnv } from '../safe-git.ts';
import { shownFiles } from '../shown-files.ts';
import { autoLocale, autoT } from './autopilot-person.ts';
import { pathText } from './chat/detail.ts';
import { commandEnvironment } from './command-environment.ts';
import { savePath } from './save-body.ts';
import { secretSavePath } from './save-paths.ts';
import { snapshotTextRedactor } from './snapshot-redaction.ts';

export const mainDirtyWaitMs = 30_000;

export interface MainDirtyCheckout {
  path: string;
  offset: string;
  head: string;
  paths: string[];
}
export type ObserveDirtyMain = (checkout: MainDirtyCheckout, holdFile: string) => void;

const read = (cwd: string, args: string[]) =>
  hostGit(cwd, args, { timeout: 5_000, env: localGitEnv });

export async function mainDirtyCount({ path, offset }: MainDirtyCheckout) {
  const status = leftovers(await read(path, statusArgs), offset, () => path);
  return dirtyPaths(status).length;
}

export async function mainDirtyNotice({ path, offset, paths }: MainDirtyCheckout) {
  let redact = (_file: string) => '[redacted]';
  try {
    redact = snapshotTextRedactor(commandEnvironment(join(path, offset), process.env, true).hidden);
  } catch {
    // An unreadable settings file leaves each name masked.
  }
  const shown = shownFiles(
    paths,
    autoLocale(),
    (rest) => autoT('auto.more', { count: rest }),
    3,
    (file) => {
      const safe = pathText(secretSavePath(file) ? '[redacted]' : redact(file));
      if (!savePath.safeParse(safe).success) return '[redacted]';
      const chars = Array.from(safe);
      return chars.length <= 120 ? safe : `${chars.slice(0, 119).join('')}…`;
    },
  );
  return autoT('auto.mainDirty', { count: paths.length, paths: shown ? ` (${shown})` : '' });
}

export const mainDirtyTimeout = (count: number) => autoT('auto.mainDirtyTimeout', { count });
