// Translation runs: a published tip set becomes a Spanish set through the same flow as a
// generation run (translation checks, the kind's checks, AI QA in Spanish, at most two more
// tries), and reaches review; the glossary reaches the purpose; a kind only people translate is
// refused. Fixtures only: the AI answers from `aiModule({ fixtures })`.
import { runSeeds } from '@buffcore/db';
import { defineModule } from '@buffcore/server';
import { actAs, createTestApp, drainJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { aiModule } from '../ai/manifest.ts';
import audit from '../audit/manifest.ts';
import { legalKind } from '../consent/legal.ts';
import { contentKinds } from '../content/index.ts';
import content from '../content/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import inbox from '../inbox/manifest.ts';
import { generationModule } from './manifest.ts';

const MODEL = 'claude-haiku-5-5';
const Tip = z.object({ text: z.string().min(1).max(200) });

const KEEP = { en: 'Start typing the moment the app opens.', es: 'Empieza a escribir al abrir.' };
const COUNT = {
  en: 'Pin up to {count} notes.',
  lost: 'Fija hasta 5 notas.',
  es: 'Fija hasta {count} notas.',
};
const SYNC = {
  en: 'Notes sync once the device is back online.',
  off: 'Los apuntes se sincronizan al volver la conexión.',
  es: 'Las notas se sincronizan al volver la conexión.',
};
const NOTE = 'Say “en cuanto” instead.';
const AGAIN = 'Las notas se sincronizan en cuanto vuelve la conexión.';

const PLACEHOLDERS = "placeholders: content/text must keep the source's placeholders: {count}.";
const GLOSSARY = 'glossary: Use the glossary: “notes” as “notas”.';

/** The product: the `tip` kind with a length check, and the `legal` kind people translate. */
const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  contributes: [
    contentKinds.add({
      tip: {
        schema: Tip,
        checks: {
          length: (tip) => ((tip as { text: string }).text.length > 60 ? 'too long' : undefined),
        },
      },
      legal: legalKind,
    }),
  ],
});

const profile = {
  runtime: 'direct' as const,
  candidates: [{ provider: 'anthropic' as const, model: MODEL }] as const,
  instructions: 'v1',
  limits: { maxOutputTokens: 800, timeoutMs: 8000 },
};
const tip = (key: string, text: string) => ({ key, content: { text } });
const redo = (key: string, text: string, reasons: string[], next: string) => ({
  when: { redo: { key, content: { text }, reasons } },
  output: { items: [tip(key, next)] },
});

const ai = aiModule({
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: { 'i18n.translate': profile, 'content.qa': profile },
  prices: { [MODEL]: { input: 1, output: 5 } },
  fixtures: {
    'i18n.translate': [
      redo('count', COUNT.lost, [PLACEHOLDERS], COUNT.es),
      redo('sync', SYNC.off, [GLOSSARY], SYNC.es),
      redo('sync', SYNC.es, [NOTE], AGAIN),
      // The run's first call: every item of the set.
      {
        output: { items: [tip('count', COUNT.lost), tip('keep', KEEP.es), tip('sync', SYNC.off)] },
      },
    ],
    'content.qa': [{ output: { passed: true, reasons: [] } }],
  },
});

// No `kinds`: a run translates any kind a module declares, generated or written by hand.
const generation = generationModule({
  kinds: {},
  qa: { class: 'authoring', instructions: { v1: 'Check each tip reads naturally.' } },
  glossary: { es: { notes: 'notas', 'times table': 'tabla de multiplicar' } },
});

const as = (roles: string[]) => actAs({ kind: 'operator', id: MINIMAL.owner.id, roles });
const owner = as(['owner']);

type Item = { key: string; versionId: string; itemId: string; checks: Record<string, unknown> };

