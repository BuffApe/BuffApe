import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Approval,
  approvalHolds,
  approvalSchema,
  signerNamed,
} from '@buffcore/contracts/approvals';
import { createI18n } from '@buffcore/i18n';
import { ApprovalRefusal, approvalRule, ruleT, signApproval } from '../approval-rules.ts';
import { t as checkT } from './command-environment.en.ts';
import { en } from './release-approval.en.ts';
import { es } from './release-approval.es.ts';
import type { UiAnswer } from './routes.ts';
import { snapshotProblem, snapshotTarget } from './snapshot-evidence.ts';
import { snapshotGateText } from './snapshot-view.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
export const releaseT = (key: keyof typeof en) =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
  );
const git = (root: string, args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: 'pipe',
    windowsHide: true,
  }).trim();

function releaseFile(root: string): string {
  return join(
    git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']),
    'ape-release-approval.json',
  );
}

function readRelease(root: string, commit: string): Approval | undefined {
  const file = releaseFile(root);
  if (!existsSync(file)) return undefined;
  let record: Approval;
  try {
    record = approvalSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    throw new ApprovalRefusal(releaseT('ui.release.record'));
  }
  const rule = approvalRule(root, 'release');
  return record.kind === 'release' &&
    record.signatures.every(
      (signature) => signature.commit === commit && signature.fingerprint === commit,
    ) &&
    JSON.stringify(record.rule) === JSON.stringify(rule)
    ? record
    : undefined;
}

function localSigner(root: string): string {
  try {
    return git(root, ['config', '--get', 'user.email']);
  } catch (error) {
    if ((error as { status?: number }).status === 1) return '';
    throw error;
  }
}

/** Only the guarded approval route calls this; no agent or MCP approval door exists. */
export function releaseApproval(root: string, signer?: string, role?: string): UiAnswer {
  try {
    const by = signer ?? localSigner(root);
    if (!by.trim()) return { status: 400, body: { error: releaseT('ui.release.identity') } };
    const target = snapshotTarget(root);
    const problem = snapshotProblem(target);
    if (problem) return { status: 409, body: { error: snapshotGateText(target.commit, problem) } };
    root = target.root;
    const commit = target.commit;
    const rule = approvalRule(root, 'release');
    if (rule && !signerNamed(rule, by, role)) throw new ApprovalRefusal(ruleT('approvals.signer'));
    const previous = readRelease(root, commit);
    if (previous && approvalHolds(previous, new Date())) return { status: 200, body: previous };
    const record = signApproval(
      previous,
      'release',
      {
        by: by.trim(),
        at: new Date().toISOString(),
        commit,
        fingerprint: commit,
        ...(role ? { role } : {}),
      },
      rule,
    );
    const file = releaseFile(root);
    const temporary = `${file}.${randomUUID()}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`);
    renameSync(temporary, file);
    return approvalHolds(record, new Date())
      ? { status: 201, body: record }
      : { status: 409, body: { error: releaseT('ui.release.waiting') } };
  } catch (error) {
    return {
      status: 409,
      body: {
        error:
          error instanceof ApprovalRefusal ? error.message : checkT('checks.snapshot.definition'),
      },
    };
  }
}

/** Fail closed on absent, malformed, expired or stale records, before a child can start. */
export function releaseHolds(root: string): boolean {
  try {
    const record = readRelease(root, git(root, ['rev-parse', '--verify', 'HEAD']));
    return !!record && approvalHolds(record, new Date());
  } catch {
    return false;
  }
}
