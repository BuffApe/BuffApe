import { defineEmail } from '@buffcore/emails';
import {
  type App,
  defineModule,
  type ModuleManifest,
  type NotificationKindDef,
  resolveComposition,
} from '@buffcore/server';
import { describe, expect, it } from 'vitest';
import { channelsOf, kindsOf, notificationKind, notificationKinds } from './kinds.ts';

const email = defineEmail<Record<string, never>>({
  key: 'test.hello',
  subject: () => 'Hello',
  Body: () => 'Hello',
});
const text = () => ({ title: 'Hello', body: 'Hello' });

/** Only the owner's key: the registry belongs to whichever package is keyed `notifications`. */
const owner = defineModule({ key: 'notifications', description: 'The owner, alone.' });

/** Only what kinds read: the composition, and the features that are on. */
const appWith = (modules: ModuleManifest[], features: string[] = []) =>
  ({
    composition: resolveComposition({ modules: [owner, ...modules] }),
    product: { features },
  }) as unknown as App;

/** Packages adding kinds to notifications' registry. */
const declaring = (kinds: Record<string, NotificationKindDef>[]) =>
  kinds.map(
    (added, i): ModuleManifest => ({
      key: `m${i}`,
      description: 'A module with kinds.',
      contributes: [notificationKinds.add(added)],
    }),
  );

describe('notification kinds', () => {
  it('reads every module’s kinds, by key', () => {
    const app = appWith(
      declaring([
        { 'a.hello': { to: ['member'], channels: ['email'], email } },
        { 'b.ping': { to: ['operator'], channels: ['push'], text } },
      ]),
    );
    expect([...kindsOf(app).keys()]).toEqual(['a.hello', 'b.ping']);
    expect(notificationKind(app, 'b.ping')).toMatchObject({ key: 'b.ping', to: ['operator'] });
    expect(() => notificationKind(app, 'c.none')).toThrow(
      'Notification kind "c.none" is not declared',
    );
  });

  it('skips the kinds a package adds when notifications is not composed', () => {
    const bookings = defineModule({
      key: 'bookings',
      description: 'Adds a kind with no edit to notifications or the server.',
      contributes: [
        notificationKinds.add({
          'bookings.reminder': { to: ['member'], channels: ['push'], text },
        }),
      ],
    });
    // Without notifications composed, the contribution is skipped and shown as such.
    const alone = resolveComposition({ modules: [bookings] });
    expect(alone.registries.has('notifications.kinds')).toBe(false);
    expect(alone.skipped).toEqual([
      { from: 'bookings', to: 'notifications.kinds', keys: ['bookings.reminder'] },
    ]);
  });

  it('stops the start with what is wrong in a kind, naming it and its package', () => {
    const wrong: [NotificationKindDef, string][] = [
      [{ to: [], channels: ['email'], email }, 'names no recipients'],
      [{ to: ['member'], channels: [], email }, 'names no channels'],
      [{ to: ['member'], channels: ['email'] }, 'give it a template made with defineEmail'],
      [{ to: ['member'], channels: ['email'], email: { key: 'x' } }, 'defineEmail'],
      [{ to: ['member'], channels: ['in-app'] }, 'give it text'],
      [{ to: ['member'], channels: ['push'] }, 'give it text'],
      [{ to: ['member'], channels: ['push', 'in-app'], text: { push: text } }, 'give it text'],
      [{ to: ['member'], channels: ['push', 'in-app'], text: { inApp: text } }, 'give it text'],
    ];
    for (const [kind, problem] of wrong) {
      const start = () => appWith(declaring([{ 'a.bad': kind }]));
      expect(start).toThrow('"notifications" refuses "a.bad" in "notifications.kinds" from "m0"');
      expect(start).toThrow(problem);
    }
    const twice = { to: ['member'], channels: ['push'], text } as const;
    expect(() => appWith(declaring([{ 'a.x': twice }, { 'a.x': twice }]))).toThrow(
      '"a.x" in "notifications.kinds" is added by "m0" and "m1"',
    );
  });

  it('sends the in-app list only with in-app-notifications on', () => {
    const kind = { to: ['member'], channels: ['email', 'push', 'in-app'], email, text } as const;
    expect(channelsOf(appWith([]), kind)).toEqual(['email', 'push']);
    expect(channelsOf(appWith([], ['in-app-notifications']), kind)).toEqual([
      'email',
      'push',
      'in-app',
    ]);
  });

  it('accepts text for just the channel the kind sends', () => {
    const app = appWith(
      declaring([
        {
          'a.push': { to: ['member'], channels: ['push'], text: { push: text } },
          'a.inApp': { to: ['member'], channels: ['in-app'], text: { inApp: text } },
        },
      ]),
    );
    expect([...kindsOf(app).keys()]).toEqual(['a.push', 'a.inApp']);
  });
});
