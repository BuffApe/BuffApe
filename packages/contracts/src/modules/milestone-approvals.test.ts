import { describe, expect, it } from 'vitest';
import { milestoneKeySchema, milestonePrototypeVersionsSchema } from './approvals.ts';
import { studioStateSchema } from './workbench-studio.ts';

const version = {
  version: 1,
  commit: 'a'.repeat(40),
  report: 'r',
  data: 'd',
  design: 's',
  why: 'First journey',
  at: '2026-11-03T12:00:00.000Z',
  covers: ['C-001'],
};
const approval = {
  kind: 'prototype',
  signatures: [
    {
      by: 'person@example.test',
      at: version.at,
      commit: version.commit,
      fingerprint: 'r:d:s',
    },
  ],
};
const record = { milestone: 'M-001', versions: [version] };

describe('milestone prototype records', () => {
  it('keeps numbered history and an optional approval on each version', () => {
    const history = {
      ...record,
      versions: [
        { ...version, approval },
        { ...version, version: 2, approval },
        { ...version, version: 3 },
      ],
    };
    expect(milestonePrototypeVersionsSchema.parse(history)).toEqual(history);
  });
  it.each(['C-001', 'M-1', 'M-0001', 'm-001', 'M-xyz', '../M-001', 'M-001-title', 'M-001\n'])(
    'rejects %s',
    (milestone) => {
      expect(milestoneKeySchema.safeParse(milestone).success).toBe(false);
      expect(milestonePrototypeVersionsSchema.safeParse({ ...record, milestone }).success).toBe(
        false,
      );
    },
  );
  it('accepts no versions and an empty covered set', () => {
    expect(milestonePrototypeVersionsSchema.parse({ ...record, versions: [] }).versions).toEqual(
      [],
    );
    expect(
      milestonePrototypeVersionsSchema.parse({ ...record, versions: [{ ...version, covers: [] }] })
        .versions[0]?.covers,
    ).toEqual([]);
  });
  it.each([
    [version, version],
    [{ ...version, version: 2 }, version],
    [{ ...version, covers: ['C-001', 'C-001'] }],
    [{ ...version, covers: ['M-001'] }],
    [{ ...version, version: 0 }],
    [{ ...version, commit: 'abc' }],
    [{ ...version, approval: { kind: 'prototype', signatures: [] } }],
    [{ ...version, approved: true }],
  ])('refuses ambiguous or malformed history %#', (...versions) => {
    expect(milestonePrototypeVersionsSchema.safeParse({ ...record, versions }).success).toBe(false);
  });
  it('has no mutable status or per-record approved pointer', () => {
    expect(
      milestonePrototypeVersionsSchema.safeParse({ ...record, approved: { version: 1, approval } })
        .success,
    ).toBe(false);
    expect(
      milestonePrototypeVersionsSchema.safeParse({ ...record, status: 'approved' }).success,
    ).toBe(false);
  });
  it('a studio row may name its milestone; an old row without one still parses', () => {
    const row = { change: 'C-001', versions: [] };
    const state = (versions: unknown[]) => studioStateSchema.shape.versions.safeParse(versions);
    expect(state([row]).data).toEqual([row]);
    expect(state([{ ...row, milestone: 'M-002' }]).data?.[0]?.milestone).toBe('M-002');
    expect(state([{ ...row, milestone: 'Milestone two' }]).success).toBe(false);
  });
});
