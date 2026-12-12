import { randomUUID } from 'node:crypto';
import { route } from '@buffcore/contracts';
import {
  type Actor,
  type Ctx,
  defineExtension,
  defineModule,
  enqueue,
  handle,
  runAction,
} from '@buffcore/server';
import { drainJobs, queuedJobs } from '@buffcore/server/testing';
import { createStorage } from '@buffcore/storage';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AuditLog } from '../audit/index.ts';
import { handOverMailbox, onInboundMail } from '../notifications/index.ts';
import { deleteAccount } from '../shared/test/privacy.ts';
import { toUpload, Upload } from './entities.ts';
import { originalKey, processedKey, uploadKeys } from './files.ts';
import * as uploadApi from './index.ts';
import {
  type DeleteUploadResult,
  deleteUpload,
  type StoreUploadInput,
  type StoreUploadResult,
  storeUpload,
} from './index.ts';
import { ACCOUNT, mia, OTHER, processed, processor, uploadsApp } from './testing.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const bytes = Buffer.from('private example content');
const input = { accountId: ACCOUNT, kind: 'photo', name: 'private.jpg', type: 'image/jpeg', bytes };
const memberDoor = route({
  method: 'POST',
  path: '/v1/ext/keeper/store',
  name: 'store',
  actors: ['member'],
  description: 'Tries the private upload entry from a route.',
  closedBecause: 'Used from a member session.',
  response: z.unknown(),
});
const publicDoor = route({
  method: 'POST',
  path: '/v1/upload-test/probe',
  name: 'probe',
  access: 'public',
  response: z.unknown(),
});

let fixture: Awaited<ReturnType<typeof uploadsApp>>;
let answer: StoreUploadResult | undefined;
let active: 'keeper' | 'bare';
let save: (ctx: Ctx) => Promise<StoreUploadResult>;
let dropped: DeleteUploadResult | undefined;
const saved = new Set<string>();

async function store(ctx: Ctx) {
  answer = await save(ctx);
  if ('id' in answer) saved.add(answer.id);
}

const handler = (key: typeof active) =>
  onInboundMail.add(async (ctx) => {
    if (active === key) await store(ctx);
  });

beforeAll(async () => {
  fixture = await uploadsApp({
    extensions: {
      keeper: { package: '@test/keeper', uploads: ['photo', 'missing', 'shared'] },
      bare: { package: '@test/bare' },
    },
    modules: [
      defineExtension({
        key: 'keeper',
        description: 'Keeps a file.',
        uploads: ['photo', 'missing', 'shared'],
        contributes: [handler('keeper')],
        jobs: [
          { name: 'keeper.copy', run: async (_payload, ctx) => store(ctx) },
          {
            name: 'keeper.drop',
            run: async (payload, ctx) => {
              dropped = await deleteUpload(ctx, (payload as { id: string }).id);
            },
          },
        ],
        routes: [
          handle(memberDoor, async (_req, ctx) =>
            ctx.em.transactional((em) => storeUpload({ ...ctx, em }, input)),
          ),
        ],
      }),
      defineModule({
        key: 'uploadtest',
        description: 'Checks authority when a handler calls a route.',
        routes: [handle(publicDoor, async (_req, ctx) => storeUpload(ctx, input))],
      }),
      defineExtension({
        key: 'bare',
        description: 'Receives a file.',
        contributes: [handler('bare')],
      }),
    ],
  });
});
beforeEach(() => {
  active = 'keeper';
  answer = undefined;
  save = (ctx) => storeUpload(ctx, input);
  processed.length = 0;
  processor.during = null;
});
afterEach(async () => {
  if (!fixture) return;
  const storage = createStorage(fixture.t.app.env);
  for (const id of saved) for (const key of uploadKeys(id)) await storage.remove(key);
  saved.clear();
  const em = fixture.t.app.orm.em.fork();
  await em.nativeDelete(Upload, {});
  await em.nativeDelete(AuditLog, { action: { $in: ['store_upload', 'delete_upload'] } });
});
afterAll(async () => fixture?.close());

