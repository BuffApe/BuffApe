import { migrateDown, migrateUp } from '@buffcore/db';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditLog } from './entities.ts';
import audit from './manifest.ts';
import { recordAudit } from './service.ts';

describe('the audit log', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [audit] });
  });
  afterAll(() => t?.close());

  const kinds = async () =>
    (
      await t.app.orm.em
        .fork()
        .execute<{ actor_kind: string }[]>('select actor_kind from audit_log order by at')
    ).map((r) => r.actor_kind);

  it('records any kind a package adds as its own: a device, a kiosk', async () => {
    for (const kind of ['device', 'kiosk']) {
      const actor = { kind, id: `${kind}-1` };
      await recordAudit(t.app.ctx({ actor }), { action: 'test.leave', result: 'ok' });
    }
    expect(await kinds()).toEqual(['device', 'kiosk']);
  });

  it('round-trips its migrations: down keeps a kind the old checks know, as near as they can', async () => {
    const em = t.app.orm.em.fork();
    const sets = t.app.migrationSets();
    expect(await migrateDown(em, sets)).toBe('audit/0003-actor-kinds');
    expect(await kinds()).toEqual(['device', 'system']);
    expect(await migrateDown(em, sets)).toBe('audit/0002-device-actor');
    expect(await kinds()).toEqual(['profile', 'system']);
    expect(await migrateUp(em, sets)).toEqual([
      'audit/0002-device-actor',
      'audit/0003-actor-kinds',
    ]);
  });

  it('drops both object fields when an explicit flow audit has a non-UUID ID', async () => {
    const ctx = t.app.ctx({ actor: { kind: 'member', id: 'member' } });
    const flow = { flowId: 'example', runId: 'run', activationId: 'activation', name: 'Example' };
    await ctx.em.transactional((em) =>
      recordAudit(
        { ...ctx, em, flow },
        {
          action: 'test.explicit_flow_audit',
          objectType: 'contact',
          objectId: 'person@example.test',
          result: 'ok',
        },
      ),
    );
    expect(
      await t.app.orm.em.fork().findOneOrFail(AuditLog, { action: 'test.explicit_flow_audit' }),
    ).toMatchObject({ objectType: null, objectId: null });
  });
});
