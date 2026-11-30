import { defineProduct } from '@buffcore/config';
import { runSeeds } from '@buffcore/db';
import { defineModule, enqueue, type OutgoingPush } from '@buffcore/server';
import { createTestApp, drainJobs, queuedJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { Notification } from './entities.ts';
import { notificationKinds } from './kinds.ts';
import { notify } from './notify.ts';
import { sendPush } from './points.ts';

const product = defineProduct({
  name: 'test',
  buffcore: '0.8.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['in-app-notifications'],
});
const sent: OutgoingPush[] = [];
let fail = true;
const testing = defineModule({
  key: 'testing',
  description: 'A job that fails after notifying, with separate channel text.',
  contributes: [
    notificationKinds.add({
      'test.report': {
        to: ['member'],
        channels: ['push', 'in-app'],
        text: {
          push: (_data, t) => ({ title: t('test.title'), body: t('test.push') }),
          inApp: (_data, t) => ({ title: t('test.title'), body: t('test.inApp') }),
        },
      },
    }),
    sendPush.add(async (_ctx, message) => {
      sent.push(message);
      return { status: 'sent' };
    }),
  ],
  jobs: [
    {
      name: 'testing.report',
      run: async (payload, ctx) => {
        await notify(
          ctx,
          'test.report',
          { kind: 'member', id: MINIMAL.member.id },
          {},
          { direct: (payload as { direct: boolean }).direct },
        );
        if (fail) throw new Error('after notify');
      },
    },
  ],
  catalog: {
    en: {
      'test.title': 'Report',
      'test.push': 'A report is ready.',
      'test.inApp': 'Practice details.',
    },
    es: {
      'test.title': 'Informe',
      'test.push': 'Hay un informe.',
      'test.inApp': 'Detalles de práctica.',
    },
  },
});

describe('notify in a job transaction', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [...buffcoreModules(product), testing], product });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    await t.app.orm.em
      .fork()
      .execute("update users set locale = 'es' where id = ?", [MINIMAL.member.id]);
  });
  beforeEach(async () => {
    fail = true;
    sent.length = 0;
    await t.app.orm.em.fork().execute('delete from notifications');
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it.each([false, true])(
    'rolls back every channel and send job, including direct=%s; retries once',
    async (direct) => {
      await enqueue(t.app.ctx(), 'testing.report', { direct }, { key: 'report' });
      await expect(drainJobs(t.app)).rejects.toThrow('after notify');
      expect(await t.app.orm.em.fork().count(Notification, {})).toBe(0);
      expect(await queuedJobs(t.app, 'notifications.send')).toEqual([]);
      expect(sent).toEqual([]);
      expect(await queuedJobs(t.app, 'testing.report')).toHaveLength(1);

      fail = false;
      await t.app.orm.em
        .fork()
        .execute("update buffcore_jobs set run_at = now() where name = 'testing.report'");
      await drainJobs(t.app);
      await drainJobs(t.app);
      const rows = await t.app.orm.em
        .fork()
        .find(Notification, {}, { orderBy: { channel: 'asc' } });
      expect(rows.map((r) => [r.channel, r.status, r.locale])).toEqual([
        ['in-app', 'sent', 'es'],
        ['push', 'sent', 'es'],
      ]);
      expect(rows[0]?.inAppBody).toBe('Detalles de práctica.');
      expect(sent.map((p) => [p.title, p.body])).toEqual([['Informe', 'Hay un informe.']]);
      expect(await queuedJobs(t.app)).toEqual([]);
    },
  );
});