/** An account mailbox hands a proved message to the hook through the real transaction. */
const deliver = (accountId = ACCOUNT, actor?: Actor) =>
  handOverMailbox(
    fixture.t.app.ctx(actor ? { actor } : {}),
    {
      mailboxId: randomUUID(),
      uidValidity: '1',
      uid: 1,
      address: 'inbox@example.test',
      accountId,
      raw: Buffer.from('Message-ID: <upload@example.test>\r\n\r\nTest\r\n'),
    },
    { owns: async () => true, advance: async () => {} },
  );

async function refuse(change: Partial<StoreUploadInput>, reason: string) {
  save = (ctx) => storeUpload(ctx, { ...input, ...change });
  await deliver();
  expect(answer).toEqual({ refused: reason });
  expect(await fixture.t.app.orm.em.fork().count(Upload)).toBe(0);
}

it('exports the upload helpers from the public entry', () => {
  expect(Object.keys(uploadApi).sort()).toEqual([
    'ORPHAN_AGE_MS',
    'UPLOADS_SQL',
    'default',
    'deleteUpload',
    'findOrphanOriginals',
    'findUpload',
    'lockUpload',
    'looksWrong',
    'moveUpload',
    'productUploadFile',
    'removeOrphanOriginals',
    'storeUpload',
    'uploadKindNeeds',
    'uploadsConfig',
    'uploadsModule',
  ]);
});

it('keeps an account file through the same row, limits and processing as the member upload', async () => {
  const { app } = fixture.t;
  const limit = Math.floor(0.001 * 1_048_576);
  const atCap = Buffer.alloc(limit, 65);
  save = (ctx) => storeUpload(ctx, { ...input, bytes: atCap, type: ' Image/JPEG; charset=test' });
  await deliver();
  if (!answer || !('id' in answer)) throw new Error('No extension upload');
  const id = answer.id;
  const member = await fixture.upload(
    'photo',
    atCap,
    { ...mia, 'content-type': 'image/jpeg' },
    `?accountId=${ACCOUNT}`,
  );
  expect(member.statusCode).toBe(200);
  const memberUpload = member.json();
  const em = app.orm.em.fork();
  const row = toUpload(await em.findOneOrFail(Upload, { id }));
  expect(answer).toEqual({ id, kind: 'photo', accountId: ACCOUNT, profileId: null });
  expect(row).toEqual({
    ...memberUpload,
    id,
    createdAt: row.createdAt,
    deleteAfter: row.deleteAfter,
  });
  const days = (value: typeof row) => Date.parse(value.deleteAfter) - Date.parse(value.createdAt);
  expect(days(row)).toBe(days(memberUpload));
  const [audit] = await em.find(AuditLog, { action: 'store_upload' });
  expect(audit).toMatchObject({
    actorKind: 'system',
    result: 'ok',
    objectType: 'account',
    objectId: ACCOUNT,
    detail: { extension: 'keeper', kind: 'photo', size: limit, uploadId: id },
  });
  expect(audit?.detail).toEqual({ extension: 'keeper', kind: 'photo', size: limit, uploadId: id });
  await drainJobs(app);
  expect(processed.map((run) => run.upload.id)).toEqual([id, memberUpload.id]);
  expect(processed[0]?.file).toEqual(processed[1]?.file);
  const storage = createStorage(app.env);
  expect(await storage.get(originalKey(id))).toBeNull();
  const data = await storage.get(processedKey(id));
  expect(await new Response(data).text()).toBe(`redacted:${atCap.toString()}`);
  const download = await fixture.t.server.inject({
    method: 'GET',
    url: `/v1/uploads/${id}/file`,
    headers: mia,
  });
  expect(download.statusCode).toBe(200);
  expect(download.body).toBe(`redacted:${atCap.toString()}`);
});

