import { randomBytes } from 'node:crypto';
import { sendMail } from '@buffcore/server';
import { createTestStorage } from '@buffcore/storage/testing';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { captureError } from '../errors/service.ts';
import { buildZip } from '../privacy/export.ts';
import { exportPeople } from '../privacy/people.ts';
import { onExportAccount } from '../privacy/points.ts';
import { openBackupParts } from './backup-format.ts';
import { type PgTools, runBackup } from './backups.ts';
import { OpsService } from './entities.ts';
import { secretsOf } from './service-secrets.ts';
import { MINIMAL, mail, REF, rawDatabase, SENTINEL, vaultApp } from './test/vault.ts';

describe('resolved values never become stored data', () => {
  let v: Awaited<ReturnType<typeof vaultApp>>;
  let bucket: Awaited<ReturnType<typeof createTestStorage>>;
  beforeAll(async () => {
    v = await vaultApp();
    bucket = await createTestStorage();
    expect(
      (await v.admin('PATCH', '/resend', { apiKey: REF, from: 'hello@example.test' })).statusCode,
    ).toBe(200);
    expect((await v.admin('POST', '/resend/on')).statusCode).toBe(200);
    v.reply(401, { message: `Provider echoed ${SENTINEL}` });
  });
  afterAll(async () => {
    await bucket?.drop();
    await v?.t.close();
  });

  it('replaces thrown provider failures before their message, stack or cause reaches error rows', async () => {
    const request = v.http.request;
    v.http.request = async () => {
      throw new Error(SENTINEL, { cause: new Error(SENTINEL) });
    };
    const error = await sendMail(v.t.app, mail).catch((e: Error) => e);
    v.http.request = request;
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).not.toContain(SENTINEL);
    expect((error as Error).cause).toBeUndefined();
    await captureError(v.t.app, error, { source: 'api', where: 'vault-test' });
    const events = await v.t.app.orm.em.fork().execute('select * from error_events');
    expect(events.length).toBeGreaterThan(0);
    expect(JSON.stringify(events)).not.toContain(SENTINEL);
    expect(JSON.stringify(v.logs)).not.toContain(SENTINEL);
  });
  it('exports no secret and makes zero resolver calls while collecting and unzipping personal data', async () => {
    v.resolver.mockClear();
    const ctx = v.ctx();
    const people = await exportPeople(ctx, MINIMAL.account.id);
    const parts = await onExportAccount.call(v.t.app, ctx, people);
    const files = unzipSync(await buildZip(bucket.storage, parts));
    expect(Object.keys(files).length).toBeGreaterThan(0);
    for (const bytes of Object.values(files)) expect(strFromU8(bytes)).not.toContain(SENTINEL);
    expect(v.resolver).not.toHaveBeenCalled();
  });
  it('backs up stored references, without resolving, and inspects every unpacked part', async () => {
    v.resolver.mockClear();
    const raw = await rawDatabase(v.t);
    expect(raw).not.toContain(SENTINEL);
    const row = await v.t.app.orm.em.fork().findOneOrFail(OpsService, { key: 'resend' });
    expect(secretsOf(row)).toEqual({ apiKey: REF });
    const tools: PgTools = {
      async *dump() {
        yield Buffer.from(await rawDatabase(v.t));
      },
      async restore() {
        throw new Error('Not used');
      },
    };
    const key = randomBytes(32);
    const run = await runBackup(
      { app: v.t.app },
      { key: key.toString('base64'), storage: bucket.storage, tools },
    );
    const stored = await bucket.storage.get(run.objectKey);
    expect(stored).not.toBeNull();
    const bytes = new Uint8Array(await new Response(stored).arrayBuffer());
    async function* stream() {
      yield bytes;
    }
    let database = '';
    for await (const part of openBackupParts(key, stream())) {
      const chunks = [];
      for await (const chunk of part.body) chunks.push(chunk);
      const text = Buffer.concat(chunks).toString();
      expect(text).not.toContain(SENTINEL);
      if (part.name === 'database') database = text;
    }
    const encrypted = await v.t.app.orm.em
      .fork()
      .execute<{ secrets: string }[]>('select secrets from ops_services where key = ?', ['resend']);
    expect(encrypted).toHaveLength(1);
    expect(database).toContain(
      JSON.stringify(encrypted[0]?.secrets ?? 'missing-credential').slice(1, -1),
    );
    expect(v.resolver).not.toHaveBeenCalled();
  });
});
