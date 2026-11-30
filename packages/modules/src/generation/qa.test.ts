// AI QA and regeneration: a run puts each item through code checks and AI QA, regenerating a
// failed one with its reasons at most twice, then flags it; the QA report; sending one item back;
// cancel during QA. Fixtures only: the AI answers from `aiModule({ fixtures })`.
import { runSeeds } from '@buffcore/db';
import { type Actor, type Ctx, defineModule } from '@buffcore/server';
import { actAs, createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { aiModule } from '../ai/manifest.ts';
import { defineTool } from '../ai/tools.ts';
import audit from '../audit/manifest.ts';
import { contentKinds } from '../content/index.ts';
import content from '../content/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import inbox from '../inbox/manifest.ts';
import { generatedItems } from './config.ts';
import { generationModule } from './manifest.ts';
import { readLive } from './qa.ts';

const MODEL = 'claude-haiku-5-5';
const Tip = z.object({ text: z.string().min(1).max(200) });

const KEEP = 'Start typing the moment the app opens.';
const LONG = 'Pin the notes you open every day, so that they always stay right at the top.';
const SHORT = 'Pin the notes you open every day.';
const WRONG = 'Notes sync to every device even offline.';
const FIXED = 'Notes sync once the device is back online.';
const SYNC = 'It says notes sync while offline; they sync once the device is back online.';
const NOTE = 'Say that notes sync once the device is back online.';

const tooLong = (text: string) =>
  text.length > 60 ? `${text.length} characters; a tip has at most 60` : undefined;

/** The product: the `tip` kind with its checks, `hint` and `vague` kinds, their generate purposes. */
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  contributes: [
    contentKinds.add({
      tip: {
        schema: Tip,
        checks: {
          length: (tip) => tooLong((tip as { text: string }).text),
          no_links: (tip) =>
            (tip as { text: string }).text.includes('http') ? 'has a link' : undefined,
        },
      },
      hint: { schema: Tip },
      vague: { schema: Tip },
      cutoff: { schema: Tip, checks: { length: (tip) => tooLong((tip as { text: string }).text) } },
      phone: { schema: Tip },
      late: {
        schema: Tip,
        checks: {
          no_links: (tip) =>
            (tip as { text: string }).text.includes('http') ? 'has a link' : undefined,
        },
      },
    }),
  ],
  purposes: ['tip', 'hint', 'vague', 'late', 'cutoff', 'phone'].map((kind) => ({
    key: `content.generate.${kind}`,
    class: 'authoring',
    kind: 'call' as const,
    instructions: { v1: 'Write the items the input asks for; with `redo`, rewrite that one.' },
    output: generatedItems(Tip),
  })),
});

/** The product's QA tools: a simulation that records what it ran, and one the cancel test stalls. */
const simulated: string[] = [];
const simulate = defineTool({
  description: 'Runs a tip through the app.',
  input: z.object({ key: z.string() }),
  run: ({ key }) => {
    simulated.push(key);
    return { shown: true };
  },
});
let onStall: () => Promise<void> = async () => {};
const stall = defineTool({
  description: 'Runs a hint through the app, slowly.',
  input: z.object({}),
  run: async () => {
    await onStall();
    return { shown: true };
  },
});
/** A QA tool that reads a tip's draft as saved; the tests set how, once the app is up. */
let draftOf: (key: string) => Promise<unknown> = async () => undefined;
const readDraft = defineTool({
  description: 'Reads a tip as drafted.',
  input: z.object({ key: z.string() }),
  run: ({ key }) => draftOf(key),
});
/** A generate tool: the cancel test cancels the run while an item regenerates. */
let onLookup: () => Promise<void> = async () => {};
const lookup = defineTool({
  description: 'Looks something up.',
  input: z.object({}),
  run: async () => {
    await onLookup();
    return { found: true };
  },
});

