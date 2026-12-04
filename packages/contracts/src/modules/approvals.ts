import { z } from 'zod';

/** What an approval is of: one format for each that never passes by itself (BC-D39). */
export const APPROVAL_KINDS = [
  'prototype',
  'brand',
  'release',
  'money',
  'plan',
  'places',
  'comp',
] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];
/** Kinds only a person signs, at every level: an agent's signature never counts or is kept. */
const PERSON_ONLY: readonly string[] = ['release', 'money', 'plan', 'comp'];

const sha = z.string().regex(/^[0-9a-f]{40}$/);

/** One person's approval: who (git's user.email), when, the commit and what was looked at. */
export const signatureSchema = z.object({
  by: z.string().min(1),
  at: z.iso.datetime(),
  commit: sha,
  fingerprint: z.string().min(1),
  /** Only a signed-in host supplies role membership; local Git cannot claim it. */
  role: z.string().min(1).optional(),
  /** Set when the studio signed at Autopilot for `by` (BC-D44): the agent whose choice this was. Release, money, plan and comp approvals are a person's. */
  agent: z.string().min(1).optional(),
  /**
   * An AI approval (S4): a fresh approver turn signed this prototype version at Autopilot, never a
   * person. `agent` names the approver's CLI agent; here its model and its one-line reason.
   */
  ai: z
    .object({ model: z.string().min(1).optional(), reason: z.string().trim().min(1).max(300) })
    .strict()
    .optional(),
});
export type Signature = z.infer<typeof signatureSchema>;

const members = z.array(z.union([z.email(), z.string().regex(/^role:[^\s:]+$/)])).min(1);
export const ruleSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('one'), of: members }).strict(),
  z.object({ kind: z.literal('two'), of: members }).strict(),
  z
    .object({
      kind: z.literal('majority'),
      of: members,
      by: z.union([z.iso.date(), z.iso.datetime()]),
    })
    .strict(),
]);
export type ApprovalRule = z.infer<typeof ruleSchema>;

export const approvalSchema = z
  .object({
    kind: z.enum(APPROVAL_KINDS),
    signatures: z.array(signatureSchema).min(1),
    rule: ruleSchema.optional(),
  })
  .refine(
    ({ kind, signatures }) =>
      !PERSON_ONLY.includes(kind) || signatures.every((s) => s.agent === undefined),
  )
  // Only a prototype version is approved by AI, and an AI approval always names its agent.
  .refine(({ kind, signatures }) =>
    signatures.every((s) => !s.ai || (kind === 'prototype' && s.agent !== undefined)),
  );
export type Approval = z.infer<typeof approvalSchema>;

/** Whether a signature is an AI approval (S4), shown and audited apart from a person's. */
export const isAiSignature = (signature: Signature): boolean => signature.ai !== undefined;

/** A studio choice can be replaced. A person's signature, including a partial rule, cannot. */
export const isAgentChoice = (approval: Approval | undefined): boolean =>
  !!approval &&
  !approval.rule &&
  approval.signatures.length > 0 &&
  approval.signatures.every((signature) => signature.agent !== undefined);

export const signerNamed = (rule: ApprovalRule, by: string, role?: string): boolean =>
  rule.of.some((member) =>
    member.startsWith('role:')
      ? role !== undefined && member === `role:${role}`
      : member.toLowerCase() === by.trim().toLowerCase(),
  );

/** Date-only deadlines include that whole UTC day. */
export const ruleDeadline = (rule: ApprovalRule): number =>
  rule.kind === 'majority'
    ? Date.parse(rule.by.length === 10 ? `${rule.by}T23:59:59.999Z` : rule.by)
    : Number.POSITIVE_INFINITY;

/** Count people once on the same artifact. A plan approval is a person's, at every level. */
export function approvalHolds(approval: Approval, now: Date): boolean {
  return signaturesMissing(approval, now) === 0;
}

/** How many more people the approval needs before it holds: 0 once it holds. */
export function signaturesMissing(approval: Approval, now: Date): number {
  const { needed, signed } = signatureCount(approval, now);
  return Math.max(0, needed - signed);
}

