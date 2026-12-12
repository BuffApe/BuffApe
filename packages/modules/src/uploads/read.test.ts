import type { Upload } from '@buffcore/contracts/uploads';
import { actAs, drainJobs, type TestApp } from '@buffcore/server/testing';
import { createStorage } from '@buffcore/storage';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MINIMAL } from '../identity/seeds.ts';
import { processedKey } from './files.ts';
import { lockUpload, UPLOADS_SQL } from './lookups.ts';
import { moveUpload } from './move.ts';
import {
  ACCOUNT,
  first,
  mia,
  OTHER,
  otherMember,
  owner,
  ownerInFamily,
  second,
  tablet,
  type UploadsTest,
  uploadsApp,
} from './testing.ts';

describe('reading an upload', () => {
  let u: UploadsTest;
  let t: TestApp;
  /** An upload about the first profile, one about the account only, one about the second. */
  let aboutFirst: Upload;
  let ofAccount: Upload;
  let aboutSecond: Upload;

  const read = (id: string, headers: Record<string, string>) =>
    t.server.inject({ method: 'GET', url: `/v1/uploads/${id}`, headers });
  const file = (id: string, headers: Record<string, string>) =>
    t.server.inject({ method: 'GET', url: `/v1/uploads/${id}/file`, headers });
  /** The status of reading an upload, and of reading its file, as these headers. */
  const both = async (id: string, headers: Record<string, string>) => [
    (await read(id, headers)).statusCode,
    (await file(id, headers)).statusCode,
  ];

  beforeAll(async () => {
    u = await uploadsApp();
    t = u.t;
    const png = { 'content-type': 'image/png' };
    const query = `?accountId=${ACCOUNT}`;
    aboutFirst = (
      await u.upload('photo', 'first', { ...mia, ...png }, `${query}&profileId=${first.id}`)
    ).json();
    ofAccount = (await u.upload('photo', 'account', { ...mia, ...png }, query)).json();
    aboutSecond = (await u.upload('photo', 'second', { ...tablet(second.id), ...png })).json();
    await drainJobs(t.app);
  });
  afterAll(async () => {
    await u?.close();
  });

  it('lets the account’s members read it and its processed file', async () => {
    const res = await read(aboutFirst.id, mia);
    expect(res.json()).toMatchObject({ id: aboutFirst.id, status: 'ready', type: 'image/png' });
    const got = await file(aboutFirst.id, mia);
    expect(got.statusCode).toBe(200);
    expect(got.body).toBe('redacted:first');
    expect(got.headers).toMatchObject({
      'content-type': 'image/png',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    });
    // The member reads every upload of the account, whichever profile it is about.
    for (const { id } of [ofAccount, aboutSecond]) expect(await both(id, mia)).toEqual([200, 200]);
    // An operator who is a member of the account reads it as a member.
    expect(await both(aboutFirst.id, ownerInFamily)).toEqual([200, 200]);
  });

  it('lets a device read it only while acting as the profile it is about', async () => {
    expect(await both(aboutFirst.id, tablet(first.id))).toEqual([200, 200]);
    expect((await file(aboutFirst.id, tablet(first.id))).body).toBe('redacted:first');
    expect(await both(aboutSecond.id, tablet(second.id))).toEqual([200, 200]);
    // Another profile on the same device, or none picked: as if it weren't there.
    expect(await both(aboutFirst.id, tablet(second.id))).toEqual([404, 404]);
    expect(await both(aboutFirst.id, tablet())).toEqual([404, 404]);
    // The account's own upload is about no profile: no device reads it.
    expect(await both(ofAccount.id, tablet(first.id))).toEqual([404, 404]);
  });

  it('refuses everyone else', async () => {
    const others = [
      otherMember,
      // An operator who isn't a member of the account has no reason to read it.
      owner,
      actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['support'] }),
      actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [ACCOUNT], preview: {} }),
      actAs({ kind: 'profile', id: OTHER.profile, accountId: OTHER.account }),
      // The right profile with another account: the account must match too.
      actAs({ kind: 'profile', id: first.id, accountId: OTHER.account }),
    ];
    for (const headers of others) {
      expect(await both(aboutFirst.id, headers), JSON.stringify(headers)).toEqual([404, 404]);
    }
    expect(await both(aboutFirst.id, {})).toEqual([401, 401]);
    // An agent: the server keeps it off the route (only routes offered to machines), and the file is 404.
    expect(await both(aboutFirst.id, actAs({ kind: 'agent', id: 'support-agent' }))).toEqual([
      403, 404,
    ]);
    // An ID that isn't one is a route's bad request, and a file nobody has.
    expect(await both('not-an-id', mia)).toEqual([400, 404]);
  });

  it('says it isn’t ready while it waits', async () => {
    const png = { 'content-type': 'image/png' };
    const waiting = (
      await u.upload('photo', 'later', { ...mia, ...png }, `?accountId=${ACCOUNT}`)
    ).json();
    expect((await read(waiting.id, mia)).json().status).toBe('waiting');
    const res = await file(waiting.id, mia);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'upload_not_ready', details: { status: 'waiting' } });
    await drainJobs(t.app);
    expect((await file(waiting.id, mia)).statusCode).toBe(200);
  });

  it('says not found when a ready upload’s file is missing from storage', async () => {
    await createStorage(t.app.env).remove(processedKey(aboutSecond.id));
    expect(await both(aboutSecond.id, mia)).toEqual([200, 404]);
  });

  it('is gone on its day, before the daily job removes it', async () => {
    await t.app.orm.em
      .fork()
      .execute(`update uploads set delete_after = now() - interval '1 second' where id = ?`, [
        ofAccount.id,
      ]);
    expect(await both(ofAccount.id, mia)).toEqual([404, 404]);
  });

  it('moves an account upload with its bytes: old members get 404 and the new account reads it', async () => {
    const upload = (
      await u.upload(
        'photo',
        'move me',
        { ...mia, 'content-type': 'image/png' },
        `?accountId=${ACCOUNT}`,
      )
    ).json();
    await drainJobs(t.app);
    expect(await moveUpload(t.app.orm.em.fork(), upload.id, OTHER.account, ACCOUNT)).toBe(false);
    expect(await moveUpload(t.app.orm.em.fork(), aboutFirst.id, ACCOUNT, OTHER.account)).toBe(
      false,
    );
    expect(await moveUpload(t.app.orm.em.fork(), upload.id, ACCOUNT, OTHER.account)).toBe(true);
    expect(await both(upload.id, mia)).toEqual([404, 404]);
    const headers = actAs({ kind: 'member', id: OTHER.member, accountIds: [OTHER.account] });
    expect(await both(upload.id, headers)).toEqual([200, 200]);
    expect((await file(upload.id, headers)).body).toBe('redacted:move me');
  });

  it("offers its rows to another package's SQL, and locks one in the caller's transaction", async () => {
    const em = t.app.orm.em.fork();
    const rows = await em.execute<{ kind: string; type: string; status: string }[]>(
      `select kind, type, status from ${UPLOADS_SQL} u where u.id = ? and u.delete_after > now()`,
      [aboutFirst.id],
    );
    expect(rows).toEqual([{ kind: 'photo', type: 'image/png', status: 'ready' }]);
    await em.transactional(async (tx) => {
      await lockUpload(tx, aboutFirst.id, 'share');
      await lockUpload(tx, aboutFirst.id);
    });
    // The mode goes into the SQL text: anything but the two is refused before any query.
    const bad = 'share nowait; drop table uploads' as 'share';
    await expect(lockUpload(em, aboutFirst.id, bad)).rejects.toThrow('no lock mode');
  });
});
