import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ApprovalRefusal } from '../approval-rules.ts';
import { hostGit } from '../safe-git.ts';
import { t } from './messages.ts';
import { declaresMilestoneKey } from './milestone-membership.ts';

/** Always the one fixed sentence: a studio response may carry its message and nothing else. */
export class MilestoneVersionsPending extends ApprovalRefusal {
  constructor() {
    super(t('prototype.milestonePending'));
  }
}

export const milestoneKeyOfHeader = declaresMilestoneKey;

// AP1.2 adds point-of-use freshness; see docs/PROTOTYPE.md's refusal limit.
export function requireLegacyChange(root: string, change: string): void {
  if (!/^C-\d{3,}$/.test(change)) return;
  const directory = join(root, 'plan/changes');
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (!entry.name.startsWith(`${change}-`) || !entry.name.endsWith('.md')) continue;
    const path = join(directory, entry.name);
    let text: string;
    try {
      // Live follows a readable symlink; pinned refuses a tracked symlink.
      // Stat/read errors mean no readable change file here;
      // skip that entry so legacy record reads keep main's behavior.
      const file =
        entry.isFile() ||
        (entry.isSymbolicLink() && statSync(path, { throwIfNoEntry: false })?.isFile());
      if (!file) continue;
      text = readFileSync(path, 'utf8');
    } catch {
      continue;
    }
    requireLegacyHeader(text);
  }
}

function requireLegacyHeader(text: string): void {
  if (milestoneKeyOfHeader(text)) throw new MilestoneVersionsPending();
}

/** Read outside the approval adapters, which trim meaningful directory whitespace. */
async function gitPrefix(root: string): Promise<string> {
  return (await hostGit(root, ['rev-parse', '--show-prefix'])).replace(/\r?\n$/, '');
}

/** Read only this change's blobs from the same pinned source as its approval record. */
export async function requireLegacyChangeAt(
  root: string,
  change: string,
  ref: string,
  git: (cwd: string, args: string[], maxBuffer?: number) => Promise<string>,
): Promise<void> {
  if (!/^C-\d{3,}$/.test(change)) return;
  const prefix = `${await gitPrefix(root)}plan/changes/`;
  const files = await git(root, ['ls-tree', '-r', '-z', '-l', '--full-tree', ref, '--', prefix]);
  for (const entry of files.split('\0').filter(Boolean)) {
    const blob = /^(\d+) (\w+) ([a-f0-9]{40}|[a-f0-9]{64})\s+(\d+|-)\t([\s\S]+)$/.exec(entry);
    if (!blob) throw new Error();
    const [, mode, kind, , bytes, file] = blob;
    const name = file?.startsWith(prefix) ? file.slice(prefix.length) : '';
    if (!name.startsWith(`${change}-`) || !name.endsWith('.md') || name.includes('/')) continue;
    // Symlinked change files are rare; refusing pinned links is simple and safe.
    if (mode === '120000') throw new MilestoneVersionsPending();
    if (!['100644', '100755'].includes(mode ?? '')) continue;
    const size = Number(bytes);
    if (kind !== 'blob' || !Number.isSafeInteger(size) || size < 0) throw new Error();
    // A long legacy brief is valid; only this blob gets its exact-sized capture limit.
    requireLegacyHeader(await git(root, ['show', `${ref}:${file}`], size + 1));
  }
}
