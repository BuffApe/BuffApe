import { defineProduct } from '@buffcore/config';
import { migrateDown, migrateUp, runSeeds, uuidv7 } from '@buffcore/db';
import { defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import audit from '../audit/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import { Account } from '../identity/entities.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import type { ProfilesConfig } from './config.ts';
import { Profile } from './entities.ts';
import { onProfileCreated } from './points.ts';
import { PROFILES } from './seeds.ts';

/** The product's side: an ID prefix and a settings schema that refuses unknown avatars. */
const config: ProfilesConfig = {
  displayPrefix: 'T',
  settings: z.object({
    avatar: z.enum(['fox', 'owl']).default('fox'),
    sessionMinutes: z.number().int().min(5).max(60).optional(),
  }),
};

const withProfiles = defineProduct({
  name: 'test',
  buffcore: '0.2.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['profiles'],
});

/** Test-only: act as anyone through a header, and watch what `profiles.onCreated` receives. */
const created: { id: string; accountId: string | null; isTest: boolean; visible: boolean }[] = [];
const failure = { next: false };
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  contributes: [
    onProfileCreated.add(async (ctx, profile) => {
      // The hook runs in the profile's own transaction: the new row is already visible to it.
      const visible = (await ctx.em.count(Profile, { id: profile.id })) === 1;
      created.push({ ...profile, visible });
      if (failure.next) throw new Error('the product could not set up its rows');
    }),
  ],
});

const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
const support = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['support'] });
const mia = actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [MINIMAL.account.id] });
const miaEs = actAs({
  kind: 'member',
  id: MINIMAL.member.id,
  accountIds: [MINIMAL.account.id],
  locale: 'es',
});
const OTHER_ACCOUNT = uuidv7();
const other = actAs({ kind: 'member', id: uuidv7(), accountIds: [OTHER_ACCOUNT] });

const mine = `/v1/accounts/${MINIMAL.account.id}/profiles`;
const OTHER_PROFILE = '01928c6e-0000-7000-8000-0000000000a1';

/** The one error shape: a code, a message key for `t()`, field problems and the request ID. */
const validationShape = {
  code: 'validation_failed',
  messageKey: 'core.errors.validationFailed',
  details: { issues: [{ path: expect.any(String), message: expect.any(String) }] },
  requestId: expect.any(String),
};

