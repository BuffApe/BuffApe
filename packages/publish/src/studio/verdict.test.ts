// @vitest-environment node
// The studio's block verdict on a real database (CT14, fix round 1): failures are counted per block
// type past the deploy report's cap of 200, the whole check's `passed` travels with each block's
// change, and the studio's read is a dry run that emits no refusal event. Starter drafts are made
// only for a kind with no records yet.
import { owner, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readStudio } from './index.ts';
import { callout, createStudioApp, para, post, quote, setBody } from './testing.ts';

describe('the studio’s block verdict', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createStudioApp();
  });
  afterAll(() => t?.close());
  const sql = <T = unknown>(text: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<T[]>(text, params);
  beforeEach(async () => {
    for (const table of [
      'publish_settings',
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
  /** Mark the starters made, so a read makes none. */
  const noStarters = () =>
    sql(
      `insert into publish_settings (id, key, value) values (gen_random_uuid(), 'starters.blog', '{}')`,
    );

  it('counts 200 callout failures and one quote failure, and passes nothing', async () => {
    const long = 'far too long for version two';
    for (let n = 0; n < 200; n++) {
      const m = await post(t, `/blog/c${n}`, [callout('ok')]);
      await setBody(t, m.versionId, [callout(long, 1)]);
    }
    const q = await post(t, '/blog/q', [para('x'), quote('A')]);
    await setBody(t, q.versionId, [para('x'), quote(long, 1)]);
    await noStarters();
    const blocks = (await readStudio(ctx())).blocks;
    const change = (type: string) => blocks.find((b) => b.type === type)?.change;
    expect(change('docs.callout')).toMatchObject({ failing: 200, total: 200, passed: false });
    expect(change('docs.callout')?.breaking).toHaveLength(50);
    expect(change('blog.quote')).toMatchObject({ failing: 1, total: 1, passed: false });
    expect(change('blog.quote')?.breaking[0]).toMatchObject({
      itemId: q.itemId,
      problem: 'invalid_settings',
      where: 'body[1].settings.text',
      detail: expect.stringMatching(/20/),
    });
    // A dry run: the studio's read never records a refused deploy.
    const events = await sql(`select 1 from events where name = 'content_deploy_refused'`);
    expect(events).toEqual([]);
  });

  it('gives a block with no failures of its own the whole check’s refusal', async () => {
    const ok = await post(t, '/blog/ok', [callout('ok')]);
    await setBody(t, ok.versionId, [callout('short', 1)]);
    const bad = await post(t, '/blog/bad', [quote('A')]);
    await setBody(t, bad.versionId, [quote('far too long for version two', 1)]);
    await noStarters();
    const blocks = (await readStudio(ctx())).blocks;
    expect(blocks.find((b) => b.type === 'docs.callout')?.change).toMatchObject({
      failing: 0,
      passed: false,
    });
  });

  it('makes no starter draft for a kind that already has records', async () => {
    await post(t, '/blog/mine', [para('mine')]);
    const read = await readStudio(ctx());
    expect(read.starters).toEqual([expect.objectContaining({ piece: 'blog', made: [] })]);
    const posts = await sql<{ n: number }>(
      `select count(*)::int as n from content_items where kind = 'post'`,
    );
    expect(posts[0]?.n).toBe(1);
    // Recorded once all the same: a later empty kind gets none either.
    await sql('delete from publish_paths');
    await sql('delete from content_versions');
    await sql('delete from content_items');
    expect((await readStudio(ctx())).starters).toEqual([]);
  });
});
