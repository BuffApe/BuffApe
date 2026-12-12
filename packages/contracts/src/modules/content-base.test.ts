import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  CONTENT_ACTIONS,
  type ContentActionName,
  defaultContentDial,
  ExportRecordsQuery,
  FrameMenu,
  ImportRecordsBody,
  ListMediaQuery,
  Navigation,
  navHref,
  normalizePath,
  pathAllowed,
  purgeTags,
  RecordContent,
  RenderInput,
  Resolution,
  recordSchema,
  TransferRecord,
  UpdateNavigationBody,
} from './content.ts';

const record = { title: 'Install', path: '/docs/install', fields: {}, body: [] };

describe('records', () => {
  it('normalizes what a visitor types to the canonical path', () => {
    expect(normalizePath('/Docs//Install/?ref=x#top')).toBe('/docs/install');
    expect(normalizePath('')).toBe('/');
    expect(normalizePath('pricing')).toBe('/pricing');
    expect(normalizePath('///')).toBe('/');
    expect(normalizePath('/?q=1')).toBe('/');
    expect(normalizePath('/Pricing#plans?x')).toBe('/pricing');
  });

  it('keeps reserved and malformed paths from records', () => {
    expect(pathAllowed('/docs/install')).toBe(true);
    expect(pathAllowed('/admin/users')).toBe(false);
    expect(pathAllowed('/llms.txt')).toBe(false);
    expect(pathAllowed('/media/x')).toBe(false);
    expect(pathAllowed('/sitemaps')).toBe(false);
    expect(pathAllowed('/mediakit')).toBe(true);
    expect(pathAllowed('/docs/')).toBe(false);
    expect(pathAllowed('/a.b')).toBe(false);
  });

  it("checks a kind's fields, added fields included, and its path prefix", () => {
    const doc = { fields: { group: z.string().optional() }, pathPrefix: '/docs' };
    const added = [{ kind: 'doc', fields: { reading_time: z.number().int().optional() } }];
    const schema = recordSchema(doc, added);
    expect(schema.safeParse({ ...record, fields: { reading_time: 4 } }).success).toBe(true);
    expect(schema.safeParse({ ...record, fields: { reading_time: 'x' } }).success).toBe(false);
    expect(schema.safeParse({ ...record, fields: { unknown: 1 } }).success).toBe(false);
    expect(schema.safeParse({ ...record, path: '/blog/install' }).success).toBe(false);
    expect(RecordContent.safeParse(record).success).toBe(true);
  });

  it('lets a kind without a prefix take any free path', () => {
    const page = recordSchema({ fields: {} });
    expect(page.safeParse({ ...record, path: '/pricing' }).success).toBe(true);
    expect(page.safeParse({ ...record, path: '/Pricing' }).success).toBe(false);
  });
});

describe('render and cache', () => {
  it('purges a moved record at both paths and its kind', () => {
    expect(
      purgeTags({ change: 'published', kind: 'doc', locale: 'en', paths: ['/docs/a', '/docs/b'] }),
    ).toEqual(['path:en:/docs/a', 'path:en:/docs/b', 'kind:en:doc']);
    expect(purgeTags({ change: 'navigation' })).toEqual(['navigation']);
  });

  it('purges every locale when a change names none, and only the kind when it names no paths', () => {
    expect(purgeTags({ change: 'deleted', kind: 'doc' })).toEqual(['kind:*:doc']);
    expect(purgeTags({ change: 'redirects', paths: ['/old'] })).toEqual(['path:*:/old']);
  });

  it('keeps menus flat, each link to one safe target, 50 at most', () => {
    const ok = (links: unknown[]) => Navigation.safeParse({ links }).success;
    const id = '01900000-0000-7000-8000-000000000001';
    expect(
      ok([
        { label: 'Docs', href: 'https://example.com/docs' },
        { label: 'Home', itemId: id },
      ]),
    ).toBe(true);
    expect(
      ok([{ label: 'Docs', href: '/docs', children: [{ label: 'Install', href: '/i' }] }]),
    ).toBe(false);
    expect(ok([{ label: 'Docs' }])).toBe(false);
    expect(ok([{ label: 'Docs', href: '/docs', itemId: id }])).toBe(false);
    for (const href of [
      'javascript:alert(1)',
      '//evil.example',
      'https://a:b@x.example',
      'https://a@x.example',
      'ftp://x.example',
      '/a b',
      'docs',
    ])
      expect(ok([{ label: 'X', href }]), href).toBe(false);
    for (const label of ['a\u0000b', 'tab\there', 'del\u007f'])
      expect(ok([{ label, href: '/a' }]), label).toBe(false);
    expect(ok(Array.from({ length: 51 }, () => ({ label: 'X', href: '/a' })))).toBe(false);
    expect(navHref('http://x.example/a?b#c')).toBe(true);
    expect(
      UpdateNavigationBody.safeParse({
        key: 'aside',
        locale: 'en',
        revision: null,
        navigation: { links: [] },
      }).success,
    ).toBe(false);
    expect(
      UpdateNavigationBody.safeParse({
        key: 'top',
        locale: 'en',
        revision: null,
        navigation: { links: [] },
      }).success,
    ).toBe(true);
  });

  it('gives the frame menus resolved for the reader, a generated one nested', () => {
    const docs = {
      links: [
        { label: 'Guides', children: [{ label: 'Start', href: '/es/docs/start', locale: 'en' }] },
      ],
    };
    expect(FrameMenu.safeParse(docs).success).toBe(true);
    expect(
      FrameMenu.safeParse({ links: [{ label: 'X', children: [{ href: '/a' }] }] }).success,
    ).toBe(false);
  });

  it('lets the top menu carry a banner, its link optional', () => {
    const top = {
      links: [],
      banner: { text: 'Version 2 is out.', link: { label: 'Read', href: '/blog/v2' } },
    };
    expect(Navigation.safeParse(top).success).toBe(true);
    expect(Navigation.safeParse({ links: [], banner: { text: 'Plain' } }).success).toBe(true);
    expect(Navigation.safeParse({ links: [], banner: { text: '' } }).success).toBe(false);
    expect(Navigation.safeParse({ links: [], banner: { text: 'a\u0000' } }).success).toBe(false);
    const evil = { text: 'Hi', link: { label: 'Go', href: 'javascript:x' } };
    expect(Navigation.safeParse({ links: [], banner: evil }).success).toBe(false);
  });

  it('takes a page in the asked language, the default language in place, or the not-found frame', () => {
    const frame = { layout: 'docs', navigation: {}, places: {}, alternates: [], preview: false };
    const page = {
      itemId: '01900000-0000-7000-8000-000000000001',
      kind: 'doc',
      locale: 'en',
      path: '/docs/install',
      versionNo: 1,
      title: 'Install',
      summary: null,
      fields: {},
      body: [],
      publishedAt: null,
    };
    const inPlace = {
      ...frame,
      record: page,
      locale: 'es',
      status: 200,
      canonical: '/docs/install',
    };
    expect(RenderInput.safeParse(inPlace).success).toBe(true);
    const missing = { ...frame, record: null, locale: 'es', status: 404, canonical: '/es/docs/x' };
    expect(RenderInput.safeParse(missing).success).toBe(true);
    expect(RenderInput.safeParse({ ...missing, status: 500 }).success).toBe(false);
  });

  it('resolves to a page, a redirect or nothing', () => {
    expect(Resolution.safeParse({ type: 'redirect', to: '/new', status: 301 }).success).toBe(true);
    expect(Resolution.safeParse({ type: 'redirect', to: '/new', status: 307 }).success).toBe(false);
  });
});