it('rolls back the upload, audit and processing job when the handler fails, and removes the original', async () => {
  const { app } = fixture.t;
  save = async (ctx) => {
    const result = await storeUpload(ctx, input);
    if ('id' in result) {
      saved.add(result.id);
      expect(await ctx.em.count(Upload, { id: result.id })).toBe(1);
      expect(await app.orm.em.fork().count(Upload, { id: result.id })).toBe(0);
    }
    throw new Error('A later write in the hook failed');
  };
  await expect(deliver()).rejects.toMatchObject({ code: 'unavailable' });
  expect(saved.size).toBe(1);
  expect(await app.orm.em.fork().count(Upload)).toBe(0);
  expect(await app.orm.em.fork().count(AuditLog, { action: 'store_upload' })).toBe(0);
  expect(await queuedJobs(app, 'uploads.process')).toEqual([]);
  for (const id of saved) expect(await createStorage(app.env).get(originalKey(id))).toBeNull();
});

it('works from a registered extension job', async () => {
  const { app } = fixture.t;
  await enqueue(app.ctx(), 'keeper.copy');
  await drainJobs(app);
  expect(answer).toMatchObject({ id: expect.any(String), accountId: ACCOUNT });
});

it('refuses a kind outside the grant', async () =>
  refuse({ kind: 'scan', type: 'application/pdf' }, 'forbidden'));

it('refuses the context of an extension without an upload grant', async () => {
  active = 'bare';
  await refuse({}, 'forbidden');
});

it('refuses a member route even when that route belongs to the granted extension', async () => {
  const response = await fixture.t.server.inject({
    method: 'POST',
    url: memberDoor.path,
    headers: mia,
  });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ refused: 'forbidden' });
  expect(await fixture.t.app.orm.em.fork().count(Upload)).toBe(0);
});

it('drops the inbound handler grant when handing work to an action door', async () => {
  save = async (ctx) => (await runAction(ctx, publicDoor)) as StoreUploadResult;
  await deliver();
  expect(answer).toEqual({ refused: 'forbidden' });
});

it('refuses a handler that swaps the transaction entity manager', async () => {
  save = (ctx) =>
    storeUpload(Object.create(ctx, { em: { value: ctx.em.fork() } }) as Ctx, { ...input });
  await deliver();
  expect(answer).toEqual({ refused: 'forbidden' });
  expect(await fixture.t.app.orm.em.fork().count(Upload)).toBe(0);
});

it('refuses another live account id in an account mailbox handler', async () =>
  refuse({ accountId: OTHER.account }, 'forbidden'));

it('refuses a malformed account id', async () =>
  refuse({ accountId: 'private invalid input' }, 'bad_input'));

it('refuses an account that is not live', async () => {
  const accountId = randomUUID();
  save = (ctx) => storeUpload(ctx, { ...input, accountId });
  await deliver(accountId);
  expect(answer).toEqual({ refused: 'account' });
});

it('refuses a file over the product kind limit', async () =>
  refuse({ bytes: Buffer.alloc(1049) }, 'too_big'));

it('refuses a granted kind the product does not take', async () =>
  refuse({ kind: 'missing' }, 'kind'));

it('refuses a media type the kind does not take', async () =>
  refuse({ type: 'text/html' }, 'type'));

it('does not interpret extra properties as higher limits', async () => {
  const inflated = { ...input, bytes: Buffer.alloc(1049), maxMb: 100 };
  await refuse(inflated, 'too_big');
});

it('returns a closed refusal on a failed storage write, with no partial upload, audit or job', async () => {
  const { app } = fixture.t;
  const bucket = app.env.APE_S3_BUCKET;
  app.env.APE_S3_BUCKET = `missing-${randomUUID()}`;
  try {
    await refuse({}, 'storage_unavailable');
    expect(await app.orm.em.fork().count(AuditLog, { action: 'store_upload' })).toBe(0);
    expect(await queuedJobs(app, 'uploads.process')).toEqual([]);
  } finally {
    app.env.APE_S3_BUCKET = bucket;
  }
});

