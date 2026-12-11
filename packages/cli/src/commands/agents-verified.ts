/**
 * Main's committed agents file as an ACP turn's authority reads it: through `readVerified`
 * (turn-check.ts), at main's full ref name in the repository fixed at studio start, every object on
 * the way checked against its id. A branch's own file never counts. A pending downgrade in the
 * working copy still limits the level, as `effectiveLevel` does; a file that can't be verified
 * grants nothing, and says so. While an ACP turn runs on the product the read is at the commit it
 * noted (`pinnedMain`); after a check that could not finish, nothing is granted (`blockAuthority`).
 */
import { readFileSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { type AgentsFile, type Level, limitedLevel } from '@buffcore/contracts/workbench';
import { mainAgentsRoot, neverAsk, parseAgentsFile, parseCommittedAgents } from './agents-file.ts';
import { MAIN_REF } from './main-ref.ts';
import { authorityBlocked, pinnedMain } from './ui/chat/acp-hold.ts';
import { readVerified } from './ui/chat/turn-check.ts';

export interface Authority {
  /** The ACP agents main's committed file added. */
  added: readonly string[];
  level: Level;
  neverAsk: boolean;
  /** Main's file could not be verified: nothing was granted. */
  unverified?: true;
  /** A check could not finish on this product: nothing is granted until a person looks. */
  blocked?: true;
}

/** The repository as fixed at studio start: its real top folder and common git folder. */
export interface Repo {
  top: string;
  gitDir: string;
}

/** Main's committed agents file, verified; undefined when absent or damaged; throws when forged. */
async function committedFile(root: string, repo: Repo): Promise<AgentsFile | undefined> {
  const prefix = relative(await realpath(repo.top), await realpath(root))
    .split('\\')
    .join('/');
  const path = prefix ? `${prefix}/plan/agents.md` : 'plan/agents.md';
  const bytes = await readVerified(repo, pinnedMain(root) ?? MAIN_REF, path);
  try {
    return bytes && parseCommittedAgents(bytes.toString('utf8'));
  } catch {
    return undefined; // a damaged file grants nothing, as a missing one
  }
}

export async function verifiedAuthority(root: string, repo: Repo): Promise<Authority> {
  if (authorityBlocked(root)) return { added: [], level: 'guide', neverAsk: false, blocked: true };
  let committed: AgentsFile | undefined;
  let unverified = false;
  try {
    committed = await committedFile(root, repo);
  } catch {
    unverified = true;
  }
  let working: AgentsFile | undefined;
  try {
    working = parseAgentsFile(readFileSync(join(mainAgentsRoot(root), 'plan/agents.md'), 'utf8'));
  } catch {
    // An unreadable draft grants no additional authority.
  }
  return {
    added: committed?.added ?? [],
    level: limitedLevel(committed?.level ?? 'guide', working?.level ?? 'guide'),
    neverAsk: neverAsk(committed, working),
    ...(unverified ? { unverified: true as const } : {}),
  };
}