/** The people the approval needs, and how many of them count as signed, as `approvalHolds` counts. */
export function signatureCount(approval: Approval, now: Date): { needed: number; signed: number } {
  const { rule, kind } = approval;
  const refused =
    PERSON_ONLY.includes(kind) &&
    approval.signatures.some((signature) => signature.agent !== undefined);
  const signatures = approval.signatures.filter(
    (signature) =>
      signature.agent === undefined || (!rule && ['brand', 'prototype'].includes(kind)),
  );
  if (!rule) return { needed: 1, signed: !refused && signatures.length > 0 ? 1 : 0 };
  const electorate = new Set(
    rule.of.map((member) => (member.startsWith('role:') ? member : member.toLowerCase())),
  ).size;
  const needed = rule.kind === 'one' ? 1 : rule.kind === 'two' ? 2 : Math.floor(electorate / 2) + 1;
  const deadline = ruleDeadline(rule);
  const first = signatures[0];
  if (refused || !first || !Number.isFinite(now.getTime())) return { needed, signed: 0 };
  const signers = new Set(
    signatures
      .filter(
        (s) =>
          signerNamed(rule, s.by, s.role) &&
          (['brand', 'places'].includes(kind) || s.commit === first.commit) &&
          s.fingerprint === first.fingerprint &&
          Date.parse(s.at) <= Math.min(now.getTime(), deadline),
      )
      .map((s) => s.by.trim().toLowerCase()),
  );
  return { needed, signed: signers.size };
}

/** One version of a change's prototype: a commit and the fingerprints of what it showed. */
export const prototypeVersionSchema = z.object({
  version: z.number().int().positive(),
  commit: sha,
  /** sha256 of the commit's snapshot `report.json`, `data.json`, and the report's design hash. */
  report: z.string(),
  data: z.string(),
  design: z.string(),
  why: z.string().min(1),
  at: z.iso.datetime(),
});
export type PrototypeVersion = z.infer<typeof prototypeVersionSchema>;

const versionApprovalSchema = z.object({
  version: z.number().int().positive(),
  approval: approvalSchema,
  /** Set when a person reopened this AI approval (S4): who and when. */
  reopened: z
    .object({ by: z.string().min(1), at: z.iso.datetime() })
    .strict()
    .optional(),
});

/**
 * `prototype/versions/<change>.json`: a change's versions and the one approval in force. A newer
 * version's signatures wait in `pending` until they hold under the rule; then one write moves the
 * replaced approval to `superseded` (kept, oldest first) and the new one takes its place.
 */
export const prototypeVersionsSchema = z.object({
  change: z.string().regex(/^C-\d{3,}$/),
  versions: z.array(prototypeVersionSchema),
  approved: versionApprovalSchema.optional(),
  pending: versionApprovalSchema.optional(),
  superseded: z.array(versionApprovalSchema).optional(),
});
export type PrototypeVersions = z.infer<typeof prototypeVersionsSchema>;

/** Opt-in identity; a roadmap title is not a milestone key. */
export const milestoneKeySchema = z.string().regex(/^M-\d{3}$/);

/** Frozen membership is derived from the source commit, then checked again at every use. */
export const milestonePrototypeVersionSchema = prototypeVersionSchema
  .extend({
    covers: z.array(z.string().regex(/^C-\d{3,}$/)),
    approval: approvalSchema.optional(),
  })
  .strict()
  // A milestone's approval is a person's: never an AI approval (S4).
  .refine(({ approval }) => !approval?.signatures.some((s) => s.ai !== undefined));
export type MilestonePrototypeVersion = z.infer<typeof milestonePrototypeVersionSchema>;

/** `prototype/versions/milestones/M-NNN.json`: history, with each approval kept on its version. */
export const milestonePrototypeVersionsSchema = z
  .strictObject({
    milestone: milestoneKeySchema,
    versions: z.array(milestonePrototypeVersionSchema),
  })
  .refine(({ versions }) => {
    let previous = 0;
    for (const entry of versions) {
      if (entry.version <= previous || new Set(entry.covers).size !== entry.covers.length)
        return false;
      previous = entry.version;
    }
    return true;
  });
export type MilestonePrototypeVersions = z.infer<typeof milestonePrototypeVersionsSchema>;
