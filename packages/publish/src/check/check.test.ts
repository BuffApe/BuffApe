// @vitest-environment node
// The deploy check over live records (contract 1): it only reads. A break anywhere refuses, names
// the record and leaves the database byte for byte; a clean run passes and changes nothing, old
// blocks included (they are upgraded on read and on save); drafts count; the refusal's event.
// Plus CT3's leftover: a scheduled publish refused for a block drops its schedule.

import { owner, type TestApp } from '@buffcore/modules/testing';
import { drainJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ScheduleEntity, scheduleRecord } from '../records/index.ts';
import { checkRelease } from './index.ts';
import { bodyOf, createApp, currentNote, oldNote, para, seed, setBody } from './testing.ts';
import { FIRST, readBatch } from './versions.ts';

describe('the deploy check', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());

  const sql = <T = unknown>(text: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<T[]>(text, params);
  beforeEach(async () => {
    for (const table of [
      'publish_schedules',
      'publish_redirects',
      'publish_paths',
      'content_versions',
      'content_sets',
      'content_items',
      'events',
    ])
      await sql(`delete from ${table}`);
  });

  const ctx = () => t.app.ctx({ actor: owner });
  const run = (options: { batchSize?: number } = {}) =>
    checkRelease(ctx(), { release: 'r2', ...options });
  const events = (name: string) =>
    sql<{ props: Record<string, unknown> }>('select props from events where name = ?', [name]);
  /** Every record row as text: the check must leave it byte for byte. */
  const dump = async () =>
    JSON.stringify([
      await sql('select row_to_json(v)::text as r from content_versions v order by id'),
      await sql('select row_to_json(i)::text as r from content_items i order by id'),
      await sql('select row_to_json(p)::text as r from publish_paths p order by id'),
    ]);

  it('refuses when one record would break, names it, and leaves the database as it was', async () => {
    await seed(t, '/docs/a', [oldNote('A')], { publish: true });
    await seed(t, '/docs/b', [para('b'), oldNote('B')]);
    const broken = await seed(
      t,
      '/docs/broken',
      [para('ok'), { type: 'gone', version: 1, settings: {} }],
      { publish: true },
    );
    const before = await dump();
    const result = await run({ batchSize: 1 });
    expect(result).toMatchObject({
      passed: false,
      release: 'r2',
      checked: 3,
      upgraded: 2,
      failing: 1,
    });
    expect(result.failures).toEqual([
      {
        itemId: broken.itemId,
        versionId: broken.versionId,
        kind: 'doc',
        key: expect.any(String),
        locale: 'en',
        path: '/docs/broken',
        state: 'published',
        problems: [{ index: 1, type: 'gone', version: 1, problem: 'unknown_type' }],
        fieldIssues: [],
        newer: true,
      },
    ]);
    expect(await dump()).toBe(before);
    expect(await events('content_blocks_upgraded')).toEqual([]);
    expect((await events('content_deploy_refused')).map((e) => e.props)).toEqual([
      { checked: 3, failing: 1, reason: 'unknown_type' },
    ]);
  });

  it('passes a clean database and changes nothing, old blocks included', async () => {
    const a = await seed(t, '/docs/a', [oldNote('A')], { publish: true });
    await seed(t, '/docs/b', [para('b'), { type: 'note', version: 2, settings: { text: 'B' } }]);
    await seed(t, '/docs/c', [currentNote('C')], { publish: true });
    const before = await dump();
    const result = await run({ batchSize: 2 });
    expect(result).toEqual({
      passed: true,
      release: 'r2',
      checked: 3,
      upgraded: 2,
      usage: { note: 3, paragraph: 1 },
      failures: [],
      failing: 0,
      warnings: [],
      warned: 0,
    });
    expect(await dump()).toBe(before);
    expect(await bodyOf(t, a.versionId)).toEqual([oldNote('A')]);
    expect(await events('content_blocks_upgraded')).toEqual([]);
    expect(await events('content_deploy_refused')).toEqual([]);
  });

  it('checks drafts too: a draft no live version shares refuses', async () => {
    await seed(t, '/docs/live', [oldNote('L')], { publish: true });
    const draft = await seed(t, '/docs/draft', [{ type: 'note', version: 4, settings: {} }]);
    const result = await run();
    expect(result).toMatchObject({ passed: false, checked: 2, failing: 1 });
    expect(result.failures[0]).toMatchObject({
      versionId: draft.versionId,
      state: 'draft',
      path: '/docs/draft',
      problems: [{ type: 'note', version: 4, problem: 'newer_version' }],
    });
  });

  it('refuses an unknown type and a newer version, naming each record', async () => {
    const gone = await seed(t, '/docs/gone', [{ type: 'gone', version: 1, settings: {} }]);
    const newer = await seed(t, '/docs/newer', [{ type: 'note', version: 9, settings: {} }], {
      publish: true,
    });
    const result = await run();
    expect(result.failing).toBe(2);
    const byVersion = new Map(result.failures.map((f) => [f.versionId, f.problems[0]?.problem]));
    expect(byVersion).toEqual(
      new Map([
        [gone.versionId, 'unknown_type'],
        [newer.versionId, 'newer_version'],
      ]),
    );
  });

  it("refuses a block its kind doesn't allow, settings that don't fit, and fields the kind refuses", async () => {
    await seed(t, '/not-allowed', [currentNote('N')], { kind: 'page' });
    await seed(t, '/docs/bad', [
      { type: 'note', version: 3, settings: { text: '', tone: 'plain' } },
    ]);
    const fields = await seed(t, '/docs/fields', [para('f')]);
    await sql(
      `update content_versions set content = jsonb_set(content, '{fields}', '{"extra":1}') where id = ?`,
      [fields.versionId],
    );
    const list = await seed(t, '/docs/list', { not: 'a list' });
    const nowhere = await seed(t, '/docs/nowhere', [para('n')]);
    await sql(`update content_versions set content = content - 'path' where id = ?`, [
      nowhere.versionId,
    ]);
    const result = await run();
    expect(
      result.failures.map((f) => f.problems[0]?.problem ?? f.fieldIssues[0]?.path).sort(),
    ).toEqual(['body', 'fields/extra', 'invalid_settings', 'not_allowed', 'path']);
    expect(result.failures.find((f) => f.versionId === list.versionId)?.path).toBe('/docs/list');
    expect(result.failures.find((f) => f.versionId === nowhere.versionId)?.path).toBeNull();
  });

  it('gives the field class as the reason when only fields fail', async () => {
    const fields = await seed(t, '/docs/fields', [para('f')]);
    await sql(
      `update content_versions set content = jsonb_set(content, '{fields}', '{"extra":1}') where id = ?`,
      [fields.versionId],
    );
    await run();
    expect((await events('content_deploy_refused')).map((e) => e.props.reason)).toEqual([
      'invalid_fields',
    ]);
  });

  it('reads nothing for a product with no record kinds', async () => {
    expect(await readBatch(t.app.orm.em.fork(), [], FIRST, 10)).toEqual([]);
  });

  it('refuses an older release over records a newer one saved, and passes when the owner accepts them', async () => {
    const newer = await seed(t, '/docs/newer', [{ type: 'note', version: 9, settings: {} }]);
    const gone = await seed(t, '/docs/gone', [{ type: 'gone', version: 1, settings: {} }]);
    const refused = await run();
    expect(refused).toMatchObject({ passed: false, failing: 2, warned: 0 });
    expect(refused.failures.every((f) => f.newer)).toBe(true);
    const before = await dump();
    const accepted = await checkRelease(ctx(), { release: 'r1', acceptNewer: true });
    expect(accepted).toMatchObject({ passed: true, failing: 0, failures: [], warned: 2 });
    expect(accepted.warnings.map((w) => w.versionId).sort()).toEqual(
      [newer.versionId, gone.versionId].sort(),
    );
    expect(await dump()).toBe(before);
    expect(await events('content_deploy_refused')).toHaveLength(1);
  });

  it('refuses an upgrade problem even when the owner accepts newer content', async () => {
    await seed(t, '/docs/bad', [
      { type: 'note', version: 3, settings: { text: '', tone: 'plain' } },
    ]);
    const mixed = await seed(t, '/docs/mixed', [
      { type: 'note', version: 9, settings: {} },
      { type: 'note', version: 1, settings: {} },
    ]);
    const result = await checkRelease(ctx(), { release: 'r1', acceptNewer: true });
    expect(result).toMatchObject({ passed: false, failing: 2, warned: 0 });
    expect(result.failures.every((f) => !f.newer)).toBe(true);
    expect(result.failures.map((f) => f.versionId)).toContain(mixed.versionId);
  });

  it("refuses versions of a record kind this release doesn't register, a warning when accepted", async () => {
    const orphan = await seed(t, '/docs/orphan', [para('o')]);
    await sql("update content_items set kind = 'retired' where id = ?", [orphan.itemId]);
    // Content of a kind that was never a record (no path held) isn't read.
    const result = await run();
    expect(result).toMatchObject({ passed: false, checked: 1, failing: 1 });
    expect(result.failures[0]).toMatchObject({
      versionId: orphan.versionId,
      kind: 'retired',
      path: '/docs/orphan',
      unknownKind: true,
      newer: true,
      problems: [],
    });
    expect((await events('content_deploy_refused')).map((e) => e.props.reason)).toEqual([
      'unknown_kind',
    ]);
    expect(await checkRelease(ctx(), { release: 'r1', acceptNewer: true })).toMatchObject({
      passed: true,
      warned: 1,
    });
  });

  it('is registered where the CLI and the deploy look for it', () => {
    const entry = t.app.composition.registries.get('publish.release')?.get('publish') as
      | { check?: unknown }
      | undefined;
    expect(entry?.check).toBe(checkRelease);
  });

  it('keeps a schedule refused for a block a newer release saved, and tries it again later', async () => {
    const draft = await seed(t, '/docs/later', [para('d')]);
    const publishAt = new Date(Date.now() - 1000).toISOString();
    await scheduleRecord(ctx(), draft.itemId, {
      versionId: draft.versionId,
      revision: draft.revision as string,
      publishAt,
    });
    await setBody(t, draft.versionId, [{ type: 'note', version: 9, settings: {} }]);
    await drainJobs(t.app);
    expect(await t.app.orm.em.fork().count(ScheduleEntity, { itemId: draft.itemId })).toBe(1);
    const queued = await sql<{ key: string }>(
      "select key from buffcore_jobs where name = 'publish.publish_scheduled' and key like ? and state = 'waiting'",
      [`${draft.itemId}@%#%`],
    );
    expect(queued).toHaveLength(1);
  });

  it('drops a schedule when its publish is refused for a block the release lacks', async () => {
    const draft = await seed(t, '/docs/due', [para('d')]);
    const publishAt = new Date(Date.now() - 1000).toISOString();
    await scheduleRecord(ctx(), draft.itemId, {
      versionId: draft.versionId,
      revision: draft.revision as string,
      publishAt,
    });
    await setBody(t, draft.versionId, [{ type: 'gone', version: 1, settings: {} }]);
    await drainJobs(t.app);
    expect(await t.app.orm.em.fork().count(ScheduleEntity, { itemId: draft.itemId })).toBe(0);
    const [item] = await sql<{ live: string | null }>(
      'select live_version_id as live from content_items where id = ?',
      [draft.itemId],
    );
    expect(item?.live).toBeNull();
  });
});
