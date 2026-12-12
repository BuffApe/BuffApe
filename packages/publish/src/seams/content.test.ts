// @vitest-environment node
// The content skills, each followed by hand in a scratch product (`test/product.ts`): an added
// field, a new kind with its pages, a block with an upgrade, and a page template. Each example is
// the product's own module; nothing in publish or a piece is edited.

import type { TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkRelease, exportRecords, getRecord } from '../server.ts';
import { checkTemplate, createFromTemplate, templatesFor } from './index.ts';
import { block, createApp, DOC_KIND, draft, owner, publishDraft } from './test/product.ts';

describe('the content skills, followed in a product', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: owner });
  const get = (url: string) => t.server.inject({ method: 'GET', url });
  const failure = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e) => e as { code: string; messageKey?: string; details?: Record<string, unknown> },
    );

  beforeAll(async () => {
    t = await createApp();
  });
  afterAll(() => t?.close());

  it('ape-content-field: a reading time on docs is checked, saved, read and exported', async () => {
    const made = await draft(t, DOC_KIND, {
      path: '/docs/fields',
      summary: 'Fields.',
      fields: { reading_time: 4 },
    });
    expect(made.content.fields).toEqual({ reading_time: 4 });
    const wrong = await failure(
      draft(t, DOC_KIND, { path: '/docs/wrong', fields: { reading_time: 'x' } }),
    );
    expect(wrong).toMatchObject({ code: 'validation_failed' });
    const unknown = await failure(
      draft(t, DOC_KIND, { path: '/docs/other', fields: { colour: 'red' } }),
    );
    expect(unknown).toMatchObject({ code: 'validation_failed' });
    // Another kind doesn't get it.
    const elsewhere = await failure(
      draft(t, 'case_study', { path: '/cases/f', fields: { reading_time: 3 } }),
    );
    expect(elsewhere).toMatchObject({ code: 'validation_failed' });
    const read = await getRecord(t.app, t.app.ctx().em.fork(), made.itemId);
    expect(read.content.fields).toEqual({ reading_time: 4 });
    const out = await exportRecords(ctx(), { kind: DOC_KIND, format: 'markdown', drafts: true });
    const file = out.files.find((f) => f.name.includes('/docs/fields'));
    expect(file?.text).toContain('reading_time: 4');
    // Shown on the public page by the site tool's part (`ape-site-tool`), under the content.
    await publishDraft(t, made);
    const page = (await get('/docs/fields')).body;
    expect(page).toContain('<p class="pp-muted">4 min read</p>');
    expect(page.indexOf('4 min read')).toBeGreaterThan(page.indexOf('</main>'));
  });

  it('ape-content-kind: case studies get records, checks and pages under /cases', async () => {
    const made = await draft(t, 'case_study', {
      path: '/cases/acme',
      title: 'Faster deliveries',
      summary: 'From hours to minutes.',
      fields: { client: 'Example Co.' },
      body: [block('paragraph', { text: 'It went well.' })],
    });
    expect(made).toMatchObject({ kind: 'case_study', status: 'draft' });
    // Its path sits under its prefix; its blocks are the ones it allows.
    const outside = await failure(draft(t, 'case_study', { path: '/docs/acme' }));
    expect(outside).toMatchObject({ code: 'validation_failed' });
    const notAllowed = await failure(
      draft(t, 'case_study', {
        path: '/cases/b',
        body: [block('extras.unknown', {})],
      }),
    );
    expect(notAllowed?.code).toBe('not_allowed');
    expect((await get('/cases/acme')).statusCode).toBe(404);
    await publishDraft(t, made);
    const page = await get('/cases/acme');
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.body).toContain('Faster deliveries');
    expect(page.body).toContain('It went well.');
    expect((await get('/es/cases/acme')).statusCode).toBe(200);
  });

  it('ape-content-block: a version 1 block is stored at version 2 on save and renders', async () => {
    const made = await draft(t, 'case_study', {
      path: '/cases/upgrade',
      summary: 'Upgraded.',
      body: [block('extras.before_after', { left: 'Slow', right: 'Fast' })],
    });
    const body = (made.content as { body: unknown[] }).body;
    expect(body).toEqual([
      { type: 'extras.before_after', version: 2, settings: { before: 'Slow', after: 'Fast' } },
    ]);
    const bad = await failure(
      draft(t, 'case_study', {
        path: '/cases/bad',
        body: [block('extras.before_after', { before: 1 }, 2)],
      }),
    );
    expect(bad?.code).toBe('invalid_settings');
    await publishDraft(t, made);
    const page = (await get('/cases/upgrade')).body;
    expect(page).toContain('<strong>Before</strong> Slow');
    expect(page).toContain('.ex-ba{display:grid');
    expect((await get('/es/cases/upgrade')).body).toContain('<strong>Antes</strong> Slow');
    // The deploy check passes over every record saved so far.
    const result = await checkRelease(t.app.ctx(), { release: 'next' });
    expect(result).toMatchObject({ passed: true, failing: 0 });
  });

  it('ape-content-template: a case study starts from its template, as a draft', async () => {
    expect(templatesFor(t.app, 'case_study').map(([key]) => key)).toEqual(['extras.case_study']);
    expect(templatesFor(t.app, DOC_KIND)).toEqual([]);
    const made = await createFromTemplate(ctx(), 'extras.case_study', {
      locale: 'en',
      title: 'Shorter queues',
      path: '/cases/queues',
    });
    expect(made).toMatchObject({ kind: 'case_study', status: 'draft' });
    expect(made.content).toMatchObject({
      summary: 'What changed, in one line.',
      fields: { client: 'Example Co.' },
    });
    expect((made.content as { body: { version: number }[] }).body[2]).toMatchObject({
      version: 2,
      settings: { before: 'Hours', after: 'Minutes' },
    });
    await publishDraft(t, made);
    expect((await get('/cases/queues')).body).toContain('<strong>Before</strong> Hours');
    const unknown = await failure(
      createFromTemplate(ctx(), 'extras.none', { locale: 'en', title: 'x', path: '/cases/x' }),
    );
    expect(unknown).toMatchObject({ code: 'template_unknown' });
  });

  it('checks a template at start', () => {
    const body = [block('paragraph', { text: 'x' })];
    expect(checkTemplate({ kind: 'page', label: 'a.b', body }, 'a.t')).toBeUndefined();
    expect(checkTemplate({ kind: '', label: 'a.b', body }, 'a.t')).toContain('no kind');
    expect(checkTemplate({ kind: 'page', label: '', body }, 'a.t')).toContain('no label');
    expect(checkTemplate({ kind: 'page', label: 'a.b', body: [{}] as never }, 'a.t')).toContain(
      'saved blocks',
    );
  });
});
