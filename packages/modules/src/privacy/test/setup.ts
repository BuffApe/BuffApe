// The privacy tests' app: identity, audit, profiles and privacy, a product's `notes` module and a
// `flaky` one answering the privacy hooks, devices' actor kinds, made-up people in two accounts,
// and storage on the local RustFS under a random prefix.
import { randomBytes } from 'node:crypto';
import { defineMigration, type EntityManager, runSeeds, uuidv7 } from '@buffcore/db';
import { type Ctx, defineModule, type PrivacyExport, type RetentionDays } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { createStorage, ensureBucket } from '@buffcore/storage';
import { z } from 'zod';
import audit from '../../audit/manifest.ts';
import { closeAuth } from '../../identity/auth.ts';
import { Account, AccountMember, User } from '../../identity/entities.ts';
import identity from '../../identity/manifest.ts';
import { MINIMAL } from '../../identity/seeds.ts';
import { onDeleteProfile } from '../../profiles/index.ts';
import { profilesModule } from '../../profiles/manifest.ts';
import { PROFILES } from '../../profiles/seeds.ts';
import { deviceKindsModule, deviceOn, profileOn } from '../../shared/test/kinds.ts';
import type { PrivacyConfig } from '../config.ts';
import { exportKey } from '../export.ts';
import { onDeleteAccount, onExportAccount, onRetention } from '../index.ts';
import { privacyModule } from '../manifest.ts';

/** What the test modules' hooks were called with, in order. */
export const calls: { hook: string; args: unknown }[] = [];
/**
 * Cues for the test modules: make `flaky`'s deletion or retention fail, make `notes`' retention
 * fail, or give `flaky` an export part of the test's own.
 */
export const flaky = {
  delete: false,
  retention: false,
  notesRetention: false,
  onExport: null as ((ctx: Ctx, accountId: string) => Promise<PrivacyExport>) | null,
};

/** A product module with its own table: notes in an account, some about a profile, some with a file. */
const notes = defineModule({
  key: 'notes',
  description: 'Notes, a made-up product module for the privacy tests.',
  scope: 'app',
  migrations: [
    defineMigration({
      name: '0001-notes',
      up: 'create table "test_notes" ("id" uuid primary key, "account_id" uuid not null, "profile_id" uuid null, "body" text not null, "file_key" text null);',
      down: 'drop table "test_notes";',
    }),
  ],
  contributes: [
    onExportAccount.add(async (ctx, { accountId }) => {
      const rows = await ctx.em.execute<
        { id: string; profile_id: string | null; body: string; file_key: string | null }[]
      >('select * from test_notes where account_id = ? order by id', [accountId]);
      return {
        json: {
          'notes/notes.json': rows.map(({ id, profile_id, body }) => ({ id, profile_id, body })),
        },
        files: Object.fromEntries(
          rows.flatMap((r) => (r.file_key ? [[`notes/files/${r.id}.txt`, r.file_key]] : [])),
        ),
      };
    }),
    onDeleteProfile.add(async (ctx, args) => {
      calls.push({ hook: 'notes.onDeleteProfile', args });
      return { storageKeys: await deleteNotes(ctx.em, 'profile_id', args.profileId) };
    }),
    onDeleteAccount.add(async (ctx, args) => {
      calls.push({ hook: 'notes.onDeleteAccount', args });
      return { storageKeys: await deleteNotes(ctx.em, 'account_id', args.accountId) };
    }),
    onRetention.add(async (_ctx, days) => {
      calls.push({ hook: 'notes.onRetention', args: days });
      if (flaky.notesRetention) throw new Error('The notes module failed its retention');
    }),
  ],
});

async function deleteNotes(em: EntityManager, column: string, id: string): Promise<string[]> {
  const rows = await em.execute<{ file_key: string | null }[]>(
    `delete from test_notes where ${column} = ? returning file_key`,
    [id],
  );
  return rows.flatMap((r) => (r.file_key ? [r.file_key] : []));
}

/** A module whose hooks fail when told to; it comes after `notes`, so notes' deletion ran first. */
const flakyModule = defineModule({
  key: 'flaky',
  description: 'A module that fails on cue.',
  contributes: [
    onExportAccount.add(async (ctx, { accountId }) =>
      flaky.onExport ? flaky.onExport(ctx, accountId) : {},
    ),
    onDeleteProfile.add(async (_ctx, args) => {
      calls.push({ hook: 'flaky.onDeleteProfile', args });
      if (flaky.delete) throw new Error('The flaky module failed to delete');
      return {};
    }),
    onDeleteAccount.add(async (_ctx, args) => {
      calls.push({ hook: 'flaky.onDeleteAccount', args });
      if (flaky.delete) throw new Error('The flaky module failed to delete');
      return {};
    }),
    onRetention.add(async (_ctx, days) => {
      calls.push({ hook: 'flaky.onRetention', args: days });
      if (flaky.retention) throw new Error('The flaky module failed its retention');
    }),
  ],
});

/** A second household, to show nobody reaches another account's requests. */
export const OTHER = {
  user: { id: '01928c6e-0000-7000-8000-0000000000a1', email: 'riley.other@example.test' },
  account: { id: '01928c6e-0000-7000-8000-0000000000a2', displayId: 'A-OTHER1' },
};

