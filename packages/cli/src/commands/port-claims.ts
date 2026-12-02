import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

/**
 * Port blocks other products on this computer have claimed, so `ape create` picks another one
 * even while those products are stopped. Two sources: product folders beside the new one (a
 * `buffcore.config.ts`, its block from `.env` or `.env.example`), and `ports.json` in the user's
 * config folder, which create and `ape dev` keep. Anything unreadable counts as no claim: the
 * choice is then today's, by free ports only.
 */
export interface PortClaims {
  claimed: (target: string) => ReadonlySet<string>;
  claim: (folder: string, block: string) => Promise<void>;
}

const FILE = 'ports.json';
const SIBLINGS = 500;

/** The user's BuffCore config folder: `APE_CONFIG_HOME`, else the platform's own. */
export function configHome(env: NodeJS.ProcessEnv = process.env): string {
  if (env.APE_CONFIG_HOME) return env.APE_CONFIG_HOME;
  if (process.platform === 'win32' && env.APPDATA) return join(env.APPDATA, 'buffcore');
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'buffcore');
}

/** One spelling per folder: Windows paths compare without case. */
const folderKey = (path: string) =>
  process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);

/** Folder → block, as `ports.json` lists them; a missing or malformed file lists none. */
export function readClaims(home?: string): Record<string, number> {
  try {
    const blocks = JSON.parse(readFileSync(join(home ?? configHome(), FILE), 'utf8'))?.blocks;
    if (!blocks || typeof blocks !== 'object') return {};
    return Object.fromEntries(
      Object.entries(blocks).filter(
        (entry): entry is [string, number] =>
          Number.isInteger(entry[1]) && (entry[1] as number) >= 10 && (entry[1] as number) <= 64,
      ),
    );
  } catch {
    return {};
  }
}

/** A product folder's block, from the API port its `.env` or `.env.example` names (not a link). */
export function folderBlock(folder: string): string | undefined {
  for (const name of ['.env', '.env.example']) {
    try {
      const path = join(folder, name);
      if (lstatSync(path).isSymbolicLink()) continue;
      const text = readFileSync(path, 'utf8');
      const port = /^APE_API_PORT=(\d{4})\s*$/m.exec(text)?.[1];
      if (port) return String(Math.floor(Number(port) / 100));
    } catch {
      // No such file, or unreadable: the next source, or no claim.
    }
  }
  return undefined;
}

/** Every block claimed by a product other than the one at `target`. */
export function claimedBlocks(target: string, home?: string): ReadonlySet<string> {
  const own = folderKey(target);
  const blocks = new Set<string>();
  for (const [path, block] of Object.entries(readClaims(home)))
    if (folderKey(path) !== own && existsSync(path)) blocks.add(String(block));
  try {
    const parent = dirname(resolve(target));
    const entries = readdirSync(parent, { withFileTypes: true }).slice(0, SIBLINGS);
    for (const entry of entries) {
      const folder = join(parent, entry.name);
      if (!entry.isDirectory() || folderKey(folder) === own) continue;
      if (!existsSync(join(folder, 'buffcore.config.ts'))) continue;
      const block = folderBlock(folder);
      if (block) blocks.add(block);
    }
  } catch {
    // The parent folder can't be listed: the list's claims only.
  }
  return blocks;
}

/** Records a product's block; folders that are gone drop out. Never fails the command. */
export async function claimBlock(folder: string, block: string, home?: string) {
  let temporary: string | undefined;
  try {
    const dir = home ?? configHome();
    const kept = Object.fromEntries(
      Object.entries(readClaims(dir)).filter(
        ([path]) => folderKey(path) !== folderKey(folder) && existsSync(path),
      ),
    );
    kept[resolve(folder)] = Number(block);
    await mkdir(dir, { recursive: true });
    temporary = join(dir, `${FILE}.${process.pid}.tmp`);
    await writeFile(temporary, `${JSON.stringify({ blocks: kept }, null, 2)}\n`);
    await rename(temporary, join(dir, FILE));
  } catch {
    // A list that can't be written changes nothing today; a half-written copy goes.
    if (temporary) await rm(temporary, { force: true }).catch(() => undefined);
  }
}

/** This computer's claims, in the user's config folder. */
export const machineClaims: PortClaims = {
  claimed: (target) => claimedBlocks(target),
  claim: (folder, block) => claimBlock(folder, block),
};
