// Approve the look: the guarded approval route's door for the comp. A person's only, at every level;
// there is no agent, MCP or Autopilot door, and `approveComp` refuses an agent's name. The record is
// saved as its own isolated commit, as a version approval is (`saveApprovalRecord`).
import type { Approval } from '@buffcore/contracts/approvals';
import { ApprovalRefusal } from '../approval-rules.ts';
import { type CompSnapshot, newestComp } from '../prototype/comp.ts';
import {
  approveComp,
  COMP_FILE,
  type CompRecord,
  compApproved,
  compGrantRecord,
} from '../prototype/comp-record.ts';
import { compT } from '../prototype/comp-words.ts';
import { VersionRefusal } from '../prototype/versions.ts';
import { hostGit } from '../safe-git.ts';
import {
  type ApprovalArtifact,
  type ApprovalContext,
  authorityMessage,
  authorityRefusal,
  judge,
} from './approval-authority.ts';
import { HostSaveRefusal, type SaveSource, saveRefused } from './host-save.ts';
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
  context?: ApprovalContext,
): Promise<UiAnswer> {
  if (agent !== undefined || context?.agent !== undefined || context?.ai !== undefined)
    return { status: 409, body: { error: compT('comp.person') } };
  const by = signer ?? (await git(root, ['config', 'user.email']).catch(() => ''));
  if (!by) return { status: 400, body: { error: compT('comp.identity') } };
  const commit = await git(root, ['rev-parse', '--verify', 'HEAD']).catch(() => null);
  if (!commit) return { status: 409, body: { error: compT('comp.commitFirst') } };
  try {
    // Under a host's authority the host decides, once; its grant is recorded as the studio's own.
    const resolve = context ? await compResolver(root, fingerprint) : undefined;
    const answer = context && resolve ? await judge(context, resolve, 'approve') : undefined;
    if (answer && !answer.allowed) return authorityRefusal(answer.code);
    if (answer?.allowed && !answer.approval) return { status: 202, body: null };
    const granted = answer?.allowed ? answer.approval : null;
    const record = await saveApprovalRecord(
      root,
      COMP_FILE,
      (write = true) =>
        granted
          ? compGrantRecord(root, granted, write)
          : approveComp(root, { by, commit, fingerprint, role }, write),
      by,
      undefined,
      source,
      resolve &&
        (() => {
          try {
            resolve();
          } catch {
            throw saveRefused('save_artifact_changed');
          }
        }),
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

/**
 * Under a host's authority the comp read says approved only when the host confirms the grant the
 * record names (`action: 'check'`); a refusal, error or timeout leaves it unapproved, with the reason.
 */
export async function hostedComp(
  root: string,
  record: CompRecord | undefined,
  comp: CompSnapshot | undefined,
  context: ApprovalContext,
): Promise<{ approved: boolean; approval: Approval | null; approvalRefusal?: string }> {
  const commit = record?.approval.signatures[0]?.commit;
  if (!record || !comp || !commit) return { approved: false, approval: null };
  const fingerprint = comp.fingerprint;
  const answer = await judge(
    context,
    () => {
      if (newestComp(root)?.fingerprint !== fingerprint) throw new Error();
      return { kind: 'comp', version: null, commit, fingerprint };
    },
    'check',
    root,
  );
  if (!answer.allowed)
    return { approved: false, approval: null, approvalRefusal: authorityMessage(answer.code) };
  if (!answer.approval) return { approved: false, approval: null };
  const held = { folder: record.folder, approval: answer.approval };
  return { approved: compApproved(held, comp), approval: answer.approval };
}
