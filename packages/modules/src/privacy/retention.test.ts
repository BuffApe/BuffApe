// Privacy's daily retention, an export that fails or whose account goes while it is made, and the
// migration.
import { migrateDown, migrateUp } from '@buffcore/db';
import { enqueue } from '@buffcore/server';
import { drainJobs } from '@buffcore/server/testing';
import { createStorage, type Storage } from '@buffcore/storage';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MINIMAL } from '../identity/seeds.ts';
import { RETENTION_DEFAULTS } from './config.ts';
import { buildZip, exportKey } from './export.ts';
import { privacyModule } from './manifest.ts';
import { actors, calls, flaky, type PrivacyTest, retentionCalls, setUp } from './test/setup.ts';

const account = MINIMAL.account.id;

describe('privacy: retention and failed exports', () => {
  let p: PrivacyTest;
  const inject = (method: 'GET' | 'POST', url: string) =>
    p.t.server.inject({ method, url, headers: actors.owner });
  const askExport = async () =>
    (await inject('POST', `/v1/admin/accounts/${account}/privacy/exports`)).json().id as string;
  const statusOf = async (id: string) =>
    (
      await p.t.app.orm.em
        .fork()
        .execute<{ status: string }[]>('select status from privacy_requests where id = ?', [id])
    )[0]?.status;
  const daily = async () => {
    await enqueue(p.t.app.ctx(), 'privacy.daily');
    await drainJobs(p.t.app);
  };

  beforeAll(async () => {
    p = await setUp({ retention: { sessionLog: 30, notes: 14 } });
  });
  afterAll(async () => {
    await p?.close();
  });
  beforeEach(() => {
    calls.length = 0;
    Object.assign(flaky, { retention: false, notesRetention: false, onExport: null });
  });

  it('runs daily as the system, calling each module with its period: the product’s over the defaults', async () => {
    const job = privacyModule().jobs?.find((j) => j.name === 'privacy.daily');
    expect(job?.every).toBe('30 3 * * *');
    await daily();
    const days = { ...RETENTION_DEFAULTS, sessionLog: 30, notes: 14 };
    expect(retentionCalls()).toEqual([
      { hook: 'notes.onRetention', days },
      { hook: 'flaky.onRetention', days },
    ]);
  });

  it('lets each module run even when one fails, and reports the failure', async () => {
    flaky.notesRetention = true;
    await expect(daily()).rejects.toThrow('The notes module failed its retention');
    expect(retentionCalls().map((c) => c.hook)).toEqual(['notes.onRetention', 'flaky.onRetention']);
  });

  it('fails an export, storing nothing, when a module gives an unsafe path or one another gives', async () => {
    for (const path of ['../escape.json', 'notes/notes.json']) {
      flaky.onExport = async () => ({ json: { [path]: { a: 1 } } });
      const id = await askExport();
      await expect(drainJobs(p.t.app)).rejects.toThrow(/Unsafe export path|Two modules export/);
      expect(await statusOf(id)).toBe('failed');
      expect(await createStorage(p.t.app.env).get(exportKey(id))).toBeNull();
      const res = await inject('GET', `/v1/admin/privacy/requests/${id}/download`);
      expect(res.json().code).toBe('export_not_ready');
    }
    // A failed export doesn't hold the next one back.
    flaky.onExport = null;
    const next = await askExport();
    await drainJobs(p.t.app);
    expect(await statusOf(next)).toBe('ready');
  });

  it('keeps no file when the export’s account is deleted while it is made', async () => {
    const sent = p.t.app.outbox.length;
    flaky.onExport = async (ctx) => {
      // As a deletion of the account would, meanwhile: its privacy rows go.
      await ctx.app.orm.em.fork().execute(`delete from privacy_requests where type = 'export'`);
      return {};
    };
    const id = await askExport();
    await drainJobs(p.t.app);
    expect(await statusOf(id)).toBeUndefined();
    expect(await createStorage(p.t.app.env).get(exportKey(id))).toBeNull();
    expect(p.t.app.outbox.length).toBe(sent);
  });

  it('refuses to zip unsafe paths, and a stored file that is missing', async () => {
    const none: Storage = {
      put: async () => undefined,
      get: async () => null,
      remove: async () => undefined,
      list: async () => [],
      removePrefix: async () => undefined,
      putStream: async () => undefined,
    };
    for (const path of ['/root.json', 'a/../b.json', '.hidden', 'a\\b.json', 'a//b.json', '']) {
      await expect(buildZip(none, [{ json: { [path]: 1 } }])).rejects.toThrow('Unsafe export path');
    }
    await expect(buildZip(none, [{ json: { 'a/b-c_d.v2.json': 1 } }])).resolves.toBeInstanceOf(
      Uint8Array,
    );
    await expect(
      buildZip(none, [{ files: { 'up/x.png': 'uploads/1/processed' } }]),
    ).rejects.toThrow('The stored file for "up/x.png" is missing');
  });

  it('round-trips its migration', async () => {
    const em = p.t.app.orm.em.fork();
    const table = async () =>
      (await em.execute<{ t: string | null }[]>(`select to_regclass('privacy_requests') as t`))[0]
        ?.t;
    const sets = p.t.app.migrationSets();
    // The product's notes went last; privacy's two are next.
    expect(await migrateDown(em, sets)).toBe('notes/0001-notes');
    expect(await migrateDown(em, sets)).toBe('privacy/0002-subjects');
    expect(await migrateDown(em, sets)).toBe('privacy/0001-init');
    expect(await table()).toBeNull();
    expect(await migrateUp(em, sets)).toEqual([
      'privacy/0001-init',
      'privacy/0002-subjects',
      'notes/0001-notes',
    ]);
    expect(await table()).toBe('privacy_requests');
  });
});