const profile = {
  runtime: 'direct' as const,
  candidates: [{ provider: 'anthropic' as const, model: MODEL }] as const,
  instructions: 'v1',
  limits: { maxOutputTokens: 800, timeoutMs: 8000 },
};
const QA = { inputTokens: 100, outputTokens: 20 }; // 200 micro-USD at $1/M in, $5/M out
const REDO = { inputTokens: 200, outputTokens: 40 }; // 400
const PASS = { passed: true, reasons: [] };
const tip = (key: string, text: string) => ({ key, content: { text } });
const redo = (key: string, text: string, reasons: string[], next: string) => ({
  when: { redo: { key, content: { text }, reasons } },
  output: { items: [tip(key, next)] },
  usage: REDO,
});

const ai = aiModule({
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: {
    ...Object.fromEntries(
      ['tip', 'hint', 'vague', 'late', 'cutoff', 'phone'].map((k) => [
        `content.generate.${k}`,
        profile,
      ]),
    ),
    'content.qa': profile,
  },
  prices: { [MODEL]: { input: 1, output: 5 } },
  fixtures: {
    'content.generate.tip': [
      // Regenerations, by what each redoes: the item, its content and why.
      redo('pin', LONG, [`length: ${tooLong(LONG)}`], SHORT),
      redo('offline', WRONG, [SYNC], WRONG),
      redo('offline', WRONG, [NOTE], FIXED),
      // The run's first call.
      {
        output: { items: [tip('keep', KEEP), tip('pin', LONG), tip('offline', WRONG)] },
        usage: { inputTokens: 1000, outputTokens: 200 },
      },
    ],
    'content.generate.hint': [{ output: { items: [tip('stall', 'Wait for it.')] } }],
    'content.generate.vague': [{ output: { items: [tip('vague', 'Something.')] } }],
    // Its answer reads as a phone number, which no model may be given: QA can't check it.
    'content.generate.phone': [{ output: { items: [tip('call', 'Call 301 555 0123 any time.')] } }],
    // Its first answer fails a check; every regeneration is cut off, off the purpose's schema.
    'content.generate.cutoff': [
      { when: { redo: undefined }, output: { items: [tip('cut', LONG)] } },
      { output: { items: [tip('cut', 'Pin the notes '.repeat(20))] } },
    ],
    'content.generate.late': [
      {
        ...redo('late', 'See http://example.test', ['no_links: has a link'], 'Plain now.'),
        toolCalls: [{ tool: 'lookup', input: {} }],
      },
      { output: { items: [tip('late', 'See http://example.test')] } },
    ],
    'content.qa': [
      { when: { key: 'offline', content: { text: FIXED } }, output: PASS, usage: QA },
      { when: { key: 'offline' }, output: { passed: false, reasons: [SYNC] }, usage: QA },
      {
        when: { key: 'keep' },
        toolCalls: [
          { tool: 'read_live', input: { key: 'keep' } },
          { tool: 'simulate', input: { key: 'keep' } },
        ],
        output: PASS,
        usage: QA,
      },
      {
        when: { key: 'pin' },
        toolCalls: [{ tool: 'read_draft', input: { key: 'pin' } }],
        output: PASS,
        usage: QA,
      },
      { when: { key: 'stall' }, toolCalls: [{ tool: 'stall', input: {} }], output: PASS },
      // Failed, without a reason: the purpose's check refuses it.
      { when: { key: 'vague' }, output: { passed: false, reasons: [] } },
      { output: PASS, usage: QA },
    ],
  },
});

const generation = generationModule({
  kinds: {
    tip: {
      purpose: 'content.generate.tip',
      input: z.object({}),
      qaTools: { simulate, read_draft: readDraft },
    },
    hint: { purpose: 'content.generate.hint', input: z.object({}), qaTools: { stall } },
    vague: { purpose: 'content.generate.vague', input: z.object({}) },
    cutoff: { purpose: 'content.generate.cutoff', input: z.object({}) },
    phone: { purpose: 'content.generate.phone', input: z.object({}) },
    late: { purpose: 'content.generate.late', input: z.object({}), tools: { lookup } },
  },
  qa: { class: 'authoring', instructions: { v1: 'Check each tip is true of the app.' } },
});

const ownerActor: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const owner = actAs(ownerActor);

type Item = { key: string; versionId: string; itemId: string };

