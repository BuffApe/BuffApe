import {
  type Approval,
  type ApprovalKind,
  approvalHolds,
  approvalSchema,
  type Signature,
} from '@buffcore/contracts/approvals';
import { type Viewer, viewerSchema } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { z } from 'zod';
import { en } from './approval-authority.en.ts';
import { es } from './approval-authority.es.ts';
import { authorityGit } from './authority-git.ts';

export type ApprovalArtifact = Readonly<{
  kind: ApprovalKind;
  version: Readonly<{ change: string; version: number }> | null;
  commit: string;
  fingerprint: string;
}>;
export type HostApprovalAnswer =
  | { allowed: false; code: string }
  | { allowed: true; approval: Approval | null };
export type HostApproval = (
  input: Readonly<{
    viewer: Readonly<Viewer>;
    artifact: ApprovalArtifact;
    /** `reopen` (S4): a person reopens an AI approval; a host that cannot answers not allowed. */
    action: 'approve' | 'check' | 'reopen';
    agent?: string;
    /** An AI approval (S4): the approver's model and reason, for the host to keep on its signature. */
    ai?: Signature['ai'];
    signal: AbortSignal;
  }>,
) => Promise<HostApprovalAnswer>;

/** Request/turn-owned capabilities; never serialized into a chat, prompt or signature file. */
export type ApprovalContext = Readonly<{
  approval: HostApproval;
  viewer: Readonly<Viewer>;
  agent?: string;
  ai?: Signature['ai'];
}>;
export function authorityFor(
  source: {
    approval?: HostApproval;
    identity?: { viewer: Viewer };
  },
  agent?: string,
): ApprovalContext | undefined {
  if (!source.approval) return;
  const viewer = viewerSchema.parse(source.identity?.viewer);
  if (Array.isArray(viewer.rights)) Object.freeze(viewer.rights);
  return Object.freeze({
    approval: source.approval,
    viewer: Object.freeze(viewer),
    ...(agent ? { agent } : {}),
  });
}

const messages = createI18n({ catalogs: [{ en, es }] });
export const authorityT = (key: keyof typeof en = 'ui.authority.refused') =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
  );
export const authorityMessage = (code: string) =>
  authorityT(code === 'approval_elsewhere' ? 'ui.authority.elsewhere' : 'ui.authority.refused');
export const authorityRefusal = (code: string) => ({
  status: 409,
  body: { code, error: authorityMessage(code) },
});
const refused = (code: string): HostApprovalAnswer => ({ allowed: false, code });
const verdict = z.discriminatedUnion('allowed', [
  z.strictObject({
    allowed: z.literal(false),
    code: z
      .string()
      .max(64)
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/),
  }),
  z.strictObject({ allowed: z.literal(true), approval: approvalSchema.nullable() }),
]);

/** Only plain person brand records may keep their approval commit across later commits. */
export function approvalBound(
  approval: Approval,
  artifact: ApprovalArtifact,
  root?: string,
): boolean {
  if (
    approval.kind !== artifact.kind ||
    approval.signatures.length === 0 ||
    approval.signatures.some(
      (s) =>
        s.fingerprint !== artifact.fingerprint ||
        (s.agent !== undefined &&
          (approval.rule !== undefined || !['brand', 'prototype'].includes(approval.kind))) ||
        // The look is a person's at every level: no agent's or AI's signature on a comp grant.
        (approval.kind === 'comp' && s.ai !== undefined),
    )
  )
    return false;
  if (approval.signatures.every((s) => s.commit === artifact.commit)) return true;
  if (
    !root ||
    artifact.kind !== 'brand' ||
    approval.rule !== undefined ||
    approval.signatures.some((s) => s.agent !== undefined) ||
    !approvalHolds(approval, new Date())
  )
    return false;
  try {
    return approval.signatures.every((s) => {
      authorityGit(root, ['merge-base', '--is-ancestor', s.commit, artifact.commit]);
      return true;
    });
  } catch {
    return false;
  }
}

