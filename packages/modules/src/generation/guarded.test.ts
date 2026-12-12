// A kind another package writes through its own actions (`writtenBy`): generation's doors refuse
// it like content's, naming the action, so no run, translation or redo writes its drafts.
import { runSeeds } from '@buffcore/db';
import { type Actor, defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { aiModule } from '../ai/manifest.ts';
import audit from '../audit/manifest.ts';
import {
  addVersion,
  contentKinds,
  createItem,
  createSet,
  publishSet,
  submitSet,
} from '../content/index.ts';
import content from '../content/manifest.ts';
import { closeAuth } from '../identity/auth.ts';
import identity from '../identity/manifest.ts';
import { MINIMAL } from '../identity/seeds.ts';
import inbox from '../inbox/manifest.ts';
import { generatedItems } from './config.ts';
import { GenerationRun } from './entities.ts';
import { generationModule } from './manifest.ts';
import { TRANSLATE_PURPOSE } from './translate.ts';

const MODEL = 'claude-haiku-5-5';
const Text = z.object({ text: z.string().min(1).max(200) });
const writtenBy = {
  create: 'notes.create_note',
  update: 'notes.update_note',
  publish: 'notes.publish_note',
  rollBack: 'notes.roll_back_note',
};

const testing = defineModule({
  key: 'testing',
  description: 'Test helpers.',
  contributes: [contentKinds.add({ note: { schema: Text, writtenBy } })],
  purposes: [
    {
      key: 'content.generate.note',
      class: 'authoring',
      kind: 'call' as const,
      instructions: { v1: 'Write the items the input asks for.' },
      output: generatedItems(Text),
    },
  ],
});
const profile = {
  runtime: 'direct' as const,
  candidates: [{ provider: 'anthropic' as const, model: MODEL }] as const,
  instructions: 'v1',
  limits: { maxOutputTokens: 800, timeoutMs: 8000 },
};
const ai = aiModule({
  classes: { authoring: { providers: ['anthropic'] } },
  profiles: { 'content.generate.note': profile, 'i18n.translate': profile, 'content.qa': profile },
  prices: { [MODEL]: { input: 1, output: 5 } },
  fixtures: {},
});
const generation = generationModule({
  kinds: { note: { purpose: 'content.generate.note', input: z.object({}) } },
  qa: { class: 'authoring', instructions: { v1: 'Check each item.' } },
});

const ownerActor: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const owner = actAs(ownerActor);

describe('generation and a kind another package writes', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({
      modules: [identity, audit, inbox, content, ai, generation, testing],
      product: { locales: ['en', 'es'] },
    });
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });
  const ctx = () => t.app.ctx({ actor: ownerActor });
  const post = (url: string, payload: object) =>
    t.server.inject({ method: 'POST', url: `/v1/admin/generation${url}`, headers: owner, payload });
  const expectGuarded = (res: { statusCode: number; json(): unknown }, action: string) => {
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'kind_guarded', details: { action } });
  };
  /** A note in a set submitted for review, published unless told otherwise. */
  const noteInSet = async (key: string, publish = true) => {
    const item = await createItem(ctx(), {
      kind: 'note',
      key,
      locale: 'en',
      content: { text: key },
    });
    const versionId = item.versions[0]?.id as string;
    const set = await createSet(ctx(), { kind: 'notes', title: key });
    await addVersion(ctx(), set.id, versionId);
    await submitSet(ctx(), set.id);
    if (publish) await publishSet(ctx(), set.id);
    return { setId: set.id, versionId };
  };
  const count = async (table: string) =>
    (
      await t.app.orm.em.fork().execute<{ n: number }[]>(`select count(*)::int as n from ${table}`)
    )[0]?.n;

  it('refuses to translate its published set, making no variant', async () => {
    const { setId } = await noteInSet('hello');
    const items = await count('content_items');
    const res = await post(`/sets/${setId}/translate`, { locale: 'es', title: 'Hola' });
    expectGuarded(res, 'notes.create_note');
    expect(await count('content_items')).toBe(items);
    expect(await count('generation_runs')).toBe(0);
  });

  it('refuses to start a run of it', async () => {
    const res = await post('/runs', { kind: 'note', title: 'Notes', input: {} });
    expectGuarded(res, 'notes.create_note');
    expect(await count('generation_runs')).toBe(0);
  });

  it('refuses to send one of its items back for another try', async () => {
    const { setId, versionId } = await noteInSet('redo', false);
    const em = t.app.orm.em.fork();
    const run = em.create(GenerationRun, {
      displayId: 'GR-TEST',
      kind: 'note',
      purpose: TRANSLATE_PURPOSE,
      setId,
      input: {},
      estimateMicroUsd: null,
      startedBy: MINIMAL.owner.id,
    });
    await em.flush();
    await em.execute('update content_versions set run_id = ? where id = ?', [run.id, versionId]);
    const res = await post(`/versions/${versionId}/send-back`, { note: 'Again.' });
    expectGuarded(res, 'notes.update_note');
    const [set] = await em.execute<{ state: string }[]>(
      'select state from content_sets where id = ?',
      [setId],
    );
    expect(set?.state).toBe('in_review');
  });
});
