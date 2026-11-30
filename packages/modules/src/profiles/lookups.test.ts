import { runSeeds, uuidv7 } from '@buffcore/db';
import { redact } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { closeAuth } from '../identity/auth.ts';
import { Account } from '../identity/entities.ts';
import { setAccountDeleted } from '../identity/index.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { Profile } from './entities.ts';
import { findProfiles, listProfiles, PROFILES_SQL, setProfileDeleted } from './lookups.ts';
import { profilesModule } from './manifest.ts';
import { seedProfile } from './seed.ts';

const config = {
  displayPrefix: 'L',
  settings: z.object({
    grade: z.number().int().default(1),
    preferences: z.object({ color: z.string() }).optional(),
  }),
};
const first = uuidv7();
const other = uuidv7();
const synthetic = uuidv7();
const otherAccount = uuidv7();
const deletedAccount = uuidv7();
const seed = {
  accountId: MINIMAL.account.id,
  displayName: 'Example',
  locale: 'es',
  settings: { grade: 3 },
};

describe('profile entry reads and seeds', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, profilesModule(config)] });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    const em = t.app.orm.em.fork();
    em.create(Account, { id: otherAccount, displayId: 'T-OTHER1', kind: 'default' });
    em.create(Account, { id: deletedAccount, displayId: 'T-DELETE', kind: 'default' });
    await em.flush();
    await setAccountDeleted(em, deletedAccount, new Date());
  });
  beforeEach(async () => {
    const em = t.app.orm.em.fork();
    await em.nativeDelete(Profile, {});
    await seedProfile(em, { ...seed, id: first }, t.app);
    await seedProfile(em, { ...seed, id: other, accountId: otherAccount }, t.app);
    await seedProfile(em, { ...seed, id: synthetic, accountId: null, isTest: true }, t.app);
    await em.flush();
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('returns settings as plain rows, filters IDs and keeps account scopes distinct', async () => {
    const em = t.app.orm.em.fork();
    const found = await findProfiles(em, [first, other, synthetic], { accountId: seed.accountId });
    expect(found).toEqual([
      {
        id: first,
        ...seed,
        isTest: false,
        paused: false,
      },
    ]);
    expect(await findProfiles(em, [])).toEqual([]);
    expect(await findProfiles(em, [synthetic], { isTest: false })).toEqual([]);
    expect((await findProfiles(em, [synthetic], { accountId: null }))[0]?.isTest).toBe(true);
  });

  it('lists without IDs, filters tests and deletion, and includes paused live profiles', async () => {
    const em = t.app.orm.em.fork();
    await setProfileDeleted(em, other, new Date());
    await em.nativeUpdate(Profile, { id: first }, { pausedAt: new Date() });
    expect(await listProfiles(em)).toHaveLength(3);
    expect(
      (await listProfiles(em, { live: true, isTest: false })).map((p) => [p.id, p.paused]),
    ).toEqual([[first, true]]);
    expect((await listProfiles(em, { accountId: seed.accountId })).map((p) => p.id)).toEqual([
      first,
    ]);
    expect((await listProfiles(em, { accountId: null, isTest: true })).map((p) => p.id)).toEqual([
      synthetic,
    ]);
    expect(await findProfiles(em, [other], { live: true })).toEqual([]);
  });

  it('offers only the named SQL columns; all preserves pending deletion names', async () => {
    const em = t.app.orm.em.fork();
    await setProfileDeleted(em, first, new Date());
    const rows = await em.execute<Record<string, unknown>[]>(
      `select * from ${PROFILES_SQL.all} p where id = ?`,
      [first],
    );
    expect(rows).toEqual([
      {
        id: first,
        account_id: seed.accountId,
        display_name: seed.displayName,
        locale: 'es',
        settings: { grade: 3 },
        is_test: false,
        paused_at: null,
      },
    ]);
    expect(await em.execute(`select * from ${PROFILES_SQL.live} p where id = ?`, [first])).toEqual(
      [],
    );
  });

  it.each(['live', 'all'] as const)(
    "redacts a joined %s SQL row's display_name",
    async (relation) => {
      const rows = await t.app.orm.em
        .fork()
        .execute<Record<string, unknown>[]>(
          `select * from ${PROFILES_SQL[relation]} p where id = ?`,
          [first],
        );
      expect(rows[0]?.display_name).toBe(seed.displayName);
      expect(redact({ joined: rows })).toEqual({
        joined: [{ ...rows[0], display_name: '[redacted]' }],
      });
    },
  );

  it.each(['find', 'list'])(
    '%s returns a deep copy of settings, never a managed object',
    async (read) => {
      const em = t.app.orm.em.fork();
      const settings = { grade: 3, preferences: { color: 'blue' } };
      await seedProfile(em, { ...seed, id: first, settings }, t.app);
      await em.flush();
      const rows =
        read === 'find'
          ? await findProfiles(em, [first])
          : await listProfiles(em, { accountId: seed.accountId });
      const found = rows[0];
      expect(found).toBeDefined();
      if (!found) return;
      found.settings.grade = 9;
      (found.settings.preferences as { color: string }).color = 'red';
      expect((await em.findOneOrFail(Profile, { id: first })).settings).toEqual(settings);
      await em.flush();
      expect((await em.fork().findOneOrFail(Profile, { id: first })).settings).toEqual(settings);
    },
  );

  it('updates seeded names, locales and settings without changing IDs or ownership', async () => {
    const em = t.app.orm.em.fork();
    const original = await em.findOneOrFail(Profile, { id: first });
    const displayId = original.displayId;
    expect(displayId).toMatch(/^L-[A-Z2-9]{6}$/);
    expect(
      await seedProfile(
        em,
        {
          ...seed,
          id: first,
          displayName: 'Updated',
          locale: 'en',
          settings: {},
        },
        t.app,
      ),
    ).toBe(first);
    await em.flush();
    expect(await em.fork().findOne(Profile, { id: first })).toMatchObject({
      displayId,
      displayName: 'Updated',
      locale: 'en',
      settings: { grade: 1 },
      accountId: seed.accountId,
      isTest: false,
    });
    expect(await em.count(Profile, {})).toBe(3);
  });

  it.each([
    { id: first, accountId: otherAccount, isTest: false },
    { id: first, accountId: null, isTest: true },
    { id: synthetic, accountId: seed.accountId, isTest: true },
  ])('refuses to overwrite a profile from another account: %j', async (ownership) => {
    const em = t.app.orm.em.fork();
    await expect(
      seedProfile(
        em,
        { ...seed, ...ownership, displayName: 'Overwrite', locale: 'en', settings: { grade: 9 } },
        t.app,
      ),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await em.flush();
    expect(await em.fork().findOneOrFail(Profile, { id: ownership.id })).toMatchObject({
      displayName: seed.displayName,
      locale: seed.locale,
      settings: seed.settings,
      accountId: ownership.id === first ? seed.accountId : null,
      isTest: ownership.id !== first,
    });
  });

  it.each([
    { id: first, accountId: seed.accountId, isTest: true },
    { id: synthetic, accountId: null, isTest: false },
  ])("refuses to change an existing profile's test status: %j", async (ownership) => {
    const em = t.app.orm.em.fork();
    await expect(
      seedProfile(
        em,
        { ...seed, ...ownership, displayName: 'Overwrite', locale: 'en', settings: { grade: 9 } },
        t.app,
      ),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await em.flush();
    expect(await em.fork().findOneOrFail(Profile, { id: ownership.id })).toMatchObject({
      displayName: seed.displayName,
      locale: seed.locale,
      settings: seed.settings,
      isTest: !ownership.isTest,
    });
  });

  it('refuses to create a profile for an account that does not exist', async () => {
    const em = t.app.orm.em.fork();
    await expect(seedProfile(em, { ...seed, accountId: uuidv7() }, t.app)).rejects.toMatchObject({
      code: 'not_found',
    });
    await em.flush();
    expect(await em.count(Profile, {})).toBe(3);
  });

  it('refuses to create a profile for an account waiting to be deleted', async () => {
    const em = t.app.orm.em.fork();
    await expect(
      seedProfile(em, { ...seed, accountId: deletedAccount }, t.app),
    ).rejects.toMatchObject({ code: 'not_found' });
    await em.flush();
    expect(await em.count(Profile, {})).toBe(3);
  });

  it('refuses to create a non-test profile without an account', async () => {
    const em = t.app.orm.em.fork();
    await expect(seedProfile(em, { ...seed, accountId: null }, t.app)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await em.flush();
    expect(await em.count(Profile, {})).toBe(3);
  });

  it('updates a synthetic profile only with matching account and test status', async () => {
    const em = t.app.orm.em.fork();
    await seedProfile(
      em,
      { ...seed, id: synthetic, accountId: null, isTest: true, displayName: 'Updated' },
      t.app,
    );
    await em.flush();
    expect(await em.fork().findOneOrFail(Profile, { id: synthetic })).toMatchObject({
      displayName: 'Updated',
      accountId: null,
      isTest: true,
    });
  });
  it('generates missing IDs and validates settings before creating or updating', async () => {
    const em = t.app.orm.em.fork();
    const id = await seedProfile(em, { ...seed }, t.app);
    await em.flush();
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    for (const existingId of [first, uuidv7()]) {
      await expect(
        seedProfile(em, { ...seed, id: existingId, settings: { grade: 'invalid' } }, t.app),
      ).rejects.toThrow();
    }
    expect((await findProfiles(em, [first]))[0]?.settings).toEqual({ grade: 3 });
    expect(await em.count(Profile, {})).toBe(4);
  });

  it('lets the caller roll seeded writes back', async () => {
    const id = uuidv7();
    const em = t.app.orm.em.fork();
    await expect(
      em.transactional(async (tx) => {
        await seedProfile(tx, { ...seed, id }, t.app);
        await tx.flush();
        throw new Error('rollback seed');
      }),
    ).rejects.toThrow('rollback seed');
    expect(await em.fork().findOne(Profile, { id })).toBeNull();
  });
});
