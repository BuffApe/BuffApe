import { describe, expect, it } from 'vitest';
import { APPROVAL_KINDS, approvalSchema, isAiSignature } from './approvals.ts';

const signed = {
  by: 'person@example.test',
  at: '2026-12-04T12:00:00.000Z',
  commit: 'a'.repeat(40),
  fingerprint: 'report:data:design',
};
const ai = { model: 'a-model', reason: 'Every check passed and the critique has no P0.' };

describe('an AI approval (S4)', () => {
  it('is accepted only on a prototype version that names its agent', () => {
    const signature = { ...signed, agent: 'claude', ai };
    expect(approvalSchema.safeParse({ kind: 'prototype', signatures: [signature] }).success).toBe(
      true,
    );
    expect(isAiSignature(signature)).toBe(true);
    expect(isAiSignature(signed)).toBe(false);
  });

  it('is refused without its agent', () => {
    const signatures = [{ ...signed, ai }];
    expect(approvalSchema.safeParse({ kind: 'prototype', signatures }).success).toBe(false);
  });

  it.each(APPROVAL_KINDS.filter((kind) => kind !== 'prototype'))(
    'is refused on a %s approval',
    (kind) => {
      const signatures = [{ ...signed, agent: 'claude', ai }];
      expect(approvalSchema.safeParse({ kind, signatures }).success).toBe(false);
    },
  );
});
