import type { AssistantPlan } from '@buffcore/contracts/automation';
import { expect, it } from 'vitest';
import { type AskRow, approvalMatches, fingerprint } from './plan-record.ts';

it('accepts the operator signature but never an agent choice for the same exact plan', () => {
  const plan = { steps: [], approvalId: 'approval' } as unknown as AssistantPlan;
  plan.approval = {
    kind: 'plan',
    signatures: [
      {
        by: 'operator',
        at: '2026-11-06T12:00:00Z',
        commit: 'a'.repeat(40),
        fingerprint: fingerprint(plan),
      },
    ],
  };
  const row = { operatorId: 'operator', askPlan: plan } as AskRow;
  expect(approvalMatches(row)).toBe(true);
  const signature = plan.approval.signatures[0];
  if (!signature) throw new Error('fixture');
  signature.agent = 'codex';
  expect(approvalMatches(row)).toBe(false);
});