it('keeps content out of a processor failure reported by the worker', async () => {
  processor.during = async (fileCtx) => {
    throw new Error(`${bytes.toString()} ${input.name} ${fileCtx.requestId}`);
  };
  await deliver();
  const { app } = fixture.t;
  await expect(drainJobs(app)).rejects.toThrow(
    /^The "photo" processor failed for upload [a-f0-9-]+$/,
  );
  const [failed] = await queuedJobs(app, 'uploads.process');
  expect(failed?.lastError).not.toContain(bytes.toString());
  expect(failed?.lastError).not.toContain(input.name);
});

it('deletes an upload for an extension within its grant, files in a job after the row', async () => {
  const { app } = fixture.t;
  const storage = createStorage(app.env);
  const row = async (kind: string) => {
    const id = randomUUID();
    await app.orm.em.fork().execute(
      `insert into uploads (id, account_id, kind, status, type, created_at, delete_after)
       values (?, ?, ?, 'ready', 'image/png', now(), now() + interval '1 day')`,
      [id, ACCOUNT, kind],
    );
    await storage.put(processedKey(id), new Uint8Array([1]));
    saved.add(id);
    return id;
  };
  const drop = async (id: string) => {
    dropped = undefined;
    await enqueue(app.ctx(), 'keeper.drop', { id });
    await drainJobs(app);
    return dropped;
  };
  const granted = await row('photo');
  expect(await drop(granted)).toEqual({ deleted: true });
  expect(await app.orm.em.fork().count(Upload, { id: granted })).toBe(0);
  expect(await storage.get(processedKey(granted))).toBeNull();
  const [audit] = await app.orm.em.fork().find(AuditLog, { action: 'delete_upload' });
  expect(audit).toMatchObject({ objectType: 'account', objectId: ACCOUNT, result: 'ok' });

  // A kind its grant doesn't name, an upload already gone, and a caller that isn't a handler.
  const other = await row('scan');
  expect(await drop(other)).toEqual({ refused: 'forbidden' });
  expect(await drop(granted)).toEqual({ refused: 'gone' });
  const outside = await app.orm.em
    .fork()
    .transactional((em) => deleteUpload({ ...app.ctx(), em }, other));
  expect(outside).toEqual({ refused: 'forbidden' });
  expect(await app.orm.em.fork().count(Upload, { id: other })).toBe(1);
});

it('stores a kind the product owns for no account, which no account reads or deletes', async () => {
  const { app } = fixture.t;
  save = (ctx) => storeUpload(ctx, { ...input, kind: 'shared', type: 'image/png' });
  await deliver();
  if (!answer || !('id' in answer)) throw new Error('No extension upload');
  const { id } = answer;
  expect(answer).toEqual({ id, kind: 'shared', accountId: null, profileId: null });
  const row = await app.orm.em.fork().findOneOrFail(Upload, { id });
  expect(row.accountId).toBeNull();
  // Who stored it: the actor's ID, or `system` for a hook or job with no person acting.
  expect(row.uploadedBy).toBe('system');
  const person = {
    kind: 'operator',
    id: '01928c6e-0000-7000-8000-0000000000e7',
    roles: ['owner'],
  } as Actor;
  await deliver(ACCOUNT, person);
  if (!answer || !('id' in answer)) throw new Error('No extension upload');
  const byPerson = await app.orm.em.fork().findOneOrFail(Upload, { id: answer.id });
  expect(byPerson.uploadedBy).toBe(person.id);
  const read = await fixture.t.server.inject({
    method: 'GET',
    url: `/v1/uploads/${id}`,
    headers: mia,
  });
  expect(read.statusCode).toBe(404);
  const [audit] = await app.orm.em.fork().find(AuditLog, { action: 'store_upload' });
  expect(audit).toMatchObject({ objectType: 'upload', objectId: id });
  const answers = await app.orm.em.transactional((em) =>
    deleteAccount({ ...app.ctx(), em }, { accountId: ACCOUNT, anonymousId: randomUUID() }),
  );
  expect(answers.flatMap((a) => a?.storageKeys ?? [])).not.toContain(processedKey(id));
  expect(await app.orm.em.fork().count(Upload, { id })).toBe(1);
});