describe('AI QA and regeneration', () => {
  let t: TestApp;
  const call = (method: 'GET' | 'POST', url: string, payload?: object) =>
    t.server.inject({ method, url, headers: owner, ...(payload ? { payload } : {}) });
  const ok = async (method: 'GET' | 'POST', url: string, payload?: object) => {
    const res = await call(method, url, payload);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const sql = <T>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<T[]>(query, params);
  const setState = async (setId: string) =>
    (await sql<{ state: string }>('select state from content_sets where id = ?', [setId]))[0]
      ?.state;
  const report = async (setId: string) =>
    (await ok('GET', `/v1/admin/generation/sets/${setId}/qa-report`)).report;
  const start = (kind: string, title: string) =>
    ok('POST', '/v1/admin/generation/runs', { kind, title, input: {} });
  const byKey = (items: Item[], key: string) => items.find((i) => i.key === key) as Item;

  beforeAll(async () => {
    t = await createTestApp({
      modules: [identity, audit, inbox, content, testing, ai, generation],
      product: { features: ['ai', 'generation'] },
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    draftOf = async (key) =>
      (
        await sql<{ content: unknown }>(
          `select v.content from content_items i
           join content_versions v on v.id = i.draft_version_id where i.key = ?`,
          [key],
        )
      )[0]?.content;
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  let first: { id: string; setId: string; displayId: string; items: Item[] };

  it('regenerates one item once, flags another after two regenerations, and reports both', async () => {
    const started = await start('tip', 'Tips · November');
    await drainJobs(t.app);
    first = await ok('GET', `/v1/admin/generation/runs/${started.id}`);
    expect(first).toMatchObject({
      status: 'done',
      setState: 'in_review',
      itemCount: 3,
      flaggedCount: 1,
      redo: null,
    });

    const items = first.items;
    expect(byKey(items, 'keep')).toMatchObject({
      result: 'passed',
      qa: { passed: true, attempts: 1, reasons: [] },
      costMicroUsd: 200, // one QA call
      note: null,
    });
    // Too long: it skips QA, regenerates shorter, then passes.
    expect(byKey(items, 'pin')).toMatchObject({
      result: 'regenerated',
      checks: { length: null, no_links: null },
      qa: {
        passed: true,
        attempts: 2,
        reasons: [{ attempt: 1, check: 'length', text: tooLong(LONG) }],
      },
      costMicroUsd: 600, // a regeneration and a QA call
    });
    // AI QA fails it three times: the first try and two regenerations, then it is flagged.
    expect(byKey(items, 'offline')).toMatchObject({
      result: 'flagged',
      qa: {
        passed: false,
        attempts: 3,
        reasons: [1, 2, 3].map((attempt) => ({ attempt, check: null, text: SYNC })),
      },
      costMicroUsd: 1400, // three QA calls and two regenerations
    });
    // The regenerated draft is saved as the run's, with its checks.
    const pin = await ok(
      'GET',
      `/v1/admin/content/items/${byKey(items, 'pin').itemId}/versions/${byKey(items, 'pin').versionId}`,
    );
    expect(pin).toMatchObject({ content: { text: SHORT }, runId: first.id, editedByHand: false });

    // The report: the run that wrote the set, all it cost, each item's result.
    expect(await setState(first.setId)).toBe('in_review');
    const qa = await report(first.setId);
    expect(qa).toMatchObject({
      setId: first.setId,
      run: { id: first.id, displayId: first.displayId, status: 'done' },
      costMicroUsd: 4200, // the first call (2000) and every item's
    });
    expect(qa.items.map((i: { key: string; result: string }) => [i.key, i.result])).toEqual([
      ['keep', 'passed'],
      ['offline', 'flagged'],
      ['pin', 'regenerated'],
    ]);
  });

  it("logs QA as agent runs with their steps and cost, and gives QA BuffCore's and the kind's tools", async () => {
    const keep = byKey(first.items, 'keep');
    const [row] = await sql<{ steps: { toolCalls: { tool: string; output: unknown }[] }[] }>(
      `select steps from ai_calls where purpose = 'content.qa' and refs->>'item' = ?`,
      [keep.itemId],
    );
    const tools = row?.steps.flatMap((s) => s.toolCalls);
    expect(tools).toEqual([
      expect.objectContaining({ tool: 'read_live', output: { key: 'keep', live: false } }),
      expect.objectContaining({ tool: 'simulate', output: { shown: true } }),
    ]);
    expect(simulated).toEqual(['keep']);
    const [cost] = await sql<{ n: number; cost: string }>(
      `select count(*)::int as n, sum(cost_micro_usd) as cost from ai_calls
       where purpose = 'content.qa' and refs->>'run' = ?`,
      [first.id],
    );
    expect(cost).toEqual({ n: 5, cost: '1000' });
  });

  it('saves a regenerated try before its QA, so a QA tool reads what is under check', async () => {
    const pin = byKey(first.items, 'pin');
    const [row] = await sql<{ steps: { toolCalls: { tool: string; output: unknown }[] }[] }>(
      `select steps from ai_calls where purpose = 'content.qa' and refs->>'item' = ?`,
      [pin.itemId],
    );
    expect(row?.steps.flatMap((s) => s.toolCalls)).toEqual([
      expect.objectContaining({ tool: 'read_draft', output: { text: SHORT } }),
    ]);
  });

  it('sends one item back: it regenerates with the note through checks and QA, and the set returns to review', async () => {
    const offline = byKey(first.items, 'offline');
    const sent = await ok('POST', `/v1/admin/generation/versions/${offline.versionId}/send-back`, {
      note: NOTE,
    });
    expect(sent).toMatchObject({
      status: 'queued',
      kind: 'tip',
      setId: first.setId,
      redo: { itemId: offline.itemId, note: NOTE },
      startedBy: MINIMAL.owner.id,
      estimateMicroUsd: null,
    });
    expect(sent.items).toEqual([expect.objectContaining({ key: 'offline', result: 'working' })]);
    const audited = await sql<{ actor_id: string }>(
      `select actor_id from audit_log where action = 'generation.send_back_item'`,
    );
    expect(audited).toEqual([{ actor_id: MINIMAL.owner.id }]);

    // The set waits in `qa`: the item is working, with the note; nothing else changes meanwhile.
    expect(await setState(first.setId)).toBe('qa');
    const waiting = await report(first.setId);
    expect(waiting.items.find((i: Item) => i.key === 'offline')).toMatchObject({
      result: 'working',
      note: NOTE,
    });
    const again = await call(
      'POST',
      `/v1/admin/generation/versions/${byKey(first.items, 'pin').versionId}/send-back`,
      { note: 'Shorter.' },
    );
    expect(again.json()).toMatchObject({ code: 'set_state' });

    await drainJobs(t.app);
    const done = await ok('GET', `/v1/admin/generation/runs/${sent.id}`);
    expect(done).toMatchObject({ status: 'done', itemCount: 1, flaggedCount: 0 });
    expect(done.items).toEqual([
      expect.objectContaining({
        key: 'offline',
        result: 'passed',
        qa: { passed: true, attempts: 1, reasons: [] },
        costMicroUsd: 600, // the regeneration with the note and its QA call
        note: null,
      }),
    ]);
    // It regenerated with the note, and QA read the note too.
    const [regenerated] = await sql<{ input: { redo: { reasons: string[] } } }>(
      `select input from ai_calls where purpose = 'content.generate.tip' and refs->>'run' = ?`,
      [sent.id],
    );
    expect(regenerated?.input.redo.reasons).toEqual([NOTE]);
    const [checked] = await sql<{ input: { note: string } }>(
      `select input from ai_calls where purpose = 'content.qa' and refs->>'run' = ?`,
      [sent.id],
    );
    expect(checked?.input.note).toBe(NOTE);

    // Back in review, with its one review item still open; the report counts both runs.
    expect(await setState(first.setId)).toBe('in_review');
    const reviews = await sql<{ status: string }>('select status from inbox_items where ref = ?', [
      `content_set:${first.setId}`,
    ]);
    expect(reviews).toEqual([{ status: 'open' }]);
    const after = await report(first.setId);
    expect(after).toMatchObject({ run: { id: first.id }, costMicroUsd: 4800 });
    expect(after.items.find((i: Item) => i.key === 'offline')).toMatchObject({
      result: 'passed',
      costMicroUsd: 2000, // its calls in both runs
    });
    const version = await ok(
      'GET',
      `/v1/admin/content/items/${offline.itemId}/versions/${offline.versionId}`,
    );
    expect(version).toMatchObject({ content: { text: FIXED }, runId: sent.id });

    // The first run still lists the three items it wrote; the one sent back names the run that
    // has it now, and its flag is no longer the first run's.
    const original = await ok('GET', `/v1/admin/generation/runs/${first.id}`);
    expect(original).toMatchObject({ itemCount: 3, flaggedCount: 0 });
    expect(original.items.map((i: Item & { movedTo: unknown }) => [i.key, i.movedTo])).toEqual([
      ['keep', null],
      ['offline', { id: sent.id, displayId: sent.displayId }],
      ['pin', null],
    ]);
    expect(byKey(original.items, 'offline')).toMatchObject({ costMicroUsd: 1400 });
    const listed = await ok('GET', '/v1/admin/generation/runs');
    expect(listed.items.map((r: { id: string; itemCount: number }) => [r.id, r.itemCount])).toEqual(
      expect.arrayContaining([
        [first.id, 3],
        [sent.id, 1],
      ]),
    );
    expect(after.items.every((i: { movedTo: unknown }) => i.movedTo === null)).toBe(true);
  });

  it('reads what is live for QA once the set is published', async () => {
    await ok('POST', `/v1/admin/content/sets/${first.setId}/publish`);
    // Its runs show the set's state now, not the review it went to.
    expect(await ok('GET', `/v1/admin/generation/runs/${first.id}`)).toMatchObject({
      status: 'done',
      setState: 'published',
    });
    const live = await readLive({ app: t.app } as Ctx, 'tip', 'en').run({ key: 'keep' });
    expect(live).toEqual({ key: 'keep', live: true, versionNo: 1, content: { text: KEEP } });
  });

  it('stops during QA when the run is cancelled: its drafts stay, unchecked', async () => {
    const run = await start('hint', 'Hints');
    onStall = async () => {
      await ok('POST', `/v1/admin/generation/runs/${run.id}/cancel`);
      await new Promise((resolve) => setTimeout(resolve, 1500)); // the run looks every second
    };
    await drainJobs(t.app);
    onStall = async () => {};

    const ended = await ok('GET', `/v1/admin/generation/runs/${run.id}`);
    expect(ended).toMatchObject({ status: 'cancelled', error: null, itemCount: 1 });
    expect(ended.items).toEqual([
      expect.objectContaining({ key: 'stall', qa: null, result: null }),
    ]);
    expect(await setState(run.setId)).toBe('drafting');
    const calls = await sql<{ purpose: string; status: string }>(
      `select purpose, status from ai_calls where refs->>'run' = ? order by at`,
      [run.id],
    );
    expect(calls).toEqual([
      { purpose: 'content.generate.hint', status: 'ok' },
      { purpose: 'content.qa', status: 'aborted' },
    ]);

    // Its set isn't in review: nothing of it can be sent back.
    const refused = await call(
      'POST',
      `/v1/admin/generation/versions/${ended.items[0].versionId}/send-back`,
      { note: 'Again.' },
    );
    expect(refused.json()).toMatchObject({ code: 'set_state' });
  });

  it('stops before its next AI call when cancelled while an item regenerates', async () => {
    const run = await start('late', 'Late');
    onLookup = async () => {
      await ok('POST', `/v1/admin/generation/runs/${run.id}/cancel`);
    };
    await drainJobs(t.app);
    onLookup = async () => {};

    const ended = await ok('GET', `/v1/admin/generation/runs/${run.id}`);
    expect(ended).toMatchObject({ status: 'cancelled', error: null });
    // Its first try (a failing check) stays saved; the regenerated content had no QA, so it isn't.
    expect(ended.items).toEqual([
      expect.objectContaining({
        key: 'late',
        result: 'flagged',
        qa: expect.objectContaining({ attempts: 1 }),
      }),
    ]);
    const calls = await sql<{ purpose: string }>(
      `select purpose from ai_calls where refs->>'run' = ? order by at`,
      [run.id],
    );
    expect(calls.map((c) => c.purpose)).toEqual(['content.generate.late', 'content.generate.late']);
  });

  it("flags an item whose regenerations can't be used, keeping its last try; the run goes on", async () => {
    const run = await start('cutoff', 'Cut off');
    await drainJobs(t.app);
    const ended = await ok('GET', `/v1/admin/generation/runs/${run.id}`);
    expect(ended).toMatchObject({ status: 'done', setState: 'in_review', flaggedCount: 1 });
    const unusable =
      'no usable answer: content.generate.cutoff: check_failed (output does not match the schema)';
    expect(ended.items).toEqual([
      expect.objectContaining({
        key: 'cut',
        result: 'flagged',
        qa: {
          passed: false,
          attempts: 3,
          reasons: [
            { attempt: 1, check: 'length', text: tooLong(LONG) },
            { attempt: 2, check: null, text: unusable },
            { attempt: 3, check: null, text: unusable },
          ],
        },
      }),
    ]);
    const [cut] = ended.items as Item[];
    const version = await ok(
      'GET',
      `/v1/admin/content/items/${cut?.itemId}/versions/${cut?.versionId}`,
    );
    expect(version.content).toEqual({ text: LONG });
    // Each regeneration was asked to fix what the saved try failed.
    const redone = await sql<{ input: { redo: { reasons: string[] } } }>(
      `select input from ai_calls where purpose = 'content.generate.cutoff' and refs->>'run' = ?
       and input->'redo' is not null order by at`,
      [run.id],
    );
    expect(redone.map((c) => c.input.redo.reasons)).toEqual([
      [`length: ${tooLong(LONG)}`],
      [`length: ${tooLong(LONG)}`],
    ]);
  });

  it('flags an item no model may be given, for a person; the run goes on', async () => {
    const run = await start('phone', 'Phone');
    await drainJobs(t.app);
    const ended = await ok('GET', `/v1/admin/generation/runs/${run.id}`);
    expect(ended).toMatchObject({ status: 'done', setState: 'in_review', flaggedCount: 1 });
    const refused = 'Input contains contact details';
    expect(ended.items).toEqual([
      expect.objectContaining({
        key: 'call',
        result: 'flagged',
        qa: {
          passed: false,
          attempts: 3,
          reasons: [
            { attempt: 1, check: null, text: `AI QA could not be given it: ${refused}` },
            { attempt: 2, check: null, text: `no usable answer: ${refused}` },
            { attempt: 3, check: null, text: `no usable answer: ${refused}` },
          ],
        },
      }),
    ]);
  });

  it('fails a run whose QA fails an item without a reason', async () => {
    const run = await start('vague', 'Vague');
    await drainJobs(t.app);
    const ended = await ok('GET', `/v1/admin/generation/runs/${run.id}`);
    expect(ended.status).toBe('failed');
    expect(ended.error).toContain('content.qa: check_failed (a failed item needs a reason)');
    expect(await setState(run.setId)).toBe('drafting');
  });

  it('has no report for a set no run wrote, and sends back only what a run wrote', async () => {
    const item = await ok('POST', '/v1/admin/content/items', {
      kind: 'tip',
      key: 'by-hand',
      locale: 'en',
      content: { text: 'Written by a person.' },
    });
    const set = await ok('POST', '/v1/admin/content/sets', { kind: 'tip', title: 'By hand' });
    await ok('POST', `/v1/admin/content/sets/${set.id}/versions`, {
      versionId: item.versions[0].id,
    });
    await ok('POST', `/v1/admin/content/sets/${set.id}/submit`);
    expect(await report(set.id)).toBeNull();

    const byHand = await call(
      'POST',
      `/v1/admin/generation/versions/${item.versions[0].id}/send-back`,
      { note: 'Regenerate it.' },
    );
    expect(byHand.statusCode).toBe(409);
    expect(byHand.json()).toMatchObject({ code: 'not_generated' });

    const missing = '01928c6e-0000-7000-8000-00000000ffff';
    expect((await call('GET', `/v1/admin/generation/sets/${missing}/qa-report`)).statusCode).toBe(
      404,
    );
    const unknown = await call('POST', `/v1/admin/generation/versions/${missing}/send-back`, {
      note: 'Again.',
    });
    expect(unknown.statusCode).toBe(404);
  });
});
