import { route } from '@buffcore/contracts';
import { marksFor, runSeeds, uuidv7 } from '@buffcore/db';
import { defineModule, handle, redact } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { ErrorEvent } from '../errors/entities.ts';
import errors from '../errors/manifest.ts';
import { captureError } from '../errors/service.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { onDeleteSubject, onExportAccount } from '../privacy/index.ts';
import { privacyModule } from '../privacy/manifest.ts';
import { Profile } from './entities.ts';
import { findProfiles, PROFILES_SQL } from './lookups.ts';
import { profilesModule } from './manifest.ts';
import { seedProfile } from './seed.ts';

const settings = { grade: 3, state: 'example' };
const kind = 'learning_record';
const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
const agent = actAs({ kind: 'agent', id: 'settings-reader' });

function settingsRead(settingsKind?: string) {
  return defineModule({
    key: 'testsettings',
    description: 'Synthetic settings reader for the sensitive-kind tests.',
    routes: [
      handle(
        route({
          method: 'GET',
          path: '/v1/test-settings',
          name: 'read',
          description: 'Read a synthetic profile setting to check its sensitive kind.',
          mcp: true,
          carries: settingsKind ? [settingsKind] : [],
          response: z.object({ settings: z.record(z.string(), z.unknown()) }),
        }),
        async (_, ctx) => {
          const [profile] = await findProfiles(ctx.em, [MINIMAL_PROFILE]);
          return { settings: profile?.settings ?? {} };
        },
      ),
    ],
  });
}

const MINIMAL_PROFILE = uuidv7();

// Marks are process-wide and additive: exercise the unmarked product before naming its kind.
describe.each([undefined, kind])('profile settings kind: %s', (settingsKind) => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identity,
        audit,
        errors,
        privacyModule(),
        profilesModule({ displayPrefix: 'T', settings: z.object({}).passthrough(), settingsKind }),
        settingsRead(settingsKind),
      ],
    });
    const em = t.app.orm.em.fork();
    await runSeeds(em, 'minimal', t.app.seedSets(), t.app);
    await seedProfile(
      em,
      {
        id: MINIMAL_PROFILE,
        accountId: MINIMAL.account.id,
        displayName: 'Example',
        locale: 'en',
        settings,
      },
      t.app,
    );
    await em.flush();
  });
  afterAll(async () => {
    if (t) await closeAuth(t.app);
    await t?.close();
  });

  it('marks the entity and SQL field only when configured, preserving contact marks', () => {
    expect(marksFor('Profile')).toEqual({
      displayName: 'contact',
      ...(settingsKind ? { settings: settingsKind } : {}),
    });
    expect(marksFor('ProfilesSql')).toEqual({
      display_name: 'contact',
      ...(settingsKind ? { settings: settingsKind } : {}),
    });
  });

  it.each(['entity', 'found', 'live', 'all'])(
    'redacts a %s row in logs and error reports',
    async (read) => {
      const em = t.app.orm.em.fork();
      const row =
        read === 'entity'
          ? await em.findOneOrFail(Profile, { id: MINIMAL_PROFILE })
          : read === 'found'
            ? (await findProfiles(em, [MINIMAL_PROFILE]))[0]
            : (
                await em.execute<Record<string, unknown>[]>(
                  `select * from ${PROFILES_SQL[read as 'live' | 'all']} p where id = ?`,
                  [MINIMAL_PROFILE],
                )
              )[0];
      expect(row?.settings).toEqual(settings);
      const expected = settingsKind ? '[redacted]' : settings;
      const log = vi.spyOn(t.app.log, 'info').mockImplementation(() => {});
      try {
        t.app.log.info(redact({ row }), 'profile row');
        expect(log.mock.calls[0]?.[0]).toMatchObject({ row: { settings: expected } });
      } finally {
        log.mockRestore();
      }
      await captureError(t.app, new Error('Synthetic settings error'), {
        source: 'api',
        tags: { settings: JSON.stringify(row?.settings) },
        where: read,
      });
      const event = await em.fork().findOneOrFail(ErrorEvent, { where: read });
      expect(event.tags.settings).toEqual(settingsKind ? '[redacted]' : JSON.stringify(settings));
    },
  );

  it('declares the kind on settings responses and keeps summary/access routes unchanged', () => {
    const routes = t.app.modules.find((m) => m.key === 'profiles')?.routes ?? [];
    const responses = [
      'list_account_profiles',
      'create_profile',
      'update_profile',
      'get_profile',
      'create_test_profile',
    ];
    for (const { route } of routes) {
      expect(route.carries ?? []).toEqual(
        settingsKind && responses.includes(route.name ?? '') ? [settingsKind] : [],
      );
    }
  });

  it('applies the existing carries check to a machine reading settings', async () => {
    const res = await t.server.inject({ url: '/v1/test-settings', headers: agent });
    expect(res.statusCode).toBe(settingsKind ? 403 : 200);
    expect(res.json()).toMatchObject(
      settingsKind ? { code: 'forbidden', details: { carries: [settingsKind] } } : { settings },
    );
    // A person's read still returns settings, even when they are sensitive.
    const person = await t.server.inject({ url: '/v1/test-settings', headers: owner });
    expect(person.statusCode).toBe(200);
    expect(person.json()).toEqual({ settings });
  });

  it('keeps settings on the named audited profile read', async () => {
    const res = await t.server.inject({
      url: `/v1/admin/profiles/${MINIMAL_PROFILE}`,
      headers: owner,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().settings).toEqual(settings);
    const rows = await t.app.orm.em
      .fork()
      .execute(
        "select result from audit_log where action = 'profiles.get_profile' and object_id = ?",
        [MINIMAL_PROFILE],
      );
    expect(rows).toEqual([{ result: 'ok' }]);
  });

  it('exports settings intact and deletes them with their profile', async () => {
    const ctx = t.app.ctx({ actor: { kind: 'system', id: 'test' } });
    const parts = await onExportAccount.call(t.app, ctx, {
      accountId: MINIMAL.account.id,
      userIds: [MINIMAL.member.id],
      subjects: { profile: [MINIMAL_PROFILE] },
    });
    const exported = parts.find((part) => part?.json?.['profiles/profiles.json']);
    expect(exported?.json?.['profiles/profiles.json']).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: MINIMAL_PROFILE, settings })]),
    );
    await onDeleteSubject.call(t.app, ctx, {
      type: 'profile',
      id: MINIMAL_PROFILE,
      accountId: MINIMAL.account.id,
      anonymousId: uuidv7(),
    });
    expect(await ctx.em.fork().findOne(Profile, { id: MINIMAL_PROFILE })).toBeNull();
  });
});
