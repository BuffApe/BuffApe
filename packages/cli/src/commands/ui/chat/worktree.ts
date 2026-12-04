import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { type PrototypeVersions, prototypeVersionsSchema } from '@buffcore/contracts/approvals';
import type { Chat, Viewer } from '@buffcore/contracts/workbench';
import { MilestoneVersionsPending, requireLegacyChangeAt } from '../../prototype/milestone-key.ts';
import { approvedVersion, readVersions } from '../../prototype/versions.ts';
import { hostGit } from '../../safe-git.ts';
import { catchUpOne } from '../catch-up.ts';
import { type Install, storeInstall, WorktreeInstallError } from './install.ts';
import type { TurnPerson } from './person.ts';
import { chatError, TranslatedChatError, t } from './prompt.ts';
import { plainPath } from './store.ts';

const CHANGE = /^C-\d{3,}$/;
/** Creating a change's worktree runs none of its branch's hooks (a `post-checkout`, say). */
const git = async (root: string, args: string[], maxBuffer = 1024 * 1024) =>
  (await hostGit(root, args, { maxBuffer })).trim();

/**
 * A product's worktree (it has a lockfile) gets its packages when it has none, or when its
 * lockfile or workspace file changed since its last install (a catch-up merged main's, say). pnpm
 * writes node_modules/.modules.yaml only when an install finishes, so a failed one is tried again;
 * ape then writes the hash of what it installed from in node_modules/.ape-lockfile.
 */
async function installed(path: string, install: Install): Promise<void> {
  if (!existsSync(join(path, 'pnpm-lock.yaml'))) return;
  const done = join(path, 'node_modules', '.modules.yaml');
  const stamp = join(path, 'node_modules', '.ape-lockfile');
  const want = await lockHash(path);
  const had = await readFile(stamp, 'utf8').catch(() => undefined);
  if (existsSync(done) && had === want) return;
  await install(path);
  // Written as a new file, never through a link left in its place; a failed write only means the
  // next turn installs again.
  await rm(stamp, { force: true })
    .then(() => writeFile(stamp, want, { flag: 'wx' }))
    .catch(() => {});
}

async function lockHash(path: string): Promise<string> {
  const hash = createHash('sha256');
  for (const name of ['pnpm-lock.yaml', 'pnpm-workspace.yaml'])
    hash.update(name).update(await readFile(join(path, name)).catch(() => Buffer.alloc(0)));
  return hash.digest('hex');
}

/**
 * The one rule for what writes in a change's worktree: coding, tests and fixes. Planning, design
 * and validation (and a loop chat, which has no change) work in the product's own folder.
 */
export function writesInChange(chat: Pick<Chat, 'work' | 'change'>): chat is {
  work: 'coding' | 'tests' | 'fixes';
  change: string;
} {
  return !!chat.change && ['coding', 'tests', 'fixes'].includes(chat.work);
}

export function workingTree(root: string, chat: Pick<Chat, 'work' | 'change'>): string {
  return chat.change && writesInChange(chat)
    ? resolve(root, '.ape', 'worktrees', chat.change)
    : resolve(root);
}

/** Only the approved version must match main; a later, unapproved draft need not be saved. */
export async function prototypeApprovalOnMain(root: string, change: string): Promise<boolean> {
  const record = readVersions(root, change);
  if (!record.approved) return true;
  try {
    const ref = await git(root, ['rev-parse', '--verify', 'main^{commit}']);
    await requireLegacyChangeAt(root, change, ref, git);
    const main = prototypeVersionsSchema.parse(
      JSON.parse(await git(root, ['show', `${ref}:./prototype/versions/${change}.json`])),
    );
    return sameApproval(record, main);
  } catch (error) {
    if (error instanceof MilestoneVersionsPending) throw error;
    return false;
  }
}

function sameApproval(expected: PrototypeVersions, actual: PrototypeVersions): boolean {
  const version = (entry: PrototypeVersions) =>
    entry.versions.find((item) => item.version === entry.approved?.version);
  return (
    expected.change === actual.change &&
    JSON.stringify(expected.approved) === JSON.stringify(actual.approved) &&
    JSON.stringify(version(expected)) === JSON.stringify(version(actual))
  );
}

