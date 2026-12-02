// Approve the look: the guarded approval route's door for the comp. A person's only, at every level;
// there is no agent, MCP or Autopilot door, and `approveComp` refuses an agent's name. The record is
// saved as its own isolated commit, as a version approval is (`saveApprovalRecord`).
import { ApprovalRefusal } from '../approval-rules.ts';
import { newestComp } from '../prototype/comp.ts';
import { approveComp, COMP_FILE } from '../prototype/comp-record.ts';
import { compT } from '../prototype/comp-words.ts';
import { VersionRefusal } from '../prototype/versions.ts';
import { hostGit } from '../safe-git.ts';
import type { ApprovalArtifact } from './approval-authority.ts';
import { HostSaveRefusal, type SaveSource } from './host-save.ts';
import type { UiAnswer } from './routes.ts';
import { saveApprovalRecord } from './save-route.ts';

const git = async (root: string, args: string[]) => (await hostGit(root, args)).trim();

export async function compApproval(
  root: string,
  fingerprint: string,
  signer?: string,
  role?: string,
  agent?: string,
  source?: SaveSource,
): Promise<UiAnswer> {
  if (agent !== undefined) return { status: 409, body: { error: compT('comp.person') } };
  const by = signer ?? (await git(root, ['config', 'user.email']).catch(() => ''));
  if (!by) return { status: 400, body: { error: compT('comp.identity') } };
  const commit = await git(root, ['rev-parse', '--verify', 'HEAD']).catch(() => null);
  if (!commit) return { status: 409, body: { error: compT('comp.commitFirst') } };
  try {
    const record = await saveApprovalRecord(
      root,
      COMP_FILE,
      (write = true) => approveComp(root, { by, commit, fingerprint, role }, write),
      by,
      undefined,
      source,
    );
    return { status: 201, body: record.approval };
  } catch (error) {
    if (error instanceof HostSaveRefusal) return { status: 409, body: error.result() };
    if (error instanceof ApprovalRefusal || error instanceof VersionRefusal)
      return { status: 409, body: { error: error.message } };
    throw error;
  }
}

/** What a host's authority judges: the comp the page showed, at the commit checked out. */
export async function compResolver(
  root: string,
  fingerprint: string,
): Promise<() => ApprovalArtifact> {
  const commit = await git(root, ['rev-parse', '--verify', 'HEAD']);
  return () => {
    if (newestComp(root)?.fingerprint !== fingerprint) throw new Error();
    return { kind: 'comp', version: null, commit, fingerprint };
  };
}
