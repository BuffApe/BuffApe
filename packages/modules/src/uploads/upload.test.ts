import { Readable } from 'node:stream';
import type { Upload } from '@buffcore/contracts/uploads';
import { actAs, drainJobs, type TestApp } from '@buffcore/server/testing';
import { createStorage } from '@buffcore/storage';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MINIMAL } from '../identity/seeds.ts';
import type { UploadKind } from './config.ts';
import { KEEP_FOREVER } from './entities.ts';
import { originalKey, processedKey } from './files.ts';
import { uploadsModule } from './manifest.ts';
import { processUpload } from './process.ts';
import {
  ACCOUNT,
  first,
  mia,
  OTHER,
  otherMember,
  owner,
  processed,
  processor,
  second,
  tablet,
  type UploadsTest,
  uploadsApp,
} from './testing.ts';
import { createUpload } from './upload.ts';

const png = { 'content-type': 'image/png' };
const WRITER = '01928c6e-0000-7000-8000-0000000000e9';
const forAccount = `?accountId=${ACCOUNT}`;
const forFirst = `${forAccount}&profileId=${first.id}`;

describe('uploading', () => {
  let u: UploadsTest;
  let t: TestApp;
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const statuses = async () =>
    (await sql<{ status: string }>('select status from uploads order by id')).map((r) => r.status);
  /** A stored object's text, or null when there is none. */
  const stored = async (key: string) => {
    const stream = await createStorage(t.app.env).get(key);
    return stream ? new Response(stream).text() : null;
  };

  beforeAll(async () => {
    u = await uploadsApp();
    t = u.t;
  });
  afterAll(async () => {
    await u?.close();
  });
  beforeEach(async () => {
    processed.length = 0;
    Object.assign(processor, { fail: false, answer: null, during: null });
    await drainJobs(t.app).catch(() => undefined);
    await sql('delete from uploads');
  });

  it('takes a member’s file for their account and one of its profiles, stored privately until the worker', async () => {
    // The consent feature is off here: no profile's consent is asked for.
    expect(t.app.modules.some((m) => m.key === 'consent')).toBe(false);
    const res = await u.upload('photo', 'a made-up photo', { ...mia, ...png }, forFirst);
    expect(res.statusCode).toBe(200);
    const upload = res.json() as Upload;
    expect(upload).toMatchObject({
      kind: 'photo',
      accountId: ACCOUNT,
      profileId: first.id,
      status: 'waiting',
      type: 'image/png',
    });
    const days = (Date.parse(upload.deleteAfter) - Date.parse(upload.createdAt)) / 86_400_000;
    expect(days).toBe(7);
    expect(await stored(originalKey(upload.id))).toBe('a made-up photo');
    expect(await stored(processedKey(upload.id))).toBeNull();

    // The account's own: no profile named. A type's case and parameters don't matter.
    const own = await u.upload(
      'photo',
      'x',
      { ...mia, 'content-type': 'IMAGE/JPEG; q=1' },
      forAccount,
    );
    expect(own.json()).toMatchObject({ profileId: null, type: 'image/jpeg' });
  });

  it('takes a device’s file for the profile it acts as, whatever the query names', async () => {
    const res = await u.upload(
      'scan',
      '%PDF made-up',
      { ...tablet(second.id), 'content-type': 'application/pdf' },
      `?accountId=${OTHER.account}&profileId=${OTHER.profile}`,
    );
    expect(res.json()).toMatchObject({ accountId: ACCOUNT, profileId: second.id, kind: 'scan' });
  });

  it('refuses a type the kind doesn’t take, before reading the body', async () => {
    for (const type of ['image/gif', 'application/pdf', 'text/plain']) {
      const res = await u.upload('photo', 'x', { ...mia, 'content-type': type }, forAccount);
      expect(res.statusCode).toBe(415);
      expect(res.json()).toMatchObject({
        code: 'upload_type_refused',
        details: { types: ['image/png', 'image/jpeg'] },
      });
    }
    const untyped = await t.server.inject({
      method: 'POST',
      url: `/v1/uploads/photo${forAccount}`,
      headers: mia,
      payload: Buffer.from('x'),
    });
    expect(untyped.statusCode).toBe(415);
    expect(await statuses()).toEqual([]);
  });

  it('refuses a file over the kind’s cap, whether or not it says its length', async () => {
    const cap = Math.floor(0.001 * 1_048_576);
    const over = Buffer.alloc(cap + 1, 1);
    const res = await u.upload(
      'photo',
      over,
      { ...mia, ...png, 'accept-language': 'es' },
      forAccount,
    );
    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({
      code: 'upload_too_large',
      details: { maxMb: 0.001 },
      message: 'Este archivo es demasiado grande: el máximo es 0,001 MB.',
    });
    // Sent in pieces, with no length: the cap stops it as it arrives.
    const streamed = await t.server.inject({
      method: 'POST',
      url: `/v1/uploads/photo${forAccount}`,
      headers: { ...mia, ...png },
      payload: Readable.from([over.subarray(0, 600), over.subarray(600)]),
    });
    expect(streamed.statusCode).toBe(413);
    expect(streamed.json().code).toBe('upload_too_large');
    expect(await statuses()).toEqual([]);

    const atCap = await u.upload('photo', Buffer.alloc(cap, 1), { ...mia, ...png }, forAccount);
    expect(atCap.statusCode).toBe(200);
  });

  it('refuses an empty file, and a kind the product doesn’t declare', async () => {
    expect((await u.upload('photo', '', { ...mia, ...png }, forAccount)).statusCode).toBe(400);
    expect((await u.upload('video', 'x', { ...mia, ...png }, forAccount)).statusCode).toBe(404);
    expect(await statuses()).toEqual([]);
  });

  it('lets only a member of the account, or a device acting as a profile, upload', async () => {
    const refused = [
      [{}, forAccount, 401],
      [otherMember, forAccount, 403],
      [mia, '', 403],
      [owner, forAccount, 403],
      [tablet(), forAccount, 403],
      [
        actAs({
          kind: 'operator',
          id: MINIMAL.owner.id,
          roles: ['owner'],
          accountIds: [ACCOUNT],
          preview: {},
        }),
        forAccount,
        403,
      ],
      [actAs({ kind: 'profile', id: first.id, accountId: ACCOUNT, preview: {} }), '', 403],
      [mia, `${forAccount}&profileId=${OTHER.profile}`, 404],
      [mia, `${forAccount}&profileId=not-an-id`, 400],
    ] as const;
    for (const [headers, query, status] of refused) {
      const res = await u.upload('photo', 'x', { ...headers, ...png }, query);
      expect(res.statusCode, `${JSON.stringify(headers)} ${query}`).toBe(status);
    }
    // An account or a profile being deleted takes no new uploads.
    await sql('update profiles set deleted_at = now() where id = ?', [second.id]);
    expect(
      (await u.upload('photo', 'x', { ...mia, ...png }, `${forAccount}&profileId=${second.id}`))
        .statusCode,
    ).toBe(404);
    await sql('update profiles set deleted_at = null where id = ?', [second.id]);
    await sql('update accounts set deleted_at = now() where id = ?', [OTHER.account]);
    const leaving = `?accountId=${OTHER.account}`;
    expect((await u.upload('photo', 'x', { ...otherMember, ...png }, leaving)).statusCode).toBe(
      404,
    );
    await sql('update accounts set deleted_at = null where id = ?', [OTHER.account]);
    expect(await statuses()).toEqual([]);
  });

  it('runs the processor once on the worker, as the uploader; then the original is gone', async () => {
    const res = await u.upload('photo', 'a made-up photo', { ...tablet(first.id), ...png });
    const { id } = res.json() as Upload;
    await drainJobs(t.app);
    expect(processed).toHaveLength(1);
    const [run] = processed;
    expect(new TextDecoder().decode(run?.file.bytes)).toBe('a made-up photo');
    expect(run?.file.type).toBe('image/png');
    expect(run?.upload).toEqual({ id, kind: 'photo', accountId: ACCOUNT, profileId: first.id });
    expect(run?.actor).toMatchObject({ kind: 'profile', id: first.id });
    expect(await stored(originalKey(id))).toBeNull();
    expect(await stored(processedKey(id))).toBe('redacted:a made-up photo');
    expect(await statuses()).toEqual(['ready']);

    // Run again (a job queued twice, or a retry): the processor doesn't run a second time.
    await processUpload({ uploadId: id }, t.app.ctx());
    expect(processed).toHaveLength(1);
  });

  it('keeps a kind with no keepDays until it is deleted, with its size', async () => {
    const res = await u.upload('kept', 'kept', { ...mia, ...png }, forAccount);
    const { id, deleteAfter } = res.json() as Upload;
    expect(deleteAfter).toBe(KEEP_FOREVER.toISOString());
    await drainJobs(t.app);
    const [row] = await sql<{ bytes: number }>('select bytes from uploads where id = ?', [id]);
    expect(Number(row?.bytes)).toBe('redacted:kept'.length);
    expect(await stored(processedKey(id))).toBe('redacted:kept');
  });

  it('lets only Owner and the kind’s roles upload and read a kind the product owns', async () => {
    const writer = actAs({ kind: 'operator', id: WRITER, roles: ['writer'] });
    const reader = actAs({ kind: 'operator', id: WRITER, roles: ['reader'] });
    for (const headers of [mia, reader, owner]) {
      const refused = await u.upload('shared', 'x', { ...headers, ...png }, forAccount);
      expect(refused.statusCode).toBe(headers === owner ? 200 : 403);
    }
    const res = await u.upload('shared', 'x', { ...writer, ...png }, forAccount);
    const made = res.json() as Upload;
    expect(made).toMatchObject({ kind: 'shared', accountId: null, profileId: null });
    const [row] = await sql<{ uploaded_by: string }>(
      'select uploaded_by from uploads where id = ?',
      [made.id],
    );
    expect(row?.uploaded_by).toBe(WRITER);
    const read = (headers: Record<string, string>) =>
      t.server.inject({ method: 'GET', url: `/v1/uploads/${made.id}`, headers });
    expect((await read(writer)).statusCode).toBe(200);
    expect((await read(mia)).statusCode).toBe(404);
    expect((await read(reader)).statusCode).toBe(404);
  });

  it('keeps the type the processor answers', async () => {
    processor.answer = { bytes: new TextEncoder().encode('jpeg'), type: 'Image/JPEG' };
    const { id } = (await u.upload('photo', 'x', { ...mia, ...png }, forAccount)).json() as Upload;
    await drainJobs(t.app);
    const [row] = await sql<{ type: string }>('select type from uploads where id = ?', [id]);
    expect(row?.type).toBe('image/jpeg');
  });

  it('fails an upload whose processor throws or answers no file, keeping no file', async () => {
    for (const fail of [
      { fail: true },
      { answer: { bytes: 'x', type: 'image/png' } },
      { answer: { bytes: new Uint8Array(1), type: '' } },
    ]) {
      Object.assign(processor, { fail: false, answer: null }, fail);
      const { id } = (
        await u.upload('photo', 'x', { ...mia, ...png }, forAccount)
      ).json() as Upload;
      await expect(drainJobs(t.app)).rejects.toThrow();
      expect(await stored(originalKey(id))).toBeNull();
      expect(await stored(processedKey(id))).toBeNull();
      // Never processed again.
      const runs = processed.length;
      await processUpload({ uploadId: id }, t.app.ctx());
      expect(processed).toHaveLength(runs);
    }
    expect(await statuses()).toEqual(['failed', 'failed', 'failed']);
  });

  it('keeps no file of an upload deleted while it was processed', async () => {
    processor.during = async (ctx, upload) => {
      await ctx.em.fork().execute('delete from uploads where id = ?', [upload.id]);
    };
    const { id } = (await u.upload('photo', 'x', { ...mia, ...png }, forAccount)).json() as Upload;
    await drainJobs(t.app);
    expect(await stored(originalKey(id))).toBeNull();
    expect(await stored(processedKey(id))).toBeNull();
  });

  it('keeps nothing of an upload it can’t record', async () => {
    const ctx = t.app.ctx({
      actor: { kind: 'member', id: MINIMAL.member.id, accountIds: [ACCOUNT] },
    });
    const file = { bytes: new Uint8Array([1]), type: 'image/png' };
    const owner = { accountId: ACCOUNT, profileId: 'not-an-id' };
    await expect(createUpload(ctx, 'photo', owner, file)).rejects.toThrow();
    expect(await statuses()).toEqual([]);
  });

  it('fails an upload whose kind the product no longer declares', async () => {
    const id = '01928c6e-0000-7000-8000-0000000000d1';
    await createStorage(t.app.env).put(originalKey(id), new Uint8Array([1]));
    await sql(
      `insert into uploads (id, account_id, kind, status, type, created_at, delete_after)
       values (?, ?, 'gone', 'waiting', 'image/png', now(), now() + interval '1 day')`,
      [id, ACCOUNT],
    );
    await expect(processUpload({ uploadId: id }, t.app.ctx())).rejects.toThrow(/isn't declared/);
    expect(await statuses()).toEqual(['failed']);
    expect(await stored(originalKey(id))).toBeNull();
  });
});

describe('upload kinds', () => {
  const process: UploadKind['process'] = async (file) => file;
  const kind = { types: ['image/png'], maxMb: 1, keepDays: 1, process };

  it('are checked when the module is made', () => {
    const made = (key: string, change: Partial<UploadKind>) => () =>
      uploadsModule({ kinds: { [key]: { ...kind, ...change } } });
    expect(made('photo', {})).not.toThrow();
    expect(made('Photo', {})).toThrow('Upload kind "Photo": its key must be');
    expect(made('photo', { types: [] })).toThrow('its types must be');
    expect(made('photo', { types: ['image/PNG'] })).toThrow('its types must be');
    expect(made('photo', { maxMb: 0 })).toThrow('its maxMb must be more than 0');
    expect(made('photo', { keepDays: Number.NaN })).toThrow('its keepDays must be more than 0');
    expect(made('photo', { keepDays: null })).not.toThrow();
    expect(made('photo', { owner: 'product', roles: ['writer'] })).not.toThrow();
    expect(made('photo', { owner: 'team' as never })).toThrow('its owner must be');
    expect(made('photo', { roles: ['writer'] })).toThrow('only a kind the product owns');
    expect(made('photo', { process: undefined as never })).toThrow('it needs a process function');
  });
});
