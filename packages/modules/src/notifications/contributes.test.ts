// A package adds a notification kind through `contributes` (F2.1, the kernel contract §4): no edit
// to `@buffcore/server` or to notifications, and the kind is delivered by email and in the in-app
// list like any other. Made-up people only.
import { defineProduct } from '@buffcore/config';
import { runSeeds } from '@buffcore/db';
import { defineEmail } from '@buffcore/emails';
import type { T } from '@buffcore/i18n';
import { defineModule } from '@buffcore/server';
import { actAs, createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { notificationKinds } from './index.ts';
import { notify } from './notify.ts';

const product = defineProduct({
  name: 'test',
  buffcore: '0.6.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['in-app-notifications'],
});

const hello = defineEmail<{ slot: string }>({
  key: 'bookings.reminder',
  subject: ({ slot }, { t }) => t('bookings.reminder.title', { slot }),
  Body: ({ ctx }) => ctx.t('bookings.reminder.body'),
});

/** A second package: its kind reaches notifications only through `contributes`. */
const bookings = defineModule({
  key: 'bookings',
  description: 'Members book a slot; a reminder goes out before it.',
  scope: 'app',
  contributes: [
    notificationKinds.add({
      'bookings.reminder': {
        to: ['member'],
        channels: ['email', 'in-app'],
        email: hello,
        text: (data: { slot: string }, t: T) => ({
          title: t('bookings.reminder.title', data),
          body: t('bookings.reminder.body'),
        }),
      },
    }),
  ],
  catalog: {
    en: {
      'bookings.reminder.title': 'Your booking at {slot}',
      'bookings.reminder.body': 'See you soon.',
    },
    es: {
      'bookings.reminder.title': 'Tu reserva a las {slot}',
      'bookings.reminder.body': 'Hasta pronto.',
    },
  },
});

const mia = { kind: 'member', id: MINIMAL.member.id } as const;

describe('a kind a package contributes', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [...buffcoreModules(product), bookings], product });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t.close();
  });

  it('is delivered by email and in the in-app list', async () => {
    expect(t.app.composition.contributions).toContainEqual({
      from: 'bookings',
      to: 'notifications.kinds',
      keys: ['bookings.reminder'],
    });
    await notify(t.app.ctx({ locale: 'en' }), 'bookings.reminder', mia, { slot: '10:00' });
    await drainJobs(t.app);
    expect(t.app.outbox.map((m) => [m.to, m.subject])).toEqual([
      ['member@example.test', 'Your booking at 10:00'],
    ]);
    const list = await t.server.inject({
      url: '/v1/notifications',
      headers: actAs({ ...mia, accountIds: [MINIMAL.account.id] }),
    });
    expect(list.json().items).toMatchObject([
      { kind: 'bookings.reminder', title: 'Your booking at 10:00', body: 'See you soon.' },
    ]);
  });
});
