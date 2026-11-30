// The privacy module's deletion job with the core modules' own hooks (S9): identity deletes the
// members first, and the modules after it still re-key the member's rows, because the job reads
// who goes before any hook runs.
import { createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import ai from '../ai/manifest.ts';
import audit from '../audit/manifest.ts';
import content from '../content/manifest.ts';
import errors from '../errors/manifest.ts';
import events from '../events/manifest.ts';
import generation from '../generation/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import inbox from '../inbox/manifest.ts';
import profiles from '../profiles/manifest.ts';
import realtime from '../realtime/manifest.ts';
import { type Family, seedFamily, snapshot } from '../shared/test/family.ts';
import { privacyModule } from './manifest.ts';
import { askDeletion } from './requests.ts';

describe('privacy: deleting an account with the core modules', () => {
  let t: TestApp;
  let f: Family;
  let anon = '';
  const query = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(sql, params);
  const byId = async (table: string, id: string | undefined) =>
    (await query(`select * from ${table} where id = ?`, [id]))[0];

  beforeAll(async () => {
    t = await createTestApp({
      product: { buffcore: '0.5.0' },
      // Identity comes first, so its hook has deleted the members before ai's and audit's run.
      modules: [
        identity,
        audit,
        events,
        errors,
        inbox,
        content,
        profiles,
        realtime,
        ai,
        generation,
        privacyModule(),
      ],
    });
    f = await seedFamily(t.app);
    const asked = await askDeletion(t.app.ctx(), f.accountId);
    await query(`update privacy_requests set hold_until = now() - interval '1 second'`);
    await drainJobs(t.app); // the "deletion asked" email
    const { enqueue } = await import('@buffcore/server');
    await enqueue(t.app.ctx(), 'privacy.delete', { requestId: asked.id });
    await drainJobs(t.app);
    const [done] = await query<{ status: string; account_id: string }>(
      'select status, account_id from privacy_requests where id = ?',
      [asked.id],
    );
    expect(done?.status).toBe('done');
    anon = done?.account_id ?? '';
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('deletes the member with the account, and keeps staff', async () => {
    const after = await snapshot(t.app, f);
    expect(after.users).toEqual([expect.objectContaining({ id: f.staffId })]);
    expect(after.accounts).toEqual([]);
    expect(after.account_members).toEqual([]);
    expect(anon).not.toBe(f.accountId);
  });

  it('re-keys the member’s AI call and audit row, though identity deleted the member first', async () => {
    expect(await byId('ai_calls', f.rows.ai_calls?.member)).toMatchObject({
      input: null,
      output: null,
      person_ref: anon,
    });
    expect(await byId('audit_log', f.rows.audit_log?.member)).toMatchObject({ actor_id: anon });
    const events = (await snapshot(t.app, f)).events as Record<string, unknown>[];
    expect(events.filter((e) => e.actor_id === f.memberId)).toEqual([]);
  });

  it('tells the members at the addresses read before deleting', () => {
    const done = t.app.outbox.filter((m) => m.template === 'emails.privacyDeletionDone');
    expect(done.map((m) => m.to).sort()).toEqual(
      [`${f.memberId}@example.test`, `${f.staffId}@example.test`].sort(),
    );
  });
});