export const actors = {
  member: actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [MINIMAL.account.id] }),
  other: actAs({ kind: 'member', id: OTHER.user.id, accountIds: [OTHER.account.id] }),
  owner: actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] }),
  support: actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['support'] }),
  device: actAs(deviceOn(uuidv7(), MINIMAL.account.id, [PROFILES.first.id])),
  profile: actAs(profileOn(uuidv7(), MINIMAL.account.id, PROFILES.first.id)),
};

export interface PrivacyTest {
  t: TestApp;
  /** Storage under this test's random prefix, for the notes' files. */
  prefix: string;
  close(): Promise<void>;
}

/** The app, seeded: MINIMAL's people and profiles, the other household, and no notes yet. */
export async function setUp(privacy: PrivacyConfig = {}): Promise<PrivacyTest> {
  const t = await createTestApp({
    modules: [
      identity,
      audit,
      profilesModule({ displayPrefix: 'P', settings: z.object({}) }),
      privacyModule(privacy),
      notes,
      flakyModule,
      // The device and profile the tests act as are devices' kinds, read as people.
      deviceKindsModule,
    ],
    product: { buffcore: '0.5.0' },
  });
  await ensureBucket(t.app.env);
  const em = t.app.orm.em.fork();
  await runSeeds(em, 'minimal', t.app.seedSets(), t.app);
  const now = new Date();
  em.create(User, {
    ...OTHER.user,
    name: 'Riley Other',
    emailVerified: true,
    locale: 'es',
    createdAt: now,
    updatedAt: now,
  });
  em.create(Account, { id: OTHER.account.id, displayId: OTHER.account.displayId, kind: 'default' });
  em.create(AccountMember, {
    accountId: OTHER.account.id,
    userId: OTHER.user.id,
    role: 'owner',
    isPrimary: true,
  });
  await em.flush();
  const prefix = `test-privacy-${randomBytes(5).toString('hex')}/`;
  return {
    t,
    prefix,
    async close() {
      const storage = createStorage(t.app.env);
      await storage.removePrefix(prefix);
      const exports = await t.app.orm.em
        .fork()
        .execute<{ id: string }[]>(`select id from privacy_requests where type = 'export'`);
      for (const { id } of exports) await storage.remove(exportKey(id));
      await closeAuth(t.app);
      await t.close();
    },
  };
}

/** Add a note, with a stored file when `file` is given; answers its ID and the file's key. */
export async function addNote(
  p: PrivacyTest,
  note: { accountId: string; profileId?: string; body: string; file?: string },
) {
  const id = uuidv7();
  const fileKey = note.file === undefined ? null : `${p.prefix}notes/${id}.txt`;
  if (fileKey) await createStorage(p.t.app.env).put(fileKey, new TextEncoder().encode(note.file));
  await p.t.app.orm.em
    .fork()
    .execute(
      'insert into test_notes (id, account_id, profile_id, body, file_key) values (?, ?, ?, ?, ?)',
      [id, note.accountId, note.profileId ?? null, note.body, fileKey],
    );
  return { id, fileKey };
}

/** A tiny cookie jar for `inject`. */
export function jar() {
  const cookies = new Map<string, string>();
  return {
    take(setCookie: string | string[] | undefined) {
      for (const c of [setCookie ?? []].flat()) {
        const [pair = ''] = c.split(';');
        const [name = '', value = ''] = pair.split('=');
        if (value) cookies.set(name.trim(), value);
        else cookies.delete(name.trim());
      }
    },
    header: () => [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
    /** The session token inside the signed session cookie. */
    sessionToken: () => {
      const value = [...cookies].find(([k]) => k.endsWith('session_token'))?.[1] ?? '';
      return decodeURIComponent(value).split('.')[0] ?? '';
    },
  };
}

/** Sign the seeded member in for real: answers the headers that carry the session. */
export async function signIn(t: TestApp) {
  const cookies = jar();
  const res = await t.server.inject({
    method: 'POST',
    url: '/v1/auth/sign-in/email',
    payload: { email: MINIMAL.member.email, password: MINIMAL.member.password },
    headers: { origin: t.app.env.APE_APP_URL },
  });
  if (res.statusCode !== 200) throw new Error(`Sign-in failed: ${res.statusCode}`);
  cookies.take(res.headers['set-cookie']);
  return {
    headers: () => ({ cookie: cookies.header(), origin: t.app.env.APE_APP_URL }),
    /** Move the session's sign-in back, in the database and in the sign-in library's cache. */
    async signedInMinutesAgo(minutes: number) {
      const token = cookies.sessionToken();
      const createdAt = new Date(Date.now() - minutes * 60_000);
      await t.app.orm.em
        .fork()
        .execute('update auth_sessions set created_at = ? where token = ?', [createdAt, token]);
      const key = `${t.app.keyPrefix}auth:${token}`;
      const cached = JSON.parse((await t.app.redis.get(key)) ?? 'null');
      if (!cached) return;
      cached.session.createdAt = createdAt;
      await t.app.redis.set(key, JSON.stringify(cached), 'KEEPTTL');
    },
  };
}

/** The privacy days each module's retention hook was called with. */
export const retentionCalls = () =>
  calls
    .filter((c) => c.hook.endsWith('onRetention'))
    .map((c) => ({ hook: c.hook, days: c.args as RetentionDays }));
