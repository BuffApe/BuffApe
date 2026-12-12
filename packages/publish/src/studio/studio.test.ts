// @vitest-environment node
// The studio's read on a real database (CT14): a block's live usage counts live records whose
// published version uses it (a newer draft that drops or adds it counts as a draft, never live),
// zero said plainly; kinds with their fields' origins, blocks and templates drawn by the real
// renderers; a block whose code is ahead of the stored data gets the deploy check's verdict; the
// starter drafts are made once; a draft starts from a template at a free path.
import { owner, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  contentStudios,
  dismissStarters,
  pendingStarters,
  readStudio,
  startDraft,
} from './index.ts';
import { createStudioApp, para, post, quote, setBody } from './testing.ts';

describe('the studio’s content read', () => {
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
  /** A read after the starters were made, so they don't count in usage. */
  const read = async () => {
    await readStudio(ctx());
    return readStudio(ctx());
  };

  it('counts live records whose published version uses a block, and drafts apart', async () => {
    await post(t, '/blog/a', [quote('A')], { publish: true });
    await post(t, '/blog/b', [quote('B')]);
    await post(t, '/blog/c', [quote('C')], { publish: true, draft: [para('no quote now')] });
    await post(t, '/blog/d', [para('d')], { publish: true, draft: [quote('D')] });
    await sql(`delete from publish_settings`);
    await sql(
      `insert into publish_settings (id, key, value) values (gen_random_uuid(), 'starters.blog', '{}')`,
    );
    const content = await readStudio(ctx());
    const block = (type: string) => content.blocks.find((b) => b.type === type);
    expect(block('blog.quote')?.usage).toEqual({ live: 2, drafts: 2 });
    expect(block('paragraph')?.usage).toEqual({ live: 1, drafts: 1 });
    expect(block('blog.related')?.usage).toEqual({ live: 0, drafts: 0 });
    expect(content.kinds.find((k) => k.kind === 'post')?.usage).toEqual({ live: 3, drafts: 3 });
    expect(content.pieces.find((p) => p.key === 'blog')).toEqual({
      key: 'blog',
      kinds: ['post'],
      blocks: 2,
      templates: 1,
      usage: { live: 3, drafts: 3 },
    });
  });

  it('lists the pieces, kinds with each field’s origin, roles, and blocks drawn by their renderers', async () => {
    const content = await read();
    expect(content.pieces.map((p) => p.key)).toEqual(['publish', 'docs', 'blog']);
    const kind = content.kinds.find((k) => k.kind === 'post');
    expect(kind).toMatchObject({
      piece: 'blog',
      layout: 'blog',
      path: '/blog/<slug>',
      listed: true,
      feed: true,
    });
    expect(kind?.fields).toEqual([
      { name: 'title', type: 'text', need: 'required', origin: 'core' },
      { name: 'path', type: 'path', need: 'required', origin: 'core' },
      { name: 'summary', type: 'text', need: 'optional', origin: 'core' },
      { name: 'body', type: 'blocks', need: 'default', default: '[]', origin: 'core' },
      { name: 'cover', type: 'text', need: 'optional', origin: 'piece' },
      { name: 'topics', type: 'list', need: 'default', default: '[]', origin: 'piece' },
      { name: 'series', type: 'text', need: 'optional', origin: 'product' },
    ]);
    expect(content.roles.map((r) => r.role)).toEqual(['writer', 'editor', 'owner', 'machines']);
    expect(content.roles.find((r) => r.role === 'owner')?.actions).toEqual(['delete_record']);
    const quoteBlock = content.blocks.find((b) => b.type === 'blog.quote');
    expect(quoteBlock).toMatchObject({ piece: 'blog', version: 2, labelKey: 'blog.blocks.quote' });
    expect(quoteBlock?.html).toContain('<blockquote class="bq">');
    // No renderer: the block draws nothing, never a wrong picture.
    expect(content.blocks.find((b) => b.type === 'blog.related')?.html).toBeNull();
    expect(content.blocks.find((b) => b.type === 'heading')?.piece).toBe('publish');
    expect(content.css).toContain('.bq{margin:0}');
    expect(content.templates).toEqual([
      expect.objectContaining({
        key: 'blog.post',
        kind: 'post',
        piece: 'blog',
        label: 'Post',
        blocks: 2,
      }),
    ]);
    // The template's old quote is upgraded before it is drawn.
    expect(content.templates[0]?.html).toContain('Ship it');
    expect(t.app.composition.registries.get(contentStudios.name)?.has('publish')).toBe(true);
  });

  it('shows no change while every stored block is at its code’s version', async () => {
    await post(t, '/blog/a', [quote('A')], { publish: true });
    const content = await read();
    expect(content.blocks.find((b) => b.type === 'blog.quote')?.change).toBeUndefined();
  });

  it('runs the deploy check when a block’s code is ahead: clean upgrades and the records that break', async () => {
    const clean = await post(t, '/blog/clean', [quote('A')], { publish: true });
    const broken = await post(t, '/blog/broken', [para('x'), quote('A')]);
    await setBody(t, clean.versionId, [quote('short', 1)]);
    await setBody(t, broken.versionId, [para('x'), quote('far too long for the new version', 1)]);
    const change = (await read()).blocks.find((b) => b.type === 'blog.quote')?.change;
    expect(change).toMatchObject({ from: 1, to: 2, total: 2, failing: 1 });
    expect(change?.breaking).toEqual([
      {
        itemId: broken.itemId,
        path: '/blog/broken',
        state: 'draft',
        problem: 'invalid_settings',
        where: 'body[1].settings.text',
        detail: 'Too big: expected string to have <=20 characters',
      },
    ]);
    expect(Date.parse(change?.checkedAt ?? '')).not.toBeNaN();
    // Nothing was upgraded in the database: the check only reads.
    const [row] = await sql<{ v: number }>(
      `select (content->'body'->0->>'version')::int as v from content_versions where id = ?`,
      [clean.versionId],
    );
    expect(row?.v).toBe(1);
  });

  it('makes the starter drafts once, records them, and the console’s notice closes for good', async () => {
    const first = await readStudio(ctx());
    expect(first.starters).toEqual([
      expect.objectContaining({
        piece: 'blog',
        seen: false,
        made: [expect.objectContaining({ title: 'Post', path: '/blog/post', template: 'Post' })],
      }),
    ]);
    const drafts = await sql<{ n: number }>(
      `select count(*)::int as n from content_items where kind = 'post'`,
    );
    expect(drafts[0]?.n).toBe(1);
    // Deleted or not, a piece's starters are never made again.
    await sql(`delete from publish_paths`);
    await sql(`delete from content_versions`);
    await sql(`delete from content_items`);
    expect((await readStudio(ctx())).starters).toEqual([]);
    expect((await sql(`select 1 from content_items`)).length).toBe(0);
    expect((await pendingStarters(ctx())).map((s) => s.piece)).toEqual(['blog']);
    await dismissStarters(ctx(), 'blog');
    await dismissStarters(ctx(), 'nothing');
    expect(await pendingStarters(ctx())).toEqual([]);
  });

  it('skips a starter whose path someone holds, and records the piece anyway', async () => {
    await post(t, '/blog/post', [para('mine')]);
    const [record] = (await readStudio(ctx())).starters;
    expect(record).toMatchObject({ piece: 'blog', made: [] });
    expect(await pendingStarters(ctx())).toEqual([]);
  });

  it('starts a draft from a template at the first free path', async () => {
    await read();
    const first = await startDraft(ctx(), 'blog.post');
    const second = await startDraft(ctx(), 'blog.post');
    expect([first.path, second.path]).toEqual(['/blog/post-draft', '/blog/post-draft-2']);
    await expect(startDraft(ctx(), 'blog.nothing')).rejects.toMatchObject({
      code: 'template_unknown',
    });
  });
});