function hasApproval(path: string, change: string, expected: PrototypeVersions): boolean {
  try {
    approvedVersion(path, change);
    return sameApproval(expected, readVersions(path, change));
  } catch (error) {
    if (error instanceof MilestoneVersionsPending) throw error;
    return false;
  }
}

async function readyApproval(
  root: string,
  path: string,
  change: string,
  viewer?: Pick<Viewer, 'name' | 'email'>,
): Promise<void> {
  const record = readVersions(root, change);
  if (!record.approved || hasApproval(path, change, record)) return;
  const result = await catchUpOne(root, change, undefined, viewer);
  if (!result.ok || !hasApproval(path, change, record)) throw chatError('chat.prototypeCatchUp');
}

/** One registered worktree per change, reused without resetting its files or branch. */
export async function ensureWorktree(
  root: string,
  change: string,
  install: Install = storeInstall(root),
  viewer?: Pick<Viewer, 'name' | 'email'>,
): Promise<string> {
  if (!CHANGE.test(change)) throw new Error(t('chat.change'));
  if (!(await prototypeApprovalOnMain(root, change))) throw chatError('chat.prototypeApproval');
  const names = await readdir(join(root, 'plan', 'changes'));
  const matches = names.filter((name) =>
    new RegExp(`^${change}-[a-z0-9]+(?:-[a-z0-9]+)*\\.md$`).test(name),
  );
  if (matches.length !== 1) throw new Error(t('chat.change'));
  const branch = `change/${matches[0]?.slice(0, -3)}`;
  const ape = plainPath(join(root, '.ape'));
  const parent = plainPath(join(ape, 'worktrees'));
  const path = plainPath(join(parent, change));
  const registered = await git(root, ['worktree', 'list', '--porcelain']);
  const entry = registered.split(/\r?\n\r?\n/).find((block) => {
    const value = /^worktree (.+)$/m.exec(block)?.[1]?.trim();
    return value && resolve(value) === resolve(path);
  });
  if (entry) {
    if (!entry.split(/\r?\n/).includes(`branch refs/heads/${branch}`))
      throw new Error(t('chat.change'));
    await readyApproval(root, path, change, viewer);
    await installed(path, install);
    return path;
  }
  const tip = await git(root, ['rev-parse', '--verify', `refs/heads/${branch}^{commit}`]).catch(
    () => undefined,
  );
  if (tip) await requireLegacyChangeAt(root, change, tip, git);
  await mkdir(parent, { recursive: true });
  await git(root, [
    'worktree',
    'add',
    '--quiet',
    ...(tip ? [] : ['-b', branch]),
    path,
    ...(tip ? [branch] : readVersions(root, change).approved ? ['main'] : []),
  ]);
  await readyApproval(root, path, change, viewer);
  await installed(path, install);
  return path;
}

/** A turn's worktree, ready: a failure becomes the person's message; after a Stop, nothing. */
export async function openWorktree(
  root: string,
  change: string,
  signal: AbortSignal,
  options: { worktree?: typeof ensureWorktree; install?: Install; environment?: NodeJS.ProcessEnv },
  person?: TurnPerson,
): Promise<void> {
  const install = options.install ?? storeInstall(root, options.environment);
  try {
    const viewer = person?.hosted ? person.identity.viewer : undefined;
    await (options.worktree ?? ensureWorktree)(root, change, (cwd) => install(cwd, signal), viewer);
  } catch (error) {
    if (signal.aborted) return;
    if (error instanceof MilestoneVersionsPending) throw new TranslatedChatError(error.message);
    if (
      error instanceof Error &&
      ['chat.prototypeApproval', 'chat.prototypeCatchUp'].some((key) => error.message === t(key))
    )
      throw error;
    throw error instanceof WorktreeInstallError
      ? chatError(error.key, { reason: error.reason })
      : chatError('chat.change');
  }
}
