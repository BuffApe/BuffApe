import { uuidv7 } from '@buffcore/db';
import { defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AiCall, AiProfile } from '../ai/entities.ts';
import aiMigrations from '../ai/migrations/index.ts';
import { AI_SQL } from '../ai/sql.ts';
import { RtSession, SessionLog } from './entities.ts';
import migrations from './migrations/index.ts';
import { REALTIME_SQL } from './sql.ts';

describe('session list SQL relations', () => {
  let t: TestApp;
  const sessionId = uuidv7();
  const profileId = uuidv7();
  const callId = uuidv7();
  const at = new Date('2026-10-23T12:00:00Z');
  const sqlAt = '2026-10-23 12:00:00+00';
  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        defineModule({
          key: 'realtime',
          description: 'SQL test',
          entities: [RtSession, SessionLog],
          migrations,
        }),
        defineModule({
          key: 'ai',
          description: 'SQL test',
          entities: [AiCall, AiProfile],
          migrations: aiMigrations,
        }),
      ],
    });
    const em = t.app.orm.em.fork();
    em.create(RtSession, {
      id: sessionId,
      userId: uuidv7(),
      profileId,
      preview: false,
      startedAt: at,
      endedAt: at,
      outcome: 'completed',
    });
    em.create(SessionLog, {
      id: uuidv7(),
      sessionId,
      seq: 1,
      sender: 'client',
      at,
      payload: { t: 'session.start', text: 'PRIVATE_TURN_WORDS', lesson: 'PRIVATE_PAYLOAD' },
    });
    em.create(AiCall, {
      id: callId,
      at,
      purpose: 'test.tutor',
      profileVersion: 1,
      runtime: 'generate',
      provider: 'fixture',
      model: 'fixture',
      status: 'ok',
      fallbackUsed: true,
      locale: 'es',
      input: { text: 'PRIVATE_CALL_INPUT' },
      output: 'PRIVATE_CALL_OUTPUT',
      steps: [{ text: 'PRIVATE_STEP', toolCalls: [] }],
      tokensIn: 10,
      tokensOut: 20,
      costMicroUsd: 30,
      latencyMs: 40,
      refs: { session: sessionId, redo: 'yes' },
      checks: [],
    });
    await em.flush();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('returns the session identity, profile, timing and outcome only', async () => {
    const rows = await t.app.orm.em.fork().execute(`select * from ${REALTIME_SQL.sessions} s`);
    expect(rows).toEqual([
      {
        id: sessionId,
        profile_id: profileId,
        started_at: sqlAt,
        ended_at: sqlAt,
        preview: false,
        outcome: 'completed',
      },
    ]);
  });

  it('returns log timing and kind without any turn words or payload', async () => {
    const rows = await t.app.orm.em.fork().execute(`select * from ${REALTIME_SQL.log} l`);
    expect(rows).toEqual([{ session_id: sessionId, seq: 1, at: sqlAt, kind: 'session.start' }]);
    expect(JSON.stringify(rows)).not.toContain('PRIVATE_');
  });

  it('returns call accounting and checks without input, output or steps', async () => {
    const rows = await t.app.orm.em.fork().execute(`select * from ${AI_SQL.calls} c`);
    expect(rows).toEqual([
      {
        id: callId,
        at: sqlAt,
        purpose: 'test.tutor',
        profile_version: 1,
        provider: 'fixture',
        model: 'fixture',
        status: 'ok',
        latency_ms: 40,
        cost_micro_usd: '30',
        refs: { session: sessionId, redo: 'yes' },
        tokens_in: 10,
        tokens_out: 20,
        fallback_used: true,
        checks: [],
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain('PRIVATE_');
  });

  it('joins a session and its last activity to calls by public refs in one read', async () => {
    const rows = await t.app.orm.em
      .fork()
      .execute(`select s.id, s.profile_id, max(l.at) as last_at, c.tokens_in
      from ${REALTIME_SQL.sessions} s join ${REALTIME_SQL.log} l on l.session_id = s.id
      join ${AI_SQL.calls} c on c.refs->>'session' = s.id::text
      group by s.id, s.profile_id, c.tokens_in`);
    expect(rows).toEqual([{ id: sessionId, profile_id: profileId, last_at: sqlAt, tokens_in: 10 }]);
  });
});
