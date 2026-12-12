// @vitest-environment node
// Import and export through their routes: export then import into an empty product gives the
// same records as drafts, in both formats; a dry run says what each record would do and confirm
// does it; writers and editors export, an editor imports and a writer can't; import never publishes; a refused record is
// reported for itself and the others go on.

import { AuditLog } from '@buffcore/modules/audit';
import type { TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { routes } from '../access/routes.ts';
import { fingerprintOf } from './apply.ts';
import { exportRecords as exportRoute, importRecords as importRoute } from './contract.ts';
import { exportRecords } from './export.ts';
import { writeBody } from './markdown.ts';
import { callsOn, createApp, editor, owner, writer } from './test/app.ts';

const UPLOAD = '01900000-0000-7000-8000-0000000000f1';

let t: TestApp;
let on: ReturnType<typeof callsOn>;
beforeAll(async () => {
  t = await createApp();
  on = callsOn(t);
});
afterAll(() => t?.close());

const body = [
  { type: 'heading', version: 1, id: 'start', settings: { level: 2, text: 'Start' } },
  { type: 'paragraph', version: 1, settings: { text: 'Run it.' } },
  { type: 'image', version: 1, settings: { uploadId: UPLOAD, alt: 'A screen' } },
  { type: 'note', version: 1, settings: { tone: 'warn', text: 'Careful.' } },
];

async function make(kind: string, path: string, extra: object = {}, locale = 'en') {
  const content = { title: `Title of ${path}`, path, fields: {}, body, ...extra };
  const made = await on.call(owner, 'POST', '/records', { kind, locale, content });
  expect(made.statusCode).toBe(200);
  return made.json() as { itemId: string; draftVersionId: string; revision: string };
}
const publish = async (r: { itemId: string; draftVersionId: string; revision: string }) => {
  const res = await on.call(editor, 'POST', `/records/${r.itemId}/publish`, {
    versionId: r.draftVersionId,
    revision: r.revision,
  });
  expect(res.statusCode).toBe(200);
};
const read = async (itemId: string) => (await on.call(owner, 'GET', `/records/${itemId}`)).json();
const edit = async (itemId: string, content: object) => {
  const now = await read(itemId);
  const res = await on.call(owner, 'PUT', `/records/${itemId}`, {
    content,
    baseVersionId: now.draftVersionId,
    revision: now.revision,
  });
  expect(res.statusCode).toBe(200);
};

/** The exported records as JSON, without where they stood (status, version). */
const contents = async (app: ReturnType<typeof callsOn>, query: string) => {
  const { files } = await app.exported(`format=json&${query}`);
  return (JSON.parse(files[0]?.text ?? '') as { records: Record<string, unknown>[] }).records.map(
    ({ status: _s, version: _v, ...rest }) => rest,
  );
};

describe('export', () => {
  let live: string;
  beforeAll(async () => {
    const install = await make('doc', '/docs/install', {
      summary: 'How',
      fields: { order: 1, tags: ['a'] },
    });
    live = install.itemId;
    await publish(install);
    await edit(live, { title: 'Install, revised' });
    await make('doc', '/docs/draft-only');
    const about = await make('page', '/about');
    await publish(about);
    expect(
      (await on.call(editor, 'POST', `/records/${about.itemId}/unpublish`, {})).statusCode,
    ).toBe(200);
    await make('page', '/acerca', {}, 'es');
  });

  it('is a writer’s read, offered to MCP; import is an editor’s, and a writer can’t', async () => {
    expect(exportRoute).toMatchObject({
      method: 'GET',
      mcp: true,
      roles: ['writer', 'editor', 'owner'],
    });
    expect(importRoute).toMatchObject({ mcp: true, roles: ['editor', 'owner'] });
    expect((await on.exported('format=json', editor)).count).toBe(4);
    const files = [{ name: 'a.md', text: '---\nkind: doc\n---\n' }];
    const refused = await on.call(writer, 'POST', '/import', { format: 'markdown', files });
    expect(refused.statusCode).toBe(403);
    expect((await on.exported('format=json')).count).toBe(4);
  });

  it('marks each record live or draft, and gives drafts on request', async () => {
    const { files } = await on.exported('format=markdown&kind=doc');
    expect(files.map((f) => f.name)).toEqual([
      'doc/en/docs/install.md',
      'doc/en/docs/draft-only.md',
    ]);
    expect(files[0]?.text).toContain(
      'title: "Title of /docs/install"\nsummary: "How"\nstatus: "published"\nversion: "live"\nfields:\n  tags: ["a"]\n  order: 1\n---\n\n## Start {#start}\n\nRun it.\n\n![A screen](upload:',
    );
    expect(files[0]?.text).toContain(
      '```block\n{"type":"note","version":1,"settings":{"tone":"warn","text":"Careful."}}\n```\n',
    );
    expect(files[1]?.text).toContain('status: "draft"\nversion: "draft"');
    const drafts = await on.exported('format=markdown&kind=doc&drafts=true');
    expect(drafts.files[0]?.text).toContain(
      'title: "Install, revised"\nsummary: "How"\nstatus: "published"\nversion: "draft"',
    );
    const pages = await on.exported('format=markdown&kind=page&locale=en');
    expect(pages.files[0]?.text).toContain('status: "unpublished"\nversion: "previous"');
    expect((await on.call(editor, 'GET', '/export?format=json&kind=nope')).json().code).toBe(
      'kind_unknown',
    );
  });

  it('refuses more records than one export gives', async () => {
    const ctx = t.app.ctx({ actor: owner });
    await expect(exportRecords(ctx, { format: 'json', drafts: false }, 3)).rejects.toMatchObject({
      code: 'too_many_records',
    });
  });

  for (const format of ['markdown', 'json'] as const) {
    it(`round-trips ${format} into an empty product, as drafts`, async () => {
      const { files } = await on.exported(`format=${format}`);
      const fresh = await createApp();
      try {
        const there = callsOn(fresh);
        const dry = await there.imported({ format, files });
        expect(dry.counts).toEqual({ create: 4, update: 0, unchanged: 0, refused: 0 });
        expect((await there.exported('format=json')).count).toBe(0);
        const fingerprints = Object.fromEntries(dry.records.map((r) => [r.ref, r.fingerprint]));
        const done = await there.imported({ format, files, confirm: true, fingerprints });
        expect(done.counts).toEqual(dry.counts);
        expect(await contents(there, 'drafts=true')).toEqual(await contents(on, ''));
        const statuses = JSON.parse((await there.exported('format=json')).files[0]?.text ?? '');
        expect(new Set(statuses.records.map((r: { status: string }) => r.status))).toEqual(
          new Set(['draft']),
        );
        const again = await there.imported({ format, files });
        expect(again.counts).toEqual({ create: 0, update: 0, unchanged: 4, refused: 0 });
      } finally {
        await fresh.close();
      }
    });
  }
});

const md = (lines: string[], blocks = '') => `---\n${lines.join('\n')}\n---\n\n${blocks}\n`;
const doc = (path: string, title = `Title of ${path}`) => [`path: ${path}`, `title: "${title}"`];

describe('import', () => {
  it('reports each record in a dry run, saves nothing, and confirm applies it, never publishing', async () => {
    const guide = await make('doc', '/docs/guide');
    await publish(guide);
    const before = await read(guide.itemId);
    await make('doc', '/docs/same');
    await make('doc', '/docs/held');
    const files = [
      {
        name: 'guide.md',
        text: md(doc('/docs/guide', 'Guide, imported'), writeBody(body as never)),
      },
      { name: 'same.md', text: md([...doc('/docs/same'), 'fields: {}'], writeBody(body as never)) },
      { name: 'new.md', text: md([...doc('/docs/new'), 'fields:', '  order: 2'], 'Hello.') },
      {
        name: 'block.md',
        text: md(doc('/docs/block'), '```block\n{"type":"nope","version":1,"settings":{}}\n```'),
      },
      { name: 'outside.md', text: md(doc('/outside')) },
      { name: 'kind.md', text: md(['kind: nope', ...doc('/docs/kind')]) },
      { name: 'broken.md', text: 'no front matter' },
      { name: 'dup.md', text: md(doc('/docs/new')) },
      { name: 'taken.md', text: md(['kind: page', ...doc('/docs/held')]) },
    ];
    const payload = { format: 'markdown', kind: 'doc', locale: 'en', files };
    const dry = await on.imported(payload);
    const outcomes = (r: typeof dry) =>
      Object.fromEntries(r.records.map((x) => [x.ref, x.reason?.code ?? x.outcome]));
    expect(outcomes(dry)).toEqual({
      'guide.md': 'update',
      'same.md': 'unchanged',
      'new.md': 'create',
      'block.md': 'unknown_type',
      'outside.md': expect.any(String),
      'kind.md': 'kind_unknown',
      'broken.md': 'invalid_file',
      'dup.md': 'duplicate_path',
      'taken.md': 'path_taken',
    });
    expect(dry.records.find((r) => r.ref === 'outside.md')?.outcome).toBe('refused');
    expect(dry.records.find((r) => r.ref === 'dup.md')?.reason?.message).toBe(
      'Another record in this import uses /docs/new.',
    );
    expect(dry.counts).toEqual({ create: 1, update: 1, unchanged: 1, refused: 6 });
    expect(dry.records.find((r) => r.ref === 'new.md')?.itemId).toBeNull();
    expect(await read(guide.itemId)).toMatchObject({ draftVersionId: null, title: before.title });
    const listed = await on.call(owner, 'GET', '/records?kind=doc&limit=100');
    expect(listed.json().items.map((r: { path: string }) => r.path)).not.toContain('/docs/new');

    const fingerprints = Object.fromEntries(dry.records.map((r) => [r.ref, r.fingerprint]));
    const done = await on.imported({ ...payload, confirm: true, fingerprints });
    expect(outcomes(done)).toEqual(outcomes(dry));
    expect(done).toMatchObject({ confirmed: true, counts: dry.counts });
    const after = await read(guide.itemId);
    expect(after).toMatchObject({
      status: 'published',
      liveVersionId: before.liveVersionId,
      content: { title: 'Guide, imported' },
    });
    const made = await read(done.records.find((r) => r.ref === 'new.md')?.itemId as string);
    expect(made).toMatchObject({
      status: 'draft',
      liveVersionId: null,
      content: { fields: { order: 2 } },
    });

    const lines = await t.app.orm.em.fork().find(AuditLog, { action: 'publish.import_records' });
    const details = lines.map((line) => line.detail);
    expect(details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ confirmed: false, format: 'markdown', create: 1, refused: 6 }),
        expect.objectContaining({ confirmed: true, update: 1, unchanged: 1 }),
      ]),
    );
  });

  it('refuses a record changed since the dry run as draft_changed', async () => {
    const race = await make('doc', '/docs/race');
    const files = [
      {
        name: 'race.json',
        text: JSON.stringify({ records: [{ path: '/docs/race', title: 'Mine' }] }),
      },
    ];
    const payload = { format: 'json', kind: 'doc', locale: 'en', files };
    const dry = await on.imported(payload);
    expect(dry.records[0]).toMatchObject({
      ref: 'race.json#0',
      outcome: 'update',
      itemId: race.itemId,
    });
    await edit(race.itemId, { title: 'Theirs' });
    const late = await on.imported({
      ...payload,
      confirm: true,
      fingerprints: { 'race.json#0': dry.records[0]?.fingerprint },
    });
    expect(late.records[0]?.reason?.code).toBe('draft_changed');
    const blind = await on.imported({ ...payload, confirm: true });
    expect(blind.records[0]?.reason?.code).toBe('draft_changed');
    expect((await read(race.itemId)).content.title).toBe('Theirs');
  });

  it('needs a kind and a language from the file or the import, and takes at most 500 records', async () => {
    const files = [
      { name: 'a.json', text: JSON.stringify({ records: [{ path: '/docs/a', title: 'A' }] }) },
    ];
    const noKind = await on.imported({ format: 'json', locale: 'en', files });
    expect(noKind.records[0]?.reason).toMatchObject({
      code: 'invalid_record',
      details: { issues: [{ path: 'kind' }] },
    });
    const noLocale = await on.imported({ format: 'json', kind: 'doc', files });
    expect(noLocale.records[0]?.reason?.details).toEqual({
      issues: [{ path: 'locale', message: 'a language is needed' }],
    });
    const many = `{"records": [${Array(300).fill('{}').join(',')}]}`;
    const tooMany = await on.call(editor, 'POST', '/import', {
      format: 'json',
      files: [
        { name: 'a.json', text: many },
        { name: 'b.json', text: many },
      ],
    });
    expect(tooMany.statusCode).toBe(400);
    expect(tooMany.json()).toMatchObject({ code: 'too_many_records', details: { max: 500 } });
  });
});