function validated(
  answer: unknown,
  artifact: ApprovalArtifact,
  context: ApprovalContext,
  action: 'approve' | 'check',
  root?: string,
): HostApprovalAnswer {
  const parsed = verdict.safeParse(answer);
  if (!parsed.success) return refused('approval_authority_invalid');
  const result = parsed.data;
  if (!result.allowed || !result.approval) return result;
  const { approval } = result;
  const by = context.viewer.email ?? context.viewer.name;
  if (!approvalBound(approval, artifact, action === 'check' ? root : undefined))
    return refused('approval_authority_invalid');
  if (
    action === 'approve' &&
    !approval.signatures.some((s) => s.by === by && s.agent === context.agent)
  )
    return refused('approval_authority_invalid');
  return result;
}

/** Exactly one bounded call. Late settlements are consumed, never used or cached. */
async function bounded(
  context: ApprovalContext,
  artifact: ApprovalArtifact,
  action: 'approve' | 'check',
  root?: string,
): Promise<HostApprovalAnswer> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<HostApprovalAnswer>((done) => {
      timer = setTimeout(() => {
        done(refused('approval_authority_timeout'));
        controller.abort();
      }, 5_000);
    });
    const call = Promise.resolve()
      .then(() =>
        context.approval(
          Object.freeze({
            viewer: context.viewer,
            artifact,
            action,
            ...(context.agent ? { agent: context.agent } : {}),
            ...(context.ai ? { ai: context.ai } : {}),
            signal: controller.signal,
          }),
        ),
      )
      .then(
        (answer) => validated(answer, artifact, context, action, root),
        () => refused('approval_authority_error'),
      );
    return await Promise.race([call, timeout]);
  } catch {
    return refused('approval_authority_error');
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

export const sameArtifact = (a: ApprovalArtifact, b: ApprovalArtifact): boolean =>
  a.kind === b.kind &&
  a.commit === b.commit &&
  a.fingerprint === b.fingerprint &&
  a.version?.change === b.version?.change &&
  a.version?.version === b.version?.version;

export const authorityUnknown = (answer: HostApprovalAnswer): boolean =>
  !answer.allowed &&
  /^approval_(authority_(error|timeout|invalid)|artifact_changed)$/.test(answer.code);

export function artifactCurrent(
  expected: ApprovalArtifact | undefined,
  resolve: () => ApprovalArtifact,
): boolean {
  try {
    return expected !== undefined && sameArtifact(expected, resolve());
  } catch {
    return false;
  }
}

/** Re-resolve synchronously after the await, before returning a grant to the effect. */
export async function judge(
  context: ApprovalContext,
  resolve: () => ApprovalArtifact,
  action: 'approve' | 'check',
  root?: string,
): Promise<HostApprovalAnswer> {
  let artifact: ApprovalArtifact;
  try {
    const found = resolve();
    if (!['brand', 'prototype', 'release', 'places', 'comp'].includes(found.kind))
      return refused('approval_authority_invalid');
    // Approve the look is a person's: an agent, an Autopilot turn or an AI approver never asks.
    if (found.kind === 'comp' && (context.agent !== undefined || context.ai !== undefined))
      return refused('approval_person_only');
    artifact = Object.freeze({
      ...found,
      version: found.version ? Object.freeze({ ...found.version }) : null,
    });
  } catch {
    return refused('approval_artifact_changed');
  }
  const answer = await bounded(context, artifact, action, root);
  try {
    if (!sameArtifact(artifact, resolve())) return refused('approval_artifact_changed');
  } catch {
    return refused('approval_artifact_changed');
  }
  return answer;
}

export async function hostedApproval(context: ApprovalContext, resolve: () => ApprovalArtifact) {
  const answer = await judge(context, resolve, 'approve');
  return !answer.allowed
    ? authorityRefusal(answer.code)
    : answer.approval
      ? { status: 201, body: answer.approval }
      : { status: 202, body: null };
}
