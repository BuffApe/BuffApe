// An AI approval reaches the host (S4): the approver's agent, model and reason go with the request,
// and a host that ignores them still answers a valid approval.
import { expect, it } from 'vitest';
import { type HostApproval, hostedApproval } from './commands/ui/approval-authority.ts';

const COMMIT = 'a'.repeat(40);
const artifact = {
  kind: 'prototype' as const,
  version: { change: 'C-001', version: 1 },
  commit: COMMIT,
  fingerprint: 'r:d:h',
};
const viewer = {
  name: 'Sender',
  email: 'sender@example.test',
  role: 'owner',
  rights: 'all' as const,
};
const signature = {
  by: 'sender@example.test',
  at: '2026-12-03T00:00:00.000Z',
  commit: COMMIT,
  fingerprint: 'r:d:h',
  agent: 'claude',
};
const ai = { model: 'sonnet-5.5', reason: 'Looks finished.' };

it('sends the AI fields to the host, which may keep them on its signature', async () => {
  const seen: unknown[] = [];
  const approval: HostApproval = async (input) => {
    seen.push({ agent: input.agent, ai: input.ai });
    return { allowed: true, approval: { kind: 'prototype', signatures: [{ ...signature, ai }] } };
  };
  const result = await hostedApproval({ approval, viewer, agent: 'claude', ai }, () => artifact);
  expect(seen).toEqual([{ agent: 'claude', ai }]);
  expect(result.status).toBe(201);
  expect(result.body).toMatchObject({ signatures: [{ ai }] });
});

it('a host that ignores the AI fields still answers a valid approval', async () => {
  const approval: HostApproval = async () => ({
    allowed: true,
    approval: { kind: 'prototype', signatures: [signature] },
  });
  const result = await hostedApproval({ approval, viewer, agent: 'claude', ai }, () => artifact);
  expect(result.status).toBe(201);
});

it('a person approving through the host sends no AI fields', async () => {
  const seen: unknown[] = [];
  const approval: HostApproval = async (input) => {
    seen.push('ai' in input);
    return { allowed: true, approval: null };
  };
  await hostedApproval({ approval, viewer }, () => artifact);
  expect(seen).toEqual([false]);
});
