import { protectedPaths } from '../agents/files.ts';
import { heldPaths } from '../agents/held.ts';
import { literalProtection } from './autopilot-protection.ts';
import type { Git } from './save-git.ts';
import { t } from './save-messages.ts';

/** A save the person changes before trying again; its message is their own words. */
export class SaveRefusal extends Error {}

/**
 * The paths the committed policy protects. With no committed config, or one that names no
 * `agents.protected`, the config and the files ape writes stay protected; a list the studio
 * cannot read refuses the save.
 */
export async function protectedSaveFiles(
  git: Git,
  head: string,
  files: readonly string[],
  configFile = 'buffcore.config.ts',
): Promise<string[]> {
  const prefix = (await git(['rev-parse', '--show-prefix'])).trim();
  const config = `${head}:./${configFile}`;
  const committed =
    head && (await git(['ls-tree', '--name-only', head, '--', `./${configFile}`])).trim();
  const list = committed ? literalProtection(await git(['show', config]), []) : [];
  if (!list) throw new SaveRefusal(t('ui.save.protection'));
  const patterns = protectedPaths(
    { protected: list, hidden: [], owners: [] },
    `${prefix}${configFile}`,
  );
  return heldPaths(
    patterns,
    files.map((file) => `${prefix}${file}`),
  ).map((file) => file.slice(prefix.length));
}
