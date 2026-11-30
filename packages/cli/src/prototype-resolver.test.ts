import type { PrototypeVersions } from '@buffcore/contracts/approvals';
import { expect, it } from 'vitest';
import { resolveVersions } from './commands/prototype/resolve-versions.ts';

const empty: PrototypeVersions = { change: 'C-001', versions: [] };
const legacy: PrototypeVersions = {
  change: 'C-001',
  versions: [
    {
      version: 1,
      commit: 'a'.repeat(40),
      report: 'r',
      data: 'd',
      design: 's',
      why: 'Draft',
      at: '2026-11-03T12:00:00.000Z',
    },
  ],
  approved: { version: 1, approval: { kind: 'prototype', signatures: [] } },
};

it.each([empty, legacy])('pure decision table: legacy returned unchanged %#', (record) => {
  const before = JSON.stringify(record);
  expect(resolveVersions('C-001', { legacy: record })).toBe(record);
  expect(JSON.stringify(record)).toBe(before);
});

it.each([empty, legacy])(
  'pure decision table: milestone history grants no approval %#',
  (record) => {
    const milestone = { ...record, milestone: 'M-001' };
    const before = JSON.stringify(milestone);
    expect(resolveVersions('C-001', { milestone })).toEqual({
      change: 'C-001',
      milestone: 'M-001',
      versions: record.versions,
    });
    expect(JSON.stringify(milestone)).toBe(before);
  },
);
