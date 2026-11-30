import { randomUUID } from 'node:crypto';
import { defineExtension, enqueue } from '@buffcore/server';
import { drainJobs } from '@buffcore/server/testing';
import { createStorage } from '@buffcore/storage';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { AuditLog } from '../audit/index.ts';
import { handOverMailbox, onInboundMail } from '../notifications/index.ts';
import { Upload } from './entities.ts';
import { uploadKeys } from './files.ts';
import { type StoreUploadResult, storeUpload } from './index.ts';
import { ACCOUNT, OTHER, uploadsApp } from './testing.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

/** The account a bound handler's job names in its payload; the job stores for it, as told. */
const results: StoreUploadResult[] = [];
let fixture: Awaited<ReturnType<typeof uploadsApp>>;

beforeAll(async () => {
  fixture = await uploadsApp({
    extensions: { keeper: { package: '@test/keeper', uploads: ['photo'] } },
    modules: [
      defineExtension({
        key: 'keeper',
        description: 'Keeps a file from its job.',
        uploads: ['photo'],
        // The mailbox binds this hook to its account; the job it queues takes the payload's.
        contributes: [
          onInboundMail.add(async (ctx) => {
            await enqueue(ctx, 'keeper.copy', { accountId: ctx.accountId }, { key: 'copy' });
          }),
        ],
        jobs: [
          {
            name: 'keeper.copy',
            run: async (payload, ctx) => {
              const { accountId } = payload as { accountId: string };
              results.push(
                await storeUpload(ctx, {
                  accountId,
                  kind: 'photo',
                  name: 'a.jpg',
                  type: 'image/jpeg',
                  bytes: Buffer.from('private example content'),
                }),
              );
            },
          },
        ],
      }),
    ],
  });
});
afterEach(async () => {
  results.length = 0;
  const em = fixture.t.app.orm.em.fork();
  const storage = createStorage(fixture.t.app.env);
  for (const { id } of await em.find(Upload, {})) {
    for (const key of uploadKeys(id)) await storage.remove(key);
  }
  await em.nativeDelete(Upload, {});
  await em.nativeDelete(AuditLog, { action: 'store_upload' });
  await em.execute('delete from buffcore_jobs');
});
afterAll(async () => fixture?.close());

/** A mailbox of `bound` hands over a message; the hook queues the job, which names `named`. */
async function deliver(bound: string, named: string) {
  await handOverMailbox(
    fixture.t.app.ctx(),
    {
      mailboxId: randomUUID(),
      uidValidity: '1',
      uid: 1,
      address: 'inbox@example.test',
      accountId: bound,
      raw: Buffer.from('Message-ID: <job@example.test>\r\n\r\nTest\r\n'),
    },
    { owns: async () => true, advance: async () => {} },
  );
  // The hook put its own account in the payload; a job's payload is its input, so name another.
  if (named !== bound) {
    await fixture.t.app.orm.em
      .fork()
      .execute(`update buffcore_jobs set payload = jsonb_build_object('accountId', ?::text)`, [
        named,
      ]);
  }
  await drainJobs(fixture.t.app);
}
const audits = () => fixture.t.app.orm.em.fork().find(AuditLog, { action: 'store_upload' });

it('stores for the account its job’s hook was bound to, and audits that account', async () => {
  await deliver(ACCOUNT, ACCOUNT);
  expect(results).toEqual([
    { id: expect.any(String), kind: 'photo', accountId: ACCOUNT, profileId: null },
  ]);
  const [audit] = await audits();
  expect(audit).toMatchObject({ objectType: 'account', objectId: ACCOUNT, result: 'ok' });
  expect(await fixture.t.app.orm.em.fork().count(Upload, { accountId: ACCOUNT })).toBe(1);
});

it('refuses another live account even when the job is given it, and keeps nothing', async () => {
  await deliver(ACCOUNT, OTHER.account);
  expect(results).toEqual([{ refused: 'forbidden' }]);
  expect(await fixture.t.app.orm.em.fork().count(Upload)).toBe(0);
  expect(await audits()).toEqual([]);
});

it('keeps a job queued by account B from storing for A, and stores for B', async () => {
  await deliver(OTHER.account, ACCOUNT);
  expect(results).toEqual([{ refused: 'forbidden' }]);
  await deliver(OTHER.account, OTHER.account);
  expect(results.at(-1)).toMatchObject({ accountId: OTHER.account });
  expect((await audits()).map((row) => row.objectId)).toEqual([OTHER.account]);
});

it('leaves a job queued with no bound account as free as before', async () => {
  for (const accountId of [ACCOUNT, OTHER.account]) {
    await enqueue(fixture.t.app.ctx(), 'keeper.copy', { accountId }, { key: accountId });
  }
  await drainJobs(fixture.t.app);
  expect(results.map((r) => ('id' in r ? r.accountId : r.refused)).sort()).toEqual(
    [ACCOUNT, OTHER.account].sort(),
  );
});