describe('import, round two', () => {
  const later = () => new Date(Date.now() + 86_400_000).toISOString();
  const schedule = async (itemId: string) => {
    const now = await read(itemId);
    const res = await on.call(editor, 'POST', `/records/${itemId}/schedule`, {
      versionId: now.draftVersionId,
      revision: now.revision,
      publishAt: later(),
    });
    expect(res.statusCode).toBe(200);
  };
  const one = (path: string, title: string) => ({
    format: 'json',
    kind: 'doc',
    locale: 'en',
    files: [{ name: 'r.json', text: JSON.stringify({ records: [{ path, title }] }) }],
  });

  it('says when an update cancels a schedule, and refuses one set after the dry run', async () => {
    const set = await make('doc', '/docs/scheduled');
    await schedule(set.itemId);
    const dry = await on.imported(one('/docs/scheduled', 'New'));
    expect(dry.records[0]).toMatchObject({ outcome: 'update', cancelsSchedule: true });
    const late = await make('doc', '/docs/scheduled-late');
    const before = await on.imported(one('/docs/scheduled-late', 'New'));
    expect(before.records[0]).toMatchObject({ outcome: 'update', cancelsSchedule: false });
    await schedule(late.itemId);
    const fingerprints = { 'r.json#0': before.records[0]?.fingerprint };
    const done = await on.imported({
      ...one('/docs/scheduled-late', 'New'),
      confirm: true,
      fingerprints,
    });
    expect(done.records[0]?.reason?.code).toBe('draft_changed');
    expect((await read(late.itemId)).status).toBe('scheduled');
  });

  it('refuses a second record that changes the same record', async () => {
    const moved = await make('doc', '/docs/move-a');
    await publish(moved);
    await edit(moved.itemId, { path: '/docs/move-b' });
    const files = ['/docs/move-a', '/docs/move-b'].map((path, i) => ({
      name: `${i}.md`,
      text: md(doc(path, 'Moved')),
    }));
    const dry = await on.imported({ format: 'markdown', kind: 'doc', locale: 'en', files });
    expect(dry.records.map((r) => r.reason?.code ?? r.outcome)).toEqual([
      'update',
      'duplicate_item',
    ]);
  });

  it('refuses an export larger than one import takes', async () => {
    const ctx = t.app.ctx({ actor: owner });
    const query = { format: 'json' as const, drafts: false };
    await expect(exportRecords(ctx, query, 500, 10)).rejects.toMatchObject({
      code: 'too_large',
      details: { max: 1_000_000 },
    });
  });

  it('audits what an import did before it failed part-way', async () => {
    const good = { path: '/docs/audit-ok', title: 'Fine' };
    const bad = { path: '/docs/audit-bad', title: 'Bad \u0000 text' };
    const file = (records: object[]) => [{ name: 'x.json', text: JSON.stringify({ records }) }];
    const base = { format: 'json', kind: 'doc', locale: 'en' };
    const dry = await on.imported({ ...base, files: file([good]) });
    const content = { ...bad, fields: {}, body: [] };
    const fingerprints = {
      'x.json#0': dry.records[0]?.fingerprint,
      'x.json#1': fingerprintOf(null, { kind: 'doc', locale: 'en', content: content as never }),
    };
    const res = await on.call(editor, 'POST', '/import', {
      ...base,
      files: file([good, bad]),
      confirm: true,
      fingerprints,
    });
    expect(res.statusCode).toBe(500);
    const lines = await t.app.orm.em.fork().find(AuditLog, { action: 'publish.import_records' });
    expect(lines.map((l) => [l.result, l.detail])).toContainEqual([
      'error',
      expect.objectContaining({ confirmed: true, create: 1, refused: 0 }),
    ]);
  });

  it('describes a dry run and a confirmed import apart, for whoever decides a machine’s call', async () => {
    const bound = routes.find((r) => r.route.name === 'import_records');
    const ctx = t.app.ctx({ actor: owner });
    const files = [
      { name: 'a.md', text: '' },
      { name: 'b.md', text: '' },
    ];
    const asked = (confirm: boolean) =>
      bound?.describe?.(
        { body: { format: 'markdown', files, confirm, fingerprints: {} } } as never,
        ctx,
      );
    expect(await asked(false)).toEqual({
      effects: ['Nothing is saved; shows what an import would do.'],
      undo: null,
    });
    expect((await asked(true))?.effects).toEqual([
      'Drafts are created or changed from 2 files; nothing is published.',
    ]);
  });
});
