// Dead jobs don't keep data forever (BC-D23): the daily retention drops those whose last try failed
// more than DEAD_JOB_DAYS ago, and a privacy deletion drops those whose actor, payload or error
// names who goes. A job still waiting to run is never touched. Made-up IDs only.
import { uuidv7 } from '@buffcore/db';
import { DEAD_JOB_DAYS, enqueue } from '@buffcore/server';
import { createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { deleteAccount, deleteProfile } from '../shared/test/privacy.ts';
import { privacyModule } from './manifest.ts';

const DAY = 86_400_000;

interface Queued {
  state?: 'dead' | 'waiting';
  /** Days since its last try failed. */
  days?: number;
  actor?: object;
  payload?: object;
  error?: string;
}

describe('dead jobs and privacy', () => {
  let t: TestApp;
  const db = () => t.app.orm.em.fork();
  /** A job in the kernel's queue that won't run during the test: dead, or waiting for tomorrow. */
  const queued = async (job: Queued = {}) => {
    const id = uuidv7();
    const failedAt = new Date(Date.now() - (job.days ?? 1) * DAY);
    await db().execute(
      `insert into buffcore_jobs
         (id, name, payload, actor, locale, state, attempts, run_at, last_error, failed_at, created_at)
       values (?, 'test.job', ?::jsonb, ?::jsonb, 'en', ?, 5, now() + interval '1 day', ?, ?, ?)`,
      [
        id,
        JSON.stringify(job.payload ?? {}),
        job.actor ? JSON.stringify(job.actor) : null,
        job.state ?? 'dead',
        job.error ?? null,
        failedAt,
        failedAt,
      ],
    );
    return id;
  };
  const left = async (ids: string[]) =>
    (
      await db().execute<{ id: string }[]>(
        'select id from buffcore_jobs where id = any(array[?]::uuid[]) order by id',
        [ids],
      )
    ).map((r) => r.id);

  beforeAll(async () => {
    t = await createTestApp({ modules: [identity, privacyModule()] });
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it(`drops a dead job ${DEAD_JOB_DAYS} days after its last try, in the daily retention`, async () => {
    const old = await queued({ days: DEAD_JOB_DAYS + 1 });
    const recent = await queued({ days: DEAD_JOB_DAYS - 1 });
    const waiting = await queued({ state: 'waiting', days: DEAD_JOB_DAYS + 10 });
    await enqueue(t.app.ctx(), 'privacy.daily');
    await drainJobs(t.app);
    expect(await left([old, recent, waiting])).toEqual([recent, waiting].sort());
  });

  it("drops a deleted person's dead jobs with their data: those whose actor, payload or error names them", async () => {
    const [account, member, profile, device, someone] = [
      uuidv7(),
      uuidv7(),
      uuidv7(),
      uuidv7(),
      uuidv7(),
    ];
    const theirs = [
      await queued({ actor: { kind: 'member', id: member, accountIds: [account] } }),
      await queued({ payload: { accountId: account } }),
      await queued({ payload: { deviceId: device.toUpperCase() } }),
      await queued({ error: `No profile ${profile} to send to` }),
    ];
    const others = [
      await queued({ actor: { kind: 'member', id: someone }, payload: { id: someone } }),
      // Waiting jobs aren't the dead-letter list: one finds the data gone when it runs.
      await queued({ state: 'waiting', payload: { accountId: account } }),
    ];
    const ctx = t.app.ctx();
    await ctx.em.transactional((em) =>
      deleteAccount(
        { ...ctx, em },
        {
          accountId: account,
          userIds: [member],
          profileIds: [profile],
          deviceIds: [device],
          anonymousId: uuidv7(),
        },
      ),
    );
    expect(await left([...theirs, ...others])).toEqual([...others].sort());

    // A profile's deletion: the dead jobs that name it.
    const child = uuidv7();
    const aboutChild = await queued({ payload: { profileId: child } });
    const kept = await queued({ payload: { profileId: someone } });
    await deleteProfile(ctx, { profileId: child, accountId: account, anonymousId: uuidv7() });
    expect(await left([aboutChild, kept])).toEqual([kept]);
  });
});
