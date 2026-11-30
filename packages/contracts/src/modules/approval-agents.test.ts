import { describe, expect, it } from 'vitest';
import {
  APPROVAL_KINDS,
  type Approval,
  type ApprovalRule,
  approvalHolds,
  approvalSchema,
  signatureSchema,
} from './approvals.ts';

const now = new Date('2026-11-06T12:00:00.000Z');
const person = (by = 'person@example.test') => ({
  by,
  at: now.toISOString(),
  commit: 'a'.repeat(40),
  fingerprint: 'report:data:design',
});
const chosen = { ...person(), agent: 'codex' };

describe('an agent choosing for a person', () => {
  it('preserves old signatures and records the agent without replacing the person', () => {
    expect(signatureSchema.parse(person())).toEqual(person());
    expect(signatureSchema.parse(chosen)).toEqual(chosen);
    expect(signatureSchema.safeParse({ ...chosen, agent: '' }).success).toBe(false);
  });

  it.each(['release', 'money', 'plan'] as const)('refuses an agent-marked %s approval', (kind) => {
    for (const signatures of [[chosen], [chosen, person('other@example.test')]]) {
      expect(approvalSchema.safeParse({ kind, signatures }).success).toBe(false);
      expect(approvalHolds({ kind, signatures }, now)).toBe(false);
    }
    expect(approvalHolds({ kind, signatures: [person()] }, now)).toBe(true);
  });

  it.each(APPROVAL_KINDS)('counts agent choices only for the loop’s progress: %s', (kind) => {
    const record: Approval = { kind, signatures: [chosen] };
    expect(approvalHolds(record, now)).toBe(['brand', 'prototype'].includes(kind));
  });

  it('requires a person for a plan even when its named-person rule is met', () => {
    const record: Approval = {
      kind: 'plan',
      rule: { kind: 'one', of: [person().by] },
      signatures: [chosen, person()],
    };
    expect(approvalHolds(record, now)).toBe(false);
    expect(approvalHolds({ ...record, signatures: [person()] }, now)).toBe(true);
    expect(approvalSchema.parse({ kind: 'plan', signatures: [person()] }).kind).toBe('plan');
  });

  const rules: ApprovalRule[] = [
    { kind: 'one', of: [person().by] },
    { kind: 'two', of: [person().by, 'other@example.test'] },
    { kind: 'majority', of: [person().by, 'other@example.test'], by: '2026-11-06' },
    { kind: 'one', of: ['role:owner'] },
  ];
  it.each(rules)('does not substitute for a named person or role: $kind', (rule) => {
    const record: Approval = {
      kind: 'prototype',
      rule,
      signatures: [{ ...chosen, role: 'owner' }],
    };
    expect(approvalHolds(record, now)).toBe(false);
    record.signatures.push(person('other@example.test'));
    expect(approvalHolds(record, now)).toBe(false);
    record.signatures.push({ ...person(), role: 'owner' });
    expect(approvalHolds(record, now)).toBe(true);
  });

  it('does not let an agent’s artifact select the anchor for named people', () => {
    const record: Approval = {
      kind: 'prototype',
      rule: { kind: 'two', of: [person().by, 'other@example.test'] },
      signatures: [
        { ...chosen, fingerprint: 'agent-only', commit: 'b'.repeat(40) },
        person(),
        person('other@example.test'),
      ],
    };
    expect(approvalHolds(record, now)).toBe(true);
  });
});
