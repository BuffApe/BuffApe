// The playground's generation and model choice as it ships, in fixture mode: a tip run (one tip
// regenerated, one flagged), sent back, published, translated into Spanish; `notes.title` choosing
// the cheapest of three candidates and handing over. The whole gate is scripts/gate-v04/run.ts.
import { runSeeds } from '@buffcore/db';
import { closeAuth, MINIMAL } from '@buffcore/modules/identity';
import { actAs, createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import composition from './app.ts';
import { HAND_OVER, TIPS, TIPS_ES } from './fixtures.ts';

const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
const member = actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [MINIMAL.account.id] });

type Item = { key: string; itemId: string; versionId: string; result: string; content?: unknown };
type Run = { id: string; setId: string; status: string; items: Item[] };

describe('playground generation', () => {
  let t: TestApp;
  const ok = async (method: 'GET' | 'POST', url: string, payload?: object, headers = owner) => {
    const res = await t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  /** Runs the queued jobs, then reads the run. */
  const finished = async (id: string): Promise<Run> => {
    await drainJobs(t.app);
    return ok('GET', `/v1/admin/generation/runs/${id}`);
  };
  const results = (run: Run) => Object.fromEntries(run.items.map((i) => [i.key, i.result]));
  const text = async (item: Item | undefined) =>
    (await ok('GET', `/v1/admin/content/items/${item?.itemId}/versions/${item?.versionId}`)).content
      .text;

  beforeAll(async () => {
    t = await createTestApp({
      modules: [...composition.modules],
      product: composition.product,
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  let run: Run;

  it('generates tips: a long one regenerated shorter, one QA keeps failing flagged', async () => {
    const started = await ok('POST', '/v1/admin/generation/runs', {
      kind: 'tip',
      title: 'Tips',
      input: { topic: 'Finding notes again' },
    });
    expect(started.input).toEqual({ topic: 'Finding notes again', count: 3 });
    run = await finished(started.id);
    expect(run.status).toBe('done');
    expect(results(run)).toEqual({ search: 'passed', pin: 'regenerated', offline: 'flagged' });
    expect(await text(run.items.find((i) => i.key === 'pin'))).toBe(TIPS.short);
  });

  it('refuses a run whose input does not fit the tip input', async () => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/generation/runs',
      headers: owner,
      payload: { kind: 'tip', title: 'Tips', input: { topic: 'Notes', count: 50 } },
    });
    expect(res.statusCode).toBe(400);
  });

  it('regenerates the flagged tip with the note, publishes the set and translates it into Spanish', async () => {
    const offline = run.items.find((i) => i.key === 'offline');
    const sent = await ok('POST', `/v1/admin/generation/versions/${offline?.versionId}/send-back`, {
      note: TIPS.note,
    });
    expect(results(await finished(sent.id))).toEqual({ offline: 'passed' });
    expect(await text(offline)).toBe(TIPS.fixed);
    await ok('POST', `/v1/admin/content/sets/${run.setId}/publish`);

    const es = await ok('POST', `/v1/admin/generation/sets/${run.setId}/translate`, {
      locale: 'es',
      title: 'Consejos',
    });
    const translated = await finished(es.id);
    expect(results(translated)).toEqual({
      search: 'regenerated',
      pin: 'passed',
      offline: 'passed',
    });
    expect(await text(translated.items.find((i) => i.key === 'search'))).toBe(TIPS_ES.searchFixed);
    expect(await ok('GET', `/v1/admin/content/sets/${translated.setId}`)).toMatchObject({
      locale: 'es',
      state: 'in_review',
    });
  });

  it('titles a note with the cheapest of three candidates, and hands over when it fails', async () => {
    const calls = () =>
      t.app.orm.em
        .fork()
        .execute<{ model: string; status: string }[]>(
          "select model, status from ai_calls where purpose = 'notes.title' order by id",
        );
    /** A member writes a note: the models its title's calls ran on. */
    const models = async (body: string) => {
      const before = (await calls()).length;
      await ok('POST', '/v1/notes', { body }, member);
      return (await calls()).slice(before).map((r) => `${r.model} ${r.status}`);
    };
    expect(await models('Water the basil.')).toEqual(['claude-haiku-5-5 ok']);
    expect(await models(HAND_OVER)).toEqual(['claude-haiku-5-5 error', 'gpt-5-mini-2025-08-07 ok']);
  });
});
