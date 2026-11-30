import { expect, it } from 'vitest';
import { signApproval } from './commands/approval-rules.ts';

const signature = {
  by: 'person@example.test',
  at: '2026-11-06T12:00:00Z',
  commit: 'a'.repeat(40),
  fingerprint: 'artifact',
};

it.each(['release', 'money'] as const)('refuses an agent at the %s signing entry point', (kind) => {
  expect(() => signApproval(undefined, kind, { ...signature, agent: 'codex' })).toThrow();
  expect(signApproval(undefined, kind, { ...signature })).toEqual({
    kind,
    signatures: [signature],
  });
});

it('continues recording an agent choice for the pre-production brand', () => {
  const agent = { ...signature, agent: 'codex' };
  expect(signApproval(undefined, 'brand', agent)).toEqual({ kind: 'brand', signatures: [agent] });
});
