// The core modules' part of the daily retention job (v0.5 S9): each deletes only what is past its
// period, read from the days the privacy module passes (here shorter than BuffCore's defaults).
import { uuidv7 } from '@buffcore/db';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import ai from './ai/manifest.ts';
import audit from './audit/manifest.ts';
import errors from './errors/manifest.ts';
import { KEEP_DAYS } from './errors/service.ts';
import events from './events/manifest.ts';
import { closeAuth } from './identity/auth.ts';
import identity from './identity/manifest.ts';
import { RETENTION_DEFAULTS } from './privacy/config.ts';
import { onRetention } from './privacy/index.ts';
import privacy from './privacy/manifest.ts';
import realtime from './realtime/manifest.ts';

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
// Far enough apart that a module reading another's period fails.
const days = { ...RETENTION_DEFAULTS, sessionLog: 9, aiPayloads: 4, events: 20, audit: 40 };

/** For each table, a row a day past its period and one a day within it. */
const rows = {
  past: { events: uuidv7(), audit: uuidv7(), error: uuidv7(), call: uuidv7(), log: uuidv7() },
  within: { events: uuidv7(), audit: uuidv7(), error: uuidv7(), call: uuidv7(), log: uuidv7() },
};
const sessions = { expired: `token-${uuidv7()}`, live: `token-${uuidv7()}` };

describe('retention', () => {
  let t: TestApp;
  const query = (sql: string, params: unknown[]) => t.app.orm.em.fork().execute(sql, params);
  const ids = (table: string, past: string, within: string) =>
    query(`select id from ${table} where id in (?, ?)`, [past, within]).then((r) =>
      r.map((row) => row.id),
    );

  beforeAll(async () => {
    t = await createTestApp({
      product: { buffcore: '0.5.0' },
      // Privacy owns the hook point the others answer.
      modules: [identity, audit, events, errors, realtime, ai, privacy],
    });
    const em = t.app.orm.em.fork();
    const group = uuidv7();
    await em.execute(
      `insert into error_groups (id, fingerprint, title, source, count, first_seen_at, last_seen_at)
       values (?, ?, 'Gone quiet', 'api', 2, now(), now())`,
      [group, `fp-${group}`],
    );
    const sessionId = uuidv7();
    await em.execute('insert into rt_sessions (id, user_id, started_at) values (?, ?, now())', [
      sessionId,
      uuidv7(),
    ]);
    for (const [when, shift] of [
      ['past', 1],
      ['within', -1],
    ] as const) {
      const id = rows[when];
      await em.execute(
        `insert into events (id, name, at, received_at, actor_kind, actor_id, surface, app_version, platform, locale, props)
         values (?, 'app_opened', ?, now(), 'member', ?, 'app', '1.0.0', 'web', 'en', '{}')`,
        [id.events, ago(days.events + shift), uuidv7()],
      );
      await em.execute(
        `insert into audit_log (id, at, actor_kind, actor_id, action, result)
         values (?, ?, 'operator', ?, 'POST /v1/admin/things', 'ok')`,
        [id.audit, ago(days.audit + shift), uuidv7()],
      );
      await em.execute(
        `insert into error_events (id, group_id, at, source, message, tags)
         values (?, ?, ?, 'api', 'lookup failed', '{}')`,
        [id.error, group, ago(KEEP_DAYS + shift)],
      );
      await em.execute(
        `insert into ai_calls (id, at, purpose, profile_version, runtime, provider, model, status,
           fallback_used, locale, input, output, steps, tokens_in, tokens_out, cost_micro_usd,
           latency_ms, error)
         values (?, ?, 'demo.coach', 1, 'direct', 'anthropic', 'claude-haiku-5-5', 'error', false,
           'en', '{"said":"seven"}', '{"line":"Count on."}', '[]', 10, 5, 120, 900, 'made up')`,
        [id.call, ago(days.aiPayloads + shift)],
      );
      await em.execute(
        `insert into session_log (id, session_id, seq, sender, at, payload)
         values (?, ?, ?, 'client', ?, '{"t":"answer","text":"seven"}')`,
        [id.log, sessionId, shift + 2, ago(days.sessionLog + shift)],
      );
    }
    for (const [token, expiresAt] of [
      [sessions.expired, ago(1 / 24)],
      [sessions.live, ago(-1)],
    ] as const) {
      await em.execute(
        `insert into auth_sessions (id, token, user_id, expires_at, created_at, updated_at, ip_address)
         values (?, ?, ?, ?, now(), now(), '203.0.113.7')`,
        [uuidv7(), token, uuidv7(), expiresAt],
      );
    }
    await onRetention.call(t.app, t.app.ctx(), days);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it("events: only events older than the product's period go", async () => {
    expect(await ids('events', rows.past.events, rows.within.events)).toEqual([rows.within.events]);
  });

  it("audit: only rows older than the product's period go", async () => {
    expect(await ids('audit_log', rows.past.audit, rows.within.audit)).toEqual([rows.within.audit]);
  });

  it('errors: occurrences older than 30 days go, even in a group that never comes back', async () => {
    expect(await ids('error_events', rows.past.error, rows.within.error)).toEqual([
      rows.within.error,
    ]);
  });

  it("ai: payloads older than the product's period are cleared; the row and its cost stay", async () => {
    const calls = await query(
      'select id, input, output, steps, error, cost_micro_usd from ai_calls where id in (?, ?)',
      [rows.past.call, rows.within.call],
    );
    expect(calls.find((c) => c.id === rows.past.call)).toEqual({
      id: rows.past.call,
      input: null,
      output: null,
      steps: null,
      error: null,
      cost_micro_usd: '120',
    });
    expect(calls.find((c) => c.id === rows.within.call)).toMatchObject({
      input: { said: 'seven' },
      error: 'made up',
    });
  });

  it("realtime: logged messages older than the product's period go", async () => {
    expect(await ids('session_log', rows.past.log, rows.within.log)).toEqual([rows.within.log]);
  });

  it('identity: expired sign-ins go, with their address; live ones stay', async () => {
    const left = await query('select token from auth_sessions where token in (?, ?)', [
      sessions.expired,
      sessions.live,
    ]);
    expect(left).toEqual([{ token: sessions.live }]);
  });
});
