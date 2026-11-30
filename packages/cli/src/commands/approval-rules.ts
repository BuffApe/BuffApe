import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  APPROVAL_KINDS,
  type Approval,
  type ApprovalKind,
  type ApprovalRule,
  approvalHolds,
  approvalSchema,
  ruleDeadline,
  ruleSchema,
  type Signature,
  signerNamed,
} from '@buffcore/contracts/approvals';
import { createI18n } from '@buffcore/i18n';
import { parse } from 'yaml';
import { z } from 'zod';
import { en } from './approval-rules.en.ts';
import { es } from './approval-rules.es.ts';
import { MAIN_REF, mainCommitSync } from './main-ref.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
export const ruleT = (key: keyof typeof en, values?: Record<string, unknown>) =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
    values,
  );
export class ApprovalRefusal extends Error {}

const rulesSchema = z.partialRecord(z.enum([...APPROVAL_KINDS, 'merge']), ruleSchema.nullable());

/** Missing files and null entries preserve the single-person defaults. Bad files fail closed. */
export function approvalRule(
  root: string,
  kind: ApprovalKind | 'merge',
  main?: string,
): ApprovalRule | undefined {
  // Main's policy as committed, never through a `refs/replace` swap.
  const env = { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' };
  const git = (args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe', env }).trim();
  try {
    const committed =
      main ??
      (git(['for-each-ref', '--format=%(refname)', MAIN_REF]).split(/\r?\n/).includes(MAIN_REF)
        ? mainCommitSync(git)
        : undefined);
    if (committed) {
      const file = './plan/approvals.md';
      if (!git(['ls-tree', '--name-only', committed, '--', file])) return undefined;
      return ruleFromText(git(['show', `${committed}:${file}`]), kind);
    }
    const file = join(root, 'plan', 'approvals.md');
    return existsSync(file) ? ruleFromText(readFileSync(file, 'utf8'), kind) : undefined;
  } catch (error) {
    if (error instanceof ApprovalRefusal) throw error;
    throw new ApprovalRefusal(ruleT('approvals.config'));
  }
}

export function ruleFromText(text: string, kind: ApprovalKind | 'merge'): ApprovalRule | undefined {
  try {
    const front = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
    if (!front) throw new Error();
    const rules = rulesSchema.parse(parse(front[1] as string) ?? {});
    for (const [name, rule] of Object.entries(rules)) {
      if (rule && !['brand', 'prototype', 'release', 'places', 'merge'].includes(name))
        throw new ApprovalRefusal(ruleT('approvals.unsupported', { kind: name }));
    }
    return rules[kind] ?? undefined;
  } catch (error) {
    if (error instanceof ApprovalRefusal) throw error;
    throw new ApprovalRefusal(ruleT('approvals.config'));
  }
}

/** Shared by terminal and host doors; role evidence comes only from the host, never a body. */
export function signApproval(
  previous: Approval | undefined,
  kind: ApprovalKind,
  signature: Signature,
  rule?: ApprovalRule,
): Approval {
  const now = new Date(signature.at);
  const approval: Approval = previous ?? { kind, signatures: [], ...(rule ? { rule } : {}) };
  if (previous && approvalHolds(previous, now))
    throw new ApprovalRefusal(ruleT('approvals.complete'));
  if (approval.rule) {
    if (now.getTime() > ruleDeadline(approval.rule))
      throw new ApprovalRefusal(ruleT('approvals.deadline'));
    if (!signerNamed(approval.rule, signature.by, signature.role))
      throw new ApprovalRefusal(ruleT('approvals.signer'));
  }
  const first = approval.signatures[0];
  if (
    approval.kind !== kind ||
    (first &&
      ((!['brand', 'places'].includes(kind) && first.commit !== signature.commit) ||
        first.fingerprint !== signature.fingerprint))
  )
    throw new ApprovalRefusal(ruleT('approvals.artifact'));
  if (
    approval.signatures.some((s) => s.by.trim().toLowerCase() === signature.by.trim().toLowerCase())
  )
    throw new ApprovalRefusal(ruleT('approvals.duplicate'));
  // No-rule records keep BR27's exact shape.
  if (!approval.rule) delete signature.role;
  const signed = { ...approval, signatures: [...approval.signatures, signature] };
  if (!approvalSchema.safeParse(signed).success)
    throw new ApprovalRefusal(ruleT('approvals.artifact'));
  return signed;
}
