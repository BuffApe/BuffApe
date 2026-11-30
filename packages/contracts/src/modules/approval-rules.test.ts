import { assert, describe, expect, it } from 'vitest';
import {
  type Approval,
  type ApprovalRule,
  approvalHolds,
  approvalSchema,
  ruleSchema,
  signaturesMissing,
} from './approvals.ts';

const now = new Date('2026-11-03T12:00:00.000Z');
const people = ['a@example.test', 'b@example.test', 'c@example.test'];
const signature = (by: string) => ({
  by,
  at: now.toISOString(),
  commit: 'a'.repeat(40),
  fingerprint: 'r:d:s',
});
const approval = (rule: ApprovalRule | undefined, signers: string[]): Approval => ({
  kind: 'prototype',
  rule,
  signatures: signers.map(signature),
});

describe('approval rules', () => {
  it.each([
    [undefined, [], 1],
    [undefined, ['a@example.test'], 0],
    [{ kind: 'two', of: people }, ['a@example.test'], 1],
    [{ kind: 'two', of: people }, ['a@example.test', 'outsider@example.test'], 1],
    [{ kind: 'two', of: people }, ['a@example.test', 'b@example.test'], 0],
    [{ kind: 'majority', of: people, by: '2999-12-31' }, [], 2],
  ] as const)(
    'counts the signatures still missing: %j with %j needs %i',
    (rule, signers, missing) => {
      const record = {
        kind: 'prototype',
        signatures: signers.map(signature),
        ...(rule ? { rule } : {}),
      };
      expect(signaturesMissing(record as Approval, now)).toBe(missing);
      expect(approvalHolds(record as Approval, now)).toBe(missing === 0);
    },
  );
  it.each(['brand', 'places'] as const)(
    '%s records commits as audit while quorum still needs distinct people on one fingerprint',
    (kind) => {
      const record: Approval = {
        kind,
        rule: { kind: 'two', of: people },
        signatures: [signature(people[0] as string)],
      };
      expect(approvalHolds(record, now)).toBe(false);
      record.signatures.push({ ...signature(people[1] as string), commit: 'b'.repeat(40) });
      expect(approvalHolds(record, now)).toBe(true);
      record.signatures[1] = { ...signature(people[1] as string), fingerprint: 'other' };
      expect(approvalHolds(record, now)).toBe(false);
    },
  );
  it('keeps the existing schema and one-signature behavior without a rule', () => {
    const old = { kind: 'prototype', signatures: [signature('anyone')] };
    expect(approvalSchema.parse(old)).toEqual(old);
    expect(approvalHolds(approval(undefined, ['anyone']), now)).toBe(true);
    expect(approvalHolds(approval(undefined, []), now)).toBe(false);
  });

  it('one needs one named person', () => {
    const rule = ruleSchema.parse({ kind: 'one', of: people });
    expect(approvalHolds(approval(rule, [people[0] as string]), now)).toBe(true);
    expect(approvalHolds(approval(rule, ['outsider@example.test']), now)).toBe(false);
  });

  it('a rule with no signatures yet, or asked about an invalid time, does not hold', () => {
    const rule = ruleSchema.parse({ kind: 'one', of: people });
    expect(approvalHolds(approval(rule, []), now)).toBe(false);
    expect(approvalHolds(approval(rule, [people[0] as string]), new Date(Number.NaN))).toBe(false);
  });

  it('two needs distinct people, counting case and whitespace variants only once', () => {
    const rule = ruleSchema.parse({ kind: 'two', of: people });
    expect(approvalHolds(approval(rule, people.slice(0, 2)), now)).toBe(true);
    for (const signers of [
      people.slice(0, 1),
      ['a@example.test', ' A@example.test '],
      ['a@example.test', 'unknown@example.test'],
    ])
      expect(approvalHolds(approval(rule, signers), now)).toBe(false);
  });

  it('majority needs more than half the distinct electorate before the deadline', () => {
    const rule = ruleSchema.parse({
      kind: 'majority',
      of: [...people, people[0]],
      by: now.toISOString(),
    });
    expect(approvalHolds(approval(rule, people.slice(0, 2)), now)).toBe(true);
    expect(approvalHolds(approval(rule, people.slice(0, 1)), now)).toBe(false);
    expect(approvalHolds(approval(rule, people), new Date(now.getTime() + 1))).toBe(true);
    const even = { ...rule, of: [...people, 'd@example.test'] };
    expect(approvalHolds(approval(even, people.slice(0, 2)), now)).toBe(false);
    expect(approvalHolds(approval(even, people), now)).toBe(true);
  });

  it('date-only deadlines include the UTC day without expiring timely signatures', () => {
    const record = approval({ kind: 'majority', of: people, by: '2026-11-03' }, people);
    expect(approvalHolds(record, new Date('2026-11-03T23:59:59.999Z'))).toBe(true);
    expect(approvalHolds(record, new Date('2026-11-04T00:00:00Z'))).toBe(true);
    record.signatures = record.signatures.map((s) => ({ ...s, at: '2026-11-04T00:00:00Z' }));
    expect(approvalHolds(record, new Date('2026-11-04T00:00:00Z'))).toBe(false);
  });

  it('counts only timely signatures and cannot complete a late majority', () => {
    const record = approval(
      { kind: 'majority', of: people, by: now.toISOString() },
      people.slice(0, 2),
    );
    assert(record.signatures[1]);
    record.signatures[1].at = '2026-11-03T12:00:00.001Z';
    expect(approvalHolds(record, new Date('2026-11-04T00:00:00Z'))).toBe(false);
  });

  it('brand signatures share a fingerprint while recording separate commits', () => {
    const record = approval({ kind: 'two', of: people }, people.slice(0, 2));
    record.kind = 'brand';
    assert(record.signatures[1]);
    record.signatures[1].commit = 'b'.repeat(40);
    expect(approvalHolds(record, now)).toBe(true);
    record.signatures[1].fingerprint = 'another brand';
    expect(approvalHolds(record, now)).toBe(false);
  });

  it('keeps case-sensitive role names distinct in the majority electorate', () => {
    const record = approval(
      {
        kind: 'majority',
        of: ['role:Maintainer', 'role:maintainer', ...people.slice(0, 2)],
        by: '2026-11-03',
      },
      people.slice(0, 2),
    );
    expect(approvalHolds(record, now)).toBe(false);
    record.signatures.push({ ...signature('Cleo'), role: 'Maintainer' });
    expect(approvalHolds(record, now)).toBe(true);
  });

  it('roles need recorded membership, never a role-shaped signer name', () => {
    const record = approval({ kind: 'two', of: ['role:maintainer'] }, people.slice(0, 2));
    expect(approvalHolds(record, now)).toBe(false);
    const signed = {
      ...record,
      signatures: record.signatures.map((s) => ({ ...s, role: 'maintainer' })),
    };
    expect(approvalSchema.parse(signed)).toEqual(signed);
    expect(approvalHolds(signed, now)).toBe(true);
    assert(signed.signatures[1]);
    signed.signatures[1].role = 'reviewer';
    expect(approvalHolds(signed, now)).toBe(false);
    expect(
      approvalHolds(approval({ kind: 'one', of: ['role:maintainer'] }, ['role:maintainer']), now),
    ).toBe(false);
  });

  it.each(['commit', 'fingerprint', 'at'] as const)(
    'does not pool a different artifact or future signature (%s)',
    (field) => {
      const record = approval({ kind: 'two', of: people }, people.slice(0, 2));
      assert(record.signatures[1]);
      record.signatures[1][field] =
        field === 'commit' ? 'b'.repeat(40) : field === 'at' ? '2026-11-04T00:00:00Z' : 'other';
      expect(approvalHolds(record, now)).toBe(false);
    },
  );

  it.each([
    { kind: 'three', of: people },
    { kind: 'one', of: [] },
    { kind: 'two', of: ['name'] },
    { kind: 'one', of: ['role:'] },
    { kind: 'majority', of: people },
    { kind: 'majority', of: people, by: '2026-02-30' },
    { kind: 'one', of: people, by: '2026-11-03' },
    { kind: 'two', of: people, extra: true },
    { kind: 'majority', of: people, by: '2026-11-03', extra: true },
  ])('refuses malformed rules %j', (rule) => {
    expect(ruleSchema.safeParse(rule).success).toBe(false);
  });
});
