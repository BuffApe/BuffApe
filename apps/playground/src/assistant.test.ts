import type { AssistantAsk } from '@buffcore/contracts/automation';
import { runSeeds } from '@buffcore/db';
import { closeAuth, MINIMAL, User } from '@buffcore/modules/identity';
import { actAs, createTestApp, drainJobs } from '@buffcore/server/testing';
import { expect, it } from 'vitest';
import product from '../buffcore.config.ts';
import { playgroundModules } from './app.ts';
import { NoteEntity } from './modules/notes/entity.ts';

it('the playground answers through its assistant fixture and real discovery read', async () => {
  const t = await createTestApp({ modules: playgroundModules(product), product });
  try {
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    await t.app.orm.em
      .fork()
      .nativeUpdate(User, { id: MINIMAL.owner.id }, { twoFactorEnabled: true });
    const headers = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
    const created = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/assistant/asks',
      headers,
      payload: { question: 'What is installed?' },
    });
    expect(created.statusCode, created.body).toBe(200);
    const ask = created.json<AssistantAsk>();
    expect(ask.state).toBe('asking');
    await drainJobs(t.app);
    const response = await t.server.inject({
      method: 'GET',
      url: `/v1/admin/assistant/asks/${ask.id}`,
      headers,
    });
    expect(response.json()).toMatchObject({
      state: 'answered',
      answer: {
        plan: null,
        reads: [
          {
            actionKey: 'connect.describe_product',
            state: 'done',
            discovery: { channels: expect.any(Array) },
          },
        ],
      },
    });
    const em = t.app.orm.em.fork();
    const note = em.create(NoteEntity, {
      id: '01928c6e-0000-7000-8000-000000000091',
      accountId: MINIMAL.account.id,
      title: 'Sample',
      body: 'Synthetic sample note.',
    });
    await em.flush();
    const plannedAsk = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/assistant/asks',
      headers,
      payload: { question: 'Remove the sample note' },
    });
    expect(plannedAsk.statusCode, plannedAsk.body).toBe(200);
    const askId = plannedAsk.json<AssistantAsk>().id;
    await drainJobs(t.app);
    const plan = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/assistant/asks/${askId}/plan`,
      headers,
    });
    expect(plan.statusCode, plan.body).toBe(200);
    expect(plan.json<AssistantAsk>().plan).toMatchObject({
      stage: 'planned',
      steps: [
        { actionKey: 'notes.remove_note', state: 'proposed', sendMicro: null, recipients: null },
      ],
    });
    expect(await em.count(NoteEntity, { id: note.id })).toBe(1);
    const approved = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/assistant/asks/${askId}/approve`,
      headers,
    });
    expect(approved.statusCode, approved.body).toBe(200);
    await drainJobs(t.app);
    const done = await t.server.inject({
      method: 'GET',
      url: `/v1/admin/assistant/asks/${askId}`,
      headers,
    });
    expect(done.json<AssistantAsk>().plan).toMatchObject({
      stage: 'done',
      steps: [{ state: 'done' }],
    });
    expect(await em.count(NoteEntity, { id: note.id })).toBe(0);
    const audit = await em.execute<{ detail: { operator: string } }[]>(
      'select detail from audit_log where action = ? and object_id = ?',
      ['assistant.plan_step', askId],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]?.detail.operator).toBe(MINIMAL.owner.id);
  } finally {
    await closeAuth(t.app);
    await t.close();
  }
});
