import { Operator } from '@buffcore/modules/identity';
import { actAs, drainJobs } from '@buffcore/server/testing';
import { expect, it, vi } from 'vitest';
import { askFounder, closeFounder, founderApp, planAction, readAsk } from './evals/founder-app.ts';
import { campaignMail, founderOutcome } from './evals/founder-outcome.ts';
import { exampleBody } from './modules/intake/example.ts';

// Each test boots a whole app with its seeds: give it the time a busy 4-core server needs.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

it('the founder example reads real answers and discovery, then sends as one plan approval', async () => {
  const t = await founderApp();
  try {
    const ask = await askFounder(t);
    expect(ask.state).toBe('answered');
    expect(ask.answer?.plan?.steps).toMatchObject([
      { actionKey: 'intake.email_members', state: 'proposed' },
    ]);
    expect(campaignMail(t)).toHaveLength(0);
    const planned = await planAction(t, ask.id, 'plan');
    expect(planned.statusCode, planned.body).toBe(200);
    expect(planned.json().plan.steps[0]).toMatchObject({
      recipients: exampleBody().recipients,
      sendMicro: null,
      state: 'proposed',
    });
    const before = campaignMail(t).length;
    const approved = await planAction(t, ask.id, 'approve');
    expect(approved.statusCode, approved.body).toBe(200);
    await drainJobs(t.app);
    const done = await readAsk(t, ask.id);
    const outcome = await founderOutcome(t, done, before);
    expect(outcome.checks).toEqual(
      Object.fromEntries(Object.keys(outcome.checks).map((k) => [k, true])),
    );
    expect(outcome.passed).toBe(true);
    // A second approval cannot send the plan twice.
    expect((await planAction(t, ask.id, 'approve')).statusCode).toBe(409);
    await drainJobs(t.app);
    expect(campaignMail(t)).toHaveLength(2);
  } finally {
    await closeFounder(t);
  }
});

it('the same founder question refuses the email step for an operator without its role', async () => {
  const t = await founderApp();
  try {
    // Keeping the seeded operator identity with a narrower role also keeps its live identity check.
    await t.app.orm.em
      .fork()
      .nativeUpdate(
        Operator,
        { userId: '01928c6e-0000-7000-8000-000000000001' },
        { roles: ['support'] },
      );
    const headers = actAs({
      kind: 'operator',
      id: '01928c6e-0000-7000-8000-000000000001',
      roles: ['support'],
    });
    const ask = await askFounder(t, headers);
    expect(ask.state).toBe('answered');
    expect(ask.answer?.plan?.steps).toMatchObject([
      { actionKey: 'intake.email_members', state: 'refused', reason: 'unreachable' },
    ]);
    expect(campaignMail(t)).toHaveLength(0);
  } finally {
    await closeFounder(t);
  }
});