describe('profiles with the core', () => {
  let t: TestApp;
  const sql = <T>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<T[]>(query, params);

  beforeAll(async () => {
    t = await createTestApp({
      modules: [...buffcoreModules(withProfiles, { profiles: config }), testing],
      product: withProfiles,
    });
    const em = t.app.orm.em.fork();
    await runSeeds(em, 'minimal', t.app.seedSets(), t.app);
    em.create(Account, { id: OTHER_ACCOUNT, displayId: 'T-OTHER1', kind: 'default' });
    em.create(Profile, {
      id: OTHER_PROFILE,
      displayId: 'T-OTHER2',
      accountId: OTHER_ACCOUNT,
      displayName: 'Kai Other',
      locale: 'en',
      settings: { avatar: 'owl' },
    });
    await em.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('seeds two profiles in the account and one test profile without one', async () => {
    const rows = await sql<{ display_id: string; account_id: string | null; is_test: boolean }>(
      'select display_id, account_id, is_test from profiles where id::text like ? order by display_id',
      ['01928c6e-0000-7000-8000-00000000002%'],
    );
    expect(rows).toEqual([
      { display_id: 'T-SEED01', account_id: MINIMAL.account.id, is_test: false },
      { display_id: 'T-SEED02', account_id: MINIMAL.account.id, is_test: false },
      { display_id: 'T-TEST01', account_id: null, is_test: true },
    ]);
  });

  it('seeds again without failing or doubling anything', async () => {
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    const [row] = await sql<{ n: number }>('select count(*)::int as n from profiles');
    expect(row?.n).toBe(4);
  });

  it('indexes names and display IDs for search', async () => {
    const indexes = await sql<{ indexname: string }>(
      "select indexname from pg_indexes where tablename = 'profiles' and indexdef like '%gin_trgm_ops%' order by indexname",
    );
    expect(indexes.map((i) => i.indexname)).toEqual([
      'profiles_display_id_trgm_index',
      'profiles_display_name_trgm_index',
    ]);
  });

  describe('members', () => {
    it('list their account’s profiles oldest first, a page at a time', async () => {
      const first = await t.server.inject({ url: `${mine}?limit=1`, headers: mia });
      expect(first.json().items.map((p: { id: string }) => p.id)).toEqual([PROFILES.first.id]);
      const cursor = first.json().nextCursor;
      expect(cursor).toBe(PROFILES.first.id);
      const second = await t.server.inject({
        url: `${mine}?limit=5&cursor=${cursor}`,
        headers: mia,
      });
      expect(second.json()).toMatchObject({
        items: [
          { id: PROFILES.second.id, displayName: 'Leo Example', accountId: MINIMAL.account.id },
        ],
        nextCursor: null,
      });
      const bad = await t.server.inject({ url: `${mine}?cursor=not-an-id`, headers: mia });
      expect(bad.json()).toMatchObject(validationShape);
    });

    it('add a profile that starts in the account’s language with the product’s defaults', async () => {
      created.length = 0;
      const res = await t.server.inject({
        method: 'POST',
        url: mine,
        payload: { displayName: '  Zoe  ' },
        headers: mia,
      });
      expect(res.statusCode).toBe(200);
      const profile = res.json();
      expect(profile).toMatchObject({
        displayName: 'Zoe',
        accountId: MINIMAL.account.id,
        locale: 'en',
        settings: { avatar: 'fox' },
        isTest: false,
      });
      expect(profile.displayId).toMatch(/^T-[A-HJ-NP-Z2-9]{6}$/);
      expect(created).toEqual([
        { id: profile.id, accountId: MINIMAL.account.id, isTest: false, visible: true },
      ]);
    });

    it('change a profile; settings merge into the current ones and the product’s schema decides', async () => {
      const [{ id }] = (await t.server.inject({ url: mine, headers: mia })).json().items;
      const url = `/v1/profiles/${id}`;
      const renamed = await t.server.inject({
        method: 'PATCH',
        url,
        payload: { displayName: 'Ana Maria', locale: 'es-US', settings: { sessionMinutes: 15 } },
        headers: mia,
      });
      expect(renamed.json()).toMatchObject({
        displayName: 'Ana Maria',
        locale: 'es-US',
        settings: { avatar: 'fox', sessionMinutes: 15 },
      });
      const merged = await t.server.inject({
        method: 'PATCH',
        url,
        payload: { settings: { avatar: 'owl', unknownKey: true } },
        headers: mia,
      });
      expect(merged.json().settings).toEqual({ avatar: 'owl', sessionMinutes: 15 });
    });

    it('can’t read or change another account’s profiles', async () => {
      const theirs = `/v1/accounts/${OTHER_ACCOUNT}/profiles`;
      for (const res of [
        await t.server.inject({ url: theirs, headers: mia }),
        await t.server.inject({
          method: 'POST',
          url: theirs,
          payload: { displayName: 'Intruder' },
          headers: mia,
        }),
        await t.server.inject({ url: mine, headers: other }),
        await t.server.inject({
          method: 'POST',
          url: mine,
          payload: { displayName: 'Intruder' },
          headers: other,
        }),
        // an operator who is not a member of the account has no member access either
        await t.server.inject({ url: mine, headers: owner }),
      ]) {
        expect(res.statusCode).toBe(403);
        expect(res.json()).toMatchObject({
          code: 'forbidden',
          messageKey: 'core.errors.forbidden',
        });
      }
      expect((await t.server.inject({ url: mine })).statusCode).toBe(401);

      const change = (profileId: string, headers: Record<string, string>) =>
        t.server.inject({
          method: 'PATCH',
          url: `/v1/profiles/${profileId}`,
          payload: { displayName: 'Hijacked' },
          headers,
        });
      // someone else's profile, and a test profile (no account), look the same as no profile
      for (const id of [OTHER_PROFILE, PROFILES.test.id, uuidv7()]) {
        const res = await change(id, mia);
        expect(res.statusCode).toBe(404);
        expect(res.json()).toMatchObject({ code: 'not_found' });
      }
      expect((await change(PROFILES.first.id, other)).statusCode).toBe(404);

      const rows = await sql<{ display_name: string }>(
        "select display_name from profiles where display_name = 'Hijacked' or display_name = 'Intruder'",
      );
      expect(rows).toEqual([]);
      expect(
        (await t.server.inject({ url: `${mine}?limit=100`, headers: mia })).json().items,
      ).toHaveLength(3);
    });

    it('get the one error shape, in their language, when the product’s schema refuses settings', async () => {
      const refuse = (headers: Record<string, string>) =>
        t.server.inject({
          method: 'POST',
          url: mine,
          payload: { displayName: 'Nico', settings: { avatar: 'dragon', sessionMinutes: 2 } },
          headers,
        });
      const en = await refuse(mia);
      expect(en.statusCode).toBe(400);
      expect(en.json()).toMatchObject({
        ...validationShape,
        details: { issues: expect.any(Array) },
      });
      expect(en.json().details.issues.map((i: { path: string }) => i.path)).toEqual([
        'body/settings/avatar',
        'body/settings/sessionMinutes',
      ]);

      // the route's own schema gives the same shape
      const route = await t.server.inject({
        method: 'POST',
        url: mine,
        payload: { displayName: '' },
        headers: mia,
      });
      expect(route.json()).toMatchObject(validationShape);

      const es = await refuse(miaEs);
      expect(es.json().details.issues[0].message).not.toBe(en.json().details.issues[0].message);

      // a change that would leave the settings invalid saves nothing
      const patch = await t.server.inject({
        method: 'PATCH',
        url: `/v1/profiles/${PROFILES.second.id}`,
        payload: { displayName: 'Changed', settings: { avatar: 'dragon' } },
        headers: mia,
      });
      expect(patch.json()).toMatchObject(validationShape);
      const [row] = await sql<{ display_name: string }>(
        'select display_name from profiles where id = ?',
        [PROFILES.second.id],
      );
      expect(row?.display_name).toBe('Leo Example');
      expect(await sql("select 1 from profiles where display_name = 'Nico'")).toEqual([]);
    });

    it('leave no half-made profile when a module reacting to the new profile fails', async () => {
      const before = await sql<{ n: string }>('select count(*) as n from profiles');
      failure.next = true;
      const res = await t.server.inject({
        method: 'POST',
        url: mine,
        payload: { displayName: 'Ghost' },
        headers: mia,
      });
      failure.next = false;
      expect(res.statusCode).toBe(500);
      expect(await sql<{ n: string }>('select count(*) as n from profiles')).toEqual(before);
    });
  });

  describe('operators', () => {
    it('are Owner-only; members and other roles are refused', async () => {
      for (const headers of [mia, support]) {
        expect((await t.server.inject({ url: '/v1/admin/profiles', headers })).statusCode).toBe(
          403,
        );
        expect(
          (await t.server.inject({ url: `/v1/admin/profiles/${PROFILES.first.id}`, headers }))
            .statusCode,
        ).toBe(403);
        expect(
          (
            await t.server.inject({
              method: 'POST',
              url: '/v1/admin/profiles/test',
              payload: { displayName: 'Nope' },
              headers,
            })
          ).statusCode,
        ).toBe(403);
      }
      expect((await t.server.inject({ url: '/v1/admin/profiles' })).statusCode).toBe(401);
    });

    it('search by name or display ID, account and test profiles, a page at a time', async () => {
      const find = async (query: string) =>
        (await t.server.inject({ url: `/v1/admin/profiles?${query}`, headers: owner }))
          .json()
          .items.map((p: { displayId: string }) => p.displayId)
          .sort();

      expect(await find('q=leo')).toEqual(['T-SEED02']);
      expect(await find('q=seed01')).toEqual(['T-SEED01']);
      expect(await find('q=Other')).toEqual(['T-OTHER2']);
      expect(await find('q=%25')).toEqual([]);
      expect(await find('q=_')).toEqual([]);
      expect(await find('test=only')).toEqual(['T-TEST01']);
      expect(await find(`accountId=${OTHER_ACCOUNT}`)).toEqual(['T-OTHER2']);
      const real = await find('test=exclude&limit=100');
      expect(real).toContain('T-SEED01');
      expect(real).toContain('T-OTHER2');
      expect(real).not.toContain('T-TEST01');

      const first = (
        await t.server.inject({ url: '/v1/admin/profiles?limit=2', headers: owner })
      ).json();
      expect(first.items).toHaveLength(2);
      const rest = (
        await t.server.inject({
          url: `/v1/admin/profiles?limit=10&cursor=${first.nextCursor}`,
          headers: owner,
        })
      ).json();
      expect(rest.items.length).toBeGreaterThan(0);
      expect(rest.nextCursor).toBeNull();
      expect(first.items[1].id > rest.items[0].id).toBe(true);
      expect(first.items[0]).not.toHaveProperty('settings');
    });

    it('open a profile with its settings, and that read is audited; listing is not', async () => {
      await sql('delete from audit_log');
      await t.server.inject({ url: '/v1/admin/profiles?q=ana', headers: owner });
      expect(await sql('select 1 from audit_log')).toEqual([]);

      const res = await t.server.inject({
        url: `/v1/admin/profiles/${PROFILES.first.id}`,
        headers: owner,
      });
      expect(res.json()).toMatchObject({
        id: PROFILES.first.id,
        displayName: expect.any(String),
        settings: expect.objectContaining({ avatar: expect.any(String) }),
      });
      const missing = await t.server.inject({
        url: `/v1/admin/profiles/${uuidv7()}`,
        headers: owner,
      });
      expect(missing.json()).toMatchObject({ code: 'not_found' });

      const rows = await sql<{
        actor_id: string;
        action: string;
        object_type: string | null;
        object_id: string | null;
        result: string;
      }>('select actor_id, action, object_type, object_id, result from audit_log order by at');
      expect(rows).toEqual([
        {
          actor_id: MINIMAL.owner.id,
          action: 'profiles.get_profile',
          object_type: 'profile',
          object_id: PROFILES.first.id,
          result: 'ok',
        },
        expect.objectContaining({ action: 'profiles.get_profile', result: 'error' }),
      ]);
    });

    it('make test profiles with no account, audited, with settings checked like any other', async () => {
      created.length = 0;
      const res = await t.server.inject({
        method: 'POST',
        url: '/v1/admin/profiles/test',
        payload: { displayName: 'Preview Kid', settings: { avatar: 'owl' } },
        headers: owner,
      });
      expect(res.json()).toMatchObject({
        accountId: null,
        isTest: true,
        displayName: 'Preview Kid',
        settings: { avatar: 'owl' },
      });
      expect(created).toEqual([
        { id: res.json().id, accountId: null, isTest: true, visible: true },
      ]);
      const bad = await t.server.inject({
        method: 'POST',
        url: '/v1/admin/profiles/test',
        payload: { displayName: 'Bad', settings: { avatar: 'dragon' } },
        headers: owner,
      });
      expect(bad.json()).toMatchObject(validationShape);
      const audited = await sql<{ result: string }>(
        "select result from audit_log where action = 'profiles.create_test_profile'",
      );
      expect(audited).toEqual([{ result: 'ok' }]);
    });

    it('preview only test profiles: a real or unknown profile is refused', async () => {
      const mint = (profileId: string) =>
        t.server.inject({
          method: 'POST',
          url: '/v1/admin/preview-tokens',
          payload: { profileId },
          headers: owner,
        });
      const test = await mint(PROFILES.test.id);
      expect(test.statusCode, test.body).toBe(200);
      expect(test.json().token).toBeTruthy();
      for (const profileId of [PROFILES.first.id, OTHER_PROFILE, uuidv7()]) {
        const refused = await mint(profileId);
        expect(refused.statusCode).toBe(400);
        expect(refused.json().code).toBe('preview_profile');
      }
    });

    it('give the preview’s app its test profile in `me`, and nobody else', async () => {
      const minted = await t.server.inject({
        method: 'POST',
        url: '/v1/admin/preview-tokens',
        payload: { profileId: PROFILES.test.id },
        headers: owner,
      });
      const inPreview = { 'x-ape-preview': minted.json().token };
      const me = (await t.server.inject({ url: '/v1/me', headers: inPreview })).json();
      const profile = await t.app.orm.em.fork().findOneOrFail(Profile, { id: PROFILES.test.id });
      expect(me).toMatchObject({ accounts: [], operator: null });
      expect(me.preview).toEqual({
        profile: {
          id: profile.id,
          displayName: profile.displayName,
          locale: profile.locale,
          settings: profile.settings,
        },
      });
      // A member's own `me` says nothing of previews, though the account has profiles.
      const member = (await t.server.inject({ url: '/v1/me', headers: mia })).json();
      expect(member.accounts).toHaveLength(1);
      expect(member).not.toHaveProperty('preview');

      // Once the test profile is gone, the preview shows none.
      await t.app.orm.em
        .fork()
        .nativeUpdate(Profile, { id: PROFILES.test.id }, { deletedAt: new Date() });
      const after = (await t.server.inject({ url: '/v1/me', headers: inPreview })).json();
      expect(after.preview).toEqual({});
      await t.app.orm.em
        .fork()
        .nativeUpdate(Profile, { id: PROFILES.test.id }, { deletedAt: null });
    });
  });
});

describe('pausing a profile', () => {
  it('adds one column, by a migration that round-trips (up, down, up)', async () => {
    const t = await createTestApp({
      modules: [...buffcoreModules(withProfiles, { profiles: config }), testing],
      product: withProfiles,
    });
    try {
      const em = t.app.orm.em.fork();
      const column = async () =>
        (
          await em.execute<{ n: number }[]>(
            "select count(*)::int as n from information_schema.columns where table_name = 'profiles' and column_name = 'paused_at'",
          )
        )[0]?.n;
      const sets = t.app.migrationSets();
      expect(await column()).toBe(1);
      expect(await migrateDown(em, sets)).toBe('profiles/0002-paused');
      expect(await column()).toBe(0);
      expect(await migrateUp(em, sets)).toEqual(['profiles/0002-paused']);
      expect(await column()).toBe(1);
    } finally {
      await closeAuth(t.app);
      await t.close();
    }
  });
});

describe('profiles are a feature', () => {
  it('join the app only when the product turns them on, with their configuration', () => {
    const off = defineProduct({ ...withProfiles, features: [] });
    expect(buffcoreModules(off).map((m) => m.key)).not.toContain('profiles');
    expect(buffcoreModules(withProfiles, { profiles: config }).map((m) => m.key)).toContain(
      'profiles',
    );
    expect(() => buffcoreModules(withProfiles)).toThrow(/profiles feature is on/);
  });

  it('leave no table and no routes in an app without them', async () => {
    const t = await createTestApp({ modules: [identity, audit, testing] });
    try {
      const rows = await t.app.orm.em
        .fork()
        .execute<{ found: string | null }[]>("select to_regclass('profiles') as found");
      expect(rows).toEqual([{ found: null }]);
      const res = await t.server.inject({ url: mine, headers: mia });
      expect(res.statusCode).toBe(404);
    } finally {
      await closeAuth(t.app);
      await t.close();
    }
  });
});
