import type { Upload } from '@buffcore/contracts/uploads';
import { diffSql, migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import type { PrivacyExport, RetentionDays } from '@buffcore/server';
import { actAs, drainJobs, type TestApp } from '@buffcore/server/testing';
import { createStorage } from '@buffcore/storage';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MINIMAL } from '../identity/seeds.ts';
import { onRetention } from '../privacy/index.ts';
import { deleteAccount, deleteProfile, exportParts } from '../shared/test/privacy.ts';
import { originalKey, processedKey } from './files.ts';
import { extensionOf } from './privacy.ts';
import {
  ACCOUNT,
  first,
  mia,
  OTHER,
  otherMember,
  owner,
  second,
  tablet,
  type UploadsTest,
  uploadsApp,
} from './testing.ts';

/** The privacy module's ZIP takes paths like this one only (privacy/export.ts). */
const SAFE_PATH = /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/;
const DAYS = {
  sessionLog: 90,
  aiPayloads: 30,
  notifications: 90,
  exports: 7,
  events: 761,
  audit: 2557,
} satisfies RetentionDays;

describe('uploads and privacy', () => {
  let u: UploadsTest;
  let t: TestApp;
  const png = { 'content-type': 'image/png' };
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const ids = async () =>
    (await sql<{ id: string }>('select id from uploads order by id')).map((r) => r.id);
  const stored = async (key: string) => {
    const stream = await createStorage(t.app.env).get(key);
    return stream ? new Response(stream).text() : null;
  };
  /** Upload a file as the member: for the account, or about one of its profiles. */
  const add = async (body: string, profileId?: string, process = true) => {
    const query = `?accountId=${ACCOUNT}${profileId ? `&profileId=${profileId}` : ''}`;
    const upload = (await u.upload('photo', body, { ...mia, ...png }, query)).json() as Upload;
    if (process) await drainJobs(t.app);
    return upload;
  };

  beforeAll(async () => {
    u = await uploadsApp();
    t = u.t;
  });
  afterAll(async () => {
    await u?.close();
  });
  beforeEach(async () => {
    await sql('delete from uploads');
  });

  it('exports the account’s uploads, and the processed files of the ready ones', async () => {
    const photo = await add('first', first.id);
    const waiting = await add('later', undefined, false);
    const elsewhere = (
      await u.upload('photo', 'other', { ...otherMember, ...png }, `?accountId=${OTHER.account}`)
    ).json();
    const parts: PrivacyExport[] = await exportParts(t.app, ACCOUNT);
    const part = parts.find((p) => p.json?.['uploads/uploads.json']);
    const rows = part?.json?.['uploads/uploads.json'] as Upload[];
    expect(rows.map((r) => [r.id, r.status, r.profileId])).toEqual([
      [photo.id, 'ready', first.id],
      [waiting.id, 'waiting', null],
    ]);
    const path = `uploads/files/${photo.id}.png`;
    expect(part?.files).toEqual({ [path]: processedKey(photo.id) });
    expect(path).toMatch(SAFE_PATH);
    expect(await stored(processedKey(photo.id))).toBe('redacted:first');
    expect(JSON.stringify(parts)).not.toContain(elsewhere.id);
    await drainJobs(t.app);
  });

  it('names a file by its type', () => {
    expect(extensionOf('image/jpeg')).toBe('jpeg');
    expect(extensionOf('image/svg+xml')).toBe('svg');
    expect(extensionOf('application/vnd.example.x')).toBe('vndexample');
    expect(extensionOf('nothing')).toBe('bin');
  });

  it('removes uploads on their day, files and all, and keeps the others', async () => {
    const kept = await add('kept');
    const due = await add('due', first.id);
    const dueWaiting = await add('never processed', undefined, false);
    await sql(`update uploads set delete_after = now() - interval '1 second' where id in (?, ?)`, [
      due.id,
      dueWaiting.id,
    ]);
    expect(await stored(originalKey(dueWaiting.id))).toBe('never processed');

    await onRetention.call(t.app, t.app.ctx(), DAYS);
    expect(await ids()).toEqual([kept.id]);
    for (const { id } of [due, dueWaiting]) {
      expect(await stored(originalKey(id))).toBeNull();
      expect(await stored(processedKey(id))).toBeNull();
    }
    expect(await stored(processedKey(kept.id))).toBe('redacted:kept');
    // Nothing due: nothing happens.
    await onRetention.call(t.app, t.app.ctx(), DAYS);
    expect(await ids()).toEqual([kept.id]);
  });

  // Last but one: the core modules' hooks really delete the seeded profile and account.
  it('deletes a profile’s or an account’s uploads in the deletion, and leaves their files for after it', async () => {
    const aboutFirst = await add('first', first.id);
    const aboutSecond = (
      await u.upload('photo', 'second', { ...tablet(second.id), ...png })
    ).json() as Upload;
    const ofAccount = await add('account');
    const elsewhere = (
      await u.upload('photo', 'other', { ...otherMember, ...png }, `?accountId=${OTHER.account}`)
    ).json() as Upload;
    await drainJobs(t.app);
    const anonymousId = uuidv7();
    const inTransaction = <R>(run: (ctx: ReturnType<TestApp['app']['ctx']>) => Promise<R>) =>
      t.app.orm.em.transactional((em) => run({ ...t.app.ctx(), em }));

    const forProfile = await inTransaction((ctx) =>
      deleteProfile(ctx, { profileId: first.id, accountId: ACCOUNT, anonymousId }),
    );
    expect(forProfile.flatMap((a) => a?.storageKeys ?? [])).toEqual([
      originalKey(aboutFirst.id),
      processedKey(aboutFirst.id),
    ]);
    expect(await ids()).toEqual([aboutSecond.id, ofAccount.id, elsewhere.id].sort());
    // The hook leaves the files: the privacy module removes them once the deletion commits.
    expect(await stored(processedKey(aboutFirst.id))).toBe('redacted:first');

    const account = { accountId: ACCOUNT, profileIds: [first.id, second.id], anonymousId };
    const answers = await inTransaction((ctx) => deleteAccount(ctx, account));
    const keys = answers.flatMap((a) => a?.storageKeys ?? []);
    expect(keys.sort()).toEqual(
      [aboutSecond.id, ofAccount.id].flatMap((id) => [originalKey(id), processedKey(id)]).sort(),
    );
    expect(await ids()).toEqual([elsewhere.id]);
  });

  it('keeps files the product owns through an account’s deletion, forgetting who uploaded them', async () => {
    const writer = '01928c6e-0000-7000-8000-0000000000e8';
    const shared = (
      await u.upload('shared', 'shared', {
        ...actAs({ kind: 'operator', id: writer, roles: ['writer'], accountIds: [ACCOUNT] }),
        ...png,
      })
    ).json() as Upload;
    const byOwner = (await u.upload('shared', 'owner', { ...owner, ...png })).json() as Upload;
    await drainJobs(t.app);
    const anonymousId = uuidv7();
    const answers = await t.app.orm.em.transactional((em) =>
      deleteAccount({ ...t.app.ctx(), em }, { accountId: ACCOUNT, userIds: [writer], anonymousId }),
    );
    expect(answers.flatMap((a) => a?.storageKeys ?? [])).not.toContain(processedKey(shared.id));
    const rows = await sql<{ id: string; uploaded_by: string }>(
      'select id, uploaded_by from uploads where account_id is null order by id',
    );
    expect(rows).toEqual(
      [
        { id: shared.id, uploaded_by: anonymousId },
        { id: byOwner.id, uploaded_by: MINIMAL.owner.id },
      ].sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(await stored(processedKey(shared.id))).toBe('redacted:shared');
  });

  it('migrates down and up again', async () => {
    const em = t.app.orm.em.fork();
    const sets = t.app.migrationSets();
    const tables = async () =>
      (await em.execute("select 1 from pg_tables where tablename = 'uploads'")).length;
    const bytes = async () =>
      (
        await em.execute(
          "select 1 from information_schema.columns where table_name = 'uploads' and column_name = 'bytes'",
        )
      ).length;
    // The product's own uploads keep it from going down until they go.
    await em.execute(
      `insert into uploads (id, account_id, kind, status, type, created_at, delete_after)
       values (?, null, 'shared', 'ready', 'image/png', now(), now())`,
      [uuidv7()],
    );
    await expect(migrateDown(em, sets)).rejects.toThrow(/Delete the uploads the product owns/);
    await em.execute('delete from uploads where account_id is null');
    expect(await migrateDown(em, sets)).toBe('uploads/0002-product-uploads');
    expect(await bytes()).toBe(0);
    expect(await migrateDown(em, sets)).toBe('uploads/0001-init');
    expect(await tables()).toBe(0);
    expect(await migrateUp(em, sets)).toEqual([
      'uploads/0001-init',
      'uploads/0002-product-uploads',
    ]);
    expect(await tables()).toBe(1);
    expect(await bytes()).toBe(1);
    expect((await diffSql(t.app.orm)).up).not.toMatch(/"uploads"/);
  });
});