describe('Translation runs', () => {
  let t: TestApp;
  const call = (method: 'GET' | 'POST', url: string, payload?: object, headers = owner) =>
    t.server.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const ok = async (method: 'GET' | 'POST', url: string, payload?: object) => {
    const res = await call(method, url, payload);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const sql = <T>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<T[]>(query, params);
  const translate = (setId: string, locale = 'es', headers = owner) =>
    call(
      'POST',
      `/v1/admin/generation/sets/${setId}/translate`,
      { locale, title: 'Consejos' },
      headers,
    );
  const byKey = (items: Item[], key: string) => items.find((i) => i.key === key) as Item;

  /** A set of items written by hand, submitted and (unless `publish` is false) published. */
  async function handSet(kind: string, items: [string, object][], publish = true) {
    const set = await ok('POST', '/v1/admin/content/sets', { kind, title: kind });
    for (const [key, value] of items) {
      const item = await ok('POST', '/v1/admin/content/items', {
        kind,
        key,
        locale: 'en',
        content: value,
      });
      await ok('POST', `/v1/admin/content/sets/${set.id}/versions`, {
        versionId: item.versions[0].id,
      });
    }
    if (publish) {
      await ok('POST', `/v1/admin/content/sets/${set.id}/submit`);
      await ok('POST', `/v1/admin/content/sets/${set.id}/publish`);
    }
    return set as { id: string };
  }

  beforeAll(async () => {
    t = await createTestApp({
      modules: [identity, audit, inbox, content, testing, ai, generation],
      product: { features: ['ai', 'generation'] },
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  let tips: { id: string };
  let run: { id: string; setId: string; items: Item[] };

  it('turns a published tip set into a Spanish set that passes checks and QA and reaches review', async () => {
    tips = await handSet('tip', [
      ['keep', { text: KEEP.en }],
      ['count', { text: COUNT.en }],
      ['sync', { text: SYNC.en }],
    ]);
    const res = await translate(tips.id);
    expect(res.statusCode, res.body).toBe(200);
    const started = res.json();
    expect(started).toMatchObject({ status: 'queued', kind: 'tip', purpose: 'i18n.translate' });
    await drainJobs(t.app);

    run = await ok('GET', `/v1/admin/generation/runs/${started.id}`);
    expect(run).toMatchObject({ status: 'done', itemCount: 3, flaggedCount: 0, error: null });
    // A lost placeholder and a glossary term not used each fail a try: translated again, they pass.
    expect(byKey(run.items, 'keep')).toMatchObject({ result: 'passed', locale: 'es' });
    // Each version keeps BuffCore's translation checks beside the kind's, for review to show.
    const checks = { shape: null, placeholders: null, glossary: null };
    for (const item of run.items) expect(item.checks).toMatchObject(checks);
    const report = (await ok('GET', `/v1/admin/generation/sets/${run.setId}/qa-report`)).report;
    expect(report.items[0].checks).toMatchObject(checks);
    expect(byKey(run.items, 'count')).toMatchObject({
      result: 'regenerated',
      qa: { passed: true, attempts: 2, reasons: [{ attempt: 1, check: 'placeholders' }] },
    });
    expect(byKey(run.items, 'sync')).toMatchObject({
      result: 'regenerated',
      qa: { passed: true, attempts: 2, reasons: [{ attempt: 1, check: 'glossary' }] },
    });

    // The new set is in Spanish and waits in review; each item is a variant of its source.
    const [set] = await sql<{ locale: string; state: string }>(
      'select locale, state from content_sets where id = ?',
      [run.setId],
    );
    expect(set).toEqual({ locale: 'es', state: 'in_review' });
    const reviews = await sql<{ status: string }>('select status from inbox_items where ref = ?', [
      `content_set:${run.setId}`,
    ]);
    expect(reviews).toEqual([{ status: 'open' }]);
    const variants = await sql<{ key: string; content: object; made_from: boolean }>(
      `select i.key, v.content, v.source_version_id = s.live_version_id as made_from
       from content_items i join content_versions v on v.id = i.draft_version_id
       join content_items s on s.id = i.source_item_id
       where i.locale = 'es' order by i.key`,
    );
    expect(variants).toEqual([
      { key: 'count', content: { text: COUNT.es }, made_from: true },
      { key: 'keep', content: { text: KEEP.es }, made_from: true },
      { key: 'sync', content: { text: SYNC.es }, made_from: true },
    ]);
  });

  it('gives the purpose the source items and the glossary terms they use; QA reads them in Spanish', async () => {
    const [first] = await sql<{ input: Record<string, unknown> }>(
      `select input from ai_calls where purpose = 'i18n.translate' and refs->>'run' = ?
       and refs->>'item' is null`,
      [run.id],
    );
    expect(first?.input).toMatchObject({ kind: 'tip', from: 'en', to: 'es' });
    expect(first?.input.glossary).toEqual({ notes: 'notas' });
    expect(first?.input.items).toHaveLength(3);
    const qa = await sql<{ input: { locale: string; request: { to: string } } }>(
      `select input from ai_calls where purpose = 'content.qa' and refs->>'run' = ?`,
      [run.id],
    );
    expect(qa).toHaveLength(3); // the failed tries skipped QA
    expect(qa.every((c) => c.input.locale === 'es' && c.input.request.to === 'es')).toBe(true);
  });

  it('is started by the Owner only, and audited', async () => {
    const audited = await sql<{ actor_id: string }>(
      `select actor_id from audit_log where action = 'generation.start_translation'`,
    );
    expect(audited).toEqual([{ actor_id: MINIMAL.owner.id }]);
    expect((await translate(tips.id, 'es', as(['support']))).statusCode).toBe(403);
  });

  it('translates a sent-back item again with the note', async () => {
    const sync = byKey(run.items, 'sync');
    const sent = await ok('POST', `/v1/admin/generation/versions/${sync.versionId}/send-back`, {
      note: NOTE,
    });
    expect(sent).toMatchObject({ purpose: 'i18n.translate', redo: { note: NOTE } });
    await drainJobs(t.app);
    const done = await ok('GET', `/v1/admin/generation/runs/${sent.id}`);
    expect(done).toMatchObject({ status: 'done', flaggedCount: 0 });
    const version = await ok(
      'GET',
      `/v1/admin/content/items/${sync.itemId}/versions/${sync.versionId}`,
    );
    expect(version.content).toEqual({ text: AGAIN });
  });

  it('refuses a kind only people translate, and starts nothing', async () => {
    const legal = await handSet('legal', [['terms', { title: 'Terms', body: 'Be kind.' }]]);
    const runs = async () =>
      (await sql<{ n: number }>('select count(*)::int as n from generation_runs'))[0]?.n;
    const before = await runs();
    const res = await translate(legal.id);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'human_translation_only' });
    expect(await runs()).toBe(before);
  });

  it('refuses a set not yet published, its own language and one the product does not offer', async () => {
    const drafting = await handSet('tip', [['draft', { text: 'Not out yet.' }]], false);
    expect((await translate(drafting.id)).json()).toMatchObject({ code: 'set_state' });
    expect((await translate(tips.id, 'en')).json()).toMatchObject({
      code: 'set_not_translatable',
    });
    expect((await translate(tips.id, 'fr')).json()).toMatchObject({
      code: 'set_not_translatable',
    });
    const missing = '01928c6e-0000-7000-8000-00000000ffff';
    expect((await translate(missing)).statusCode).toBe(404);
  });
});