describe('actions', () => {
  const names = Object.keys(CONTENT_ACTIONS) as ContentActionName[];

  it('gives writes a dial by risk and reads none', () => {
    expect(defaultContentDial('create_record')).toBe('ask_first');
    expect(defaultContentDial('publish_record')).toBe('draft');
    expect(defaultContentDial('request_publish')).toBe('ask_first');
    expect(defaultContentDial('list_records')).toBeNull();
    expect(defaultContentDial('list_requests')).toBeNull();
  });

  it('lets writers draft, editors publish, and only an owner delete', () => {
    const roles = (n: ContentActionName): readonly string[] => CONTENT_ACTIONS[n].roles;
    expect(names.filter((n) => roles(n).includes('writer'))).toEqual([
      'list_records',
      'get_record',
      'export_records',
      'create_record',
      'update_record',
      'upload_media',
      'request_publish',
      'list_versions',
      'get_version',
      'restore_version',
      'list_media',
      'set_media_alt',
    ]);
    expect(roles('remove_media')).toEqual(['editor', 'owner']);
    expect(roles('set_share_image')).toEqual(['editor', 'owner']);
    expect(defaultContentDial('set_share_image')).toBe('ask_first');
    expect(defaultContentDial('update_redirects')).toBe('draft');
    expect(defaultContentDial('update_navigation')).toBe('draft');
    expect(roles('import_records')).toEqual(['editor', 'owner']);
    expect(defaultContentDial('restore_version')).toBe('ask_first');
    expect(defaultContentDial('remove_media')).toBe('draft');
    expect(roles('publish_record')).toEqual(['editor', 'owner']);
    expect(roles('list_requests')).toEqual(['editor', 'owner']);
    expect(roles('delete_record')).toEqual(['owner']);
    expect(names.filter((n) => !CONTENT_ACTIONS[n].mcp)).toEqual(['delete_record']);
  });
});

it('reads query booleans as the query string writes them', () => {
  expect(ListMediaQuery.parse({ missingAlt: 'true' }).missingAlt).toBe(true);
  expect(ListMediaQuery.parse({}).missingAlt).toBe(false);
  expect(ExportRecordsQuery.parse({ format: 'json', drafts: 'false' }).drafts).toBe(false);
  expect(ListMediaQuery.safeParse({ missingAlt: 'maybe' }).success).toBe(false);
});

describe('import and export', () => {
  const file = (name: string, text = 'x') => ({ name, text });

  it('takes files under the caps, each name once, as a dry run unless confirmed', () => {
    const body = ImportRecordsBody.parse({ format: 'markdown', files: [file('a.md')] });
    expect(body).toMatchObject({ confirm: false, fingerprints: {} });
    const twice = ImportRecordsBody.safeParse({
      format: 'json',
      files: [file('a.json'), file('a.json')],
    });
    expect(twice.success).toBe(false);
    const big = 'x'.repeat(600_000);
    const tooMuch = ImportRecordsBody.safeParse({
      format: 'json',
      files: [file('a.json', big), file('b.json', big)],
    });
    expect(tooMuch.error?.issues[0]?.message).toBe('at most 1,000,000 characters in all');
  });

  it('keeps a record’s fields as given, whatever their names, and refuses fields that aren’t a map', () => {
    const fields = JSON.parse('{"__proto__": 1, "constructor": 2}');
    const record = { path: '/a', title: 'A' };
    expect(TransferRecord.parse({ ...record, fields }).fields).toBe(fields);
    expect(TransferRecord.parse(record).fields).toEqual({});
    expect(TransferRecord.safeParse({ ...record, fields: [] }).success).toBe(false);
    expect(TransferRecord.safeParse({ ...record, fields: null }).success).toBe(false);
  });
});
