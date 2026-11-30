import { describe, expect, it } from 'vitest';
import {
  APPROVAL_KINDS,
  approvalSchema,
  prototypeVersionsSchema,
  signatureSchema,
} from './approvals.ts';

const signature = {
  by: 'person@example.test',
  at: '2026-11-03T12:00:00.000Z',
  commit: 'a'.repeat(40),
  fingerprint: 'report:data:design',
};

describe('approval records', () => {
  it('shares one signature format across all approval kinds', () => {
    for (const kind of APPROVAL_KINDS)
      expect(approvalSchema.parse({ kind, signatures: [signature] }).kind).toBe(kind);
  });
  it.each(['abc1234', 'g'.repeat(40), 'A'.repeat(40), 'a'.repeat(41)])(
    'refuses bad sha %s',
    (commit) => {
      expect(signatureSchema.safeParse({ ...signature, commit }).success).toBe(false);
    },
  );
  it('refuses an empty signatures list', () => {
    expect(approvalSchema.safeParse({ kind: 'prototype', signatures: [] }).success).toBe(false);
  });
  it('reads a version and its approval, requiring full commit hashes for versions too', () => {
    const version = {
      version: 1,
      commit: signature.commit,
      report: 'r',
      data: 'd',
      design: 's',
      why: 'Simpler journey',
      at: signature.at,
    };
    const record = {
      change: 'C-012',
      versions: [version],
      approved: { version: 1, approval: { kind: 'prototype', signatures: [signature] } },
    };
    expect(prototypeVersionsSchema.parse(record)).toEqual(record);
    expect(
      prototypeVersionsSchema.safeParse({ ...record, versions: [{ ...version, commit: 'bad' }] })
        .success,
    ).toBe(false);
  });
});
