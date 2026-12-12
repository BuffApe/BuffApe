// Test-only: one product with publish, docs, the blog and site, in English and Spanish, and the
// words every fixture writes: markers a reader must never see (`zzleak…`, or `zzgate…` for a page
// outside its campaign dates) and live words a reader must see (`okseen…`), and a record's content
// in each kind, every text and picture from those words.

import { defineProduct } from '@buffcore/config';
import type { SavedBlock } from '@buffcore/contracts/content';
import { buffcoreModules } from '@buffcore/modules';
import { createProductTestApp, type TestApp } from '@buffcore/modules/testing';
import { BUFFCORE_VERSION } from '@buffcore/server';
import blog, { POST_KIND } from '../../../../blog/src/server.ts';
import docs, { DOC_KIND } from '../../../../docs/src/server.ts';
import site, { PAGE_KIND } from '../../../../site/src/server.ts';
import { MEDIA_UPLOAD_KIND } from '../../media/library.ts';
import publish from '../../server.ts';

const product = defineProduct({
  name: 'Lanternhill',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['uploads', 'mcp-server'],
  extensions: {
    publish: { package: '@buffcore/publish', reads: [], hosts: [], uploads: ['content_media'] },
    docs: { package: '@buffcore/docs', reads: [], hosts: [] },
    blog: { package: '@buffcore/blog', reads: ['contact'], hosts: [] },
    site: { package: '@buffcore/site', reads: [], hosts: [] },
  },
  root: 'site',
});

const keep = async (file: { bytes: Uint8Array; type: string }) => file;
const uploads = {
  kinds: {
    [MEDIA_UPLOAD_KIND]: {
      types: ['image/png'],
      maxMb: 1,
      keepDays: null,
      owner: 'product' as const,
      roles: ['writer', 'editor'],
      process: keep,
    },
  },
};

export const createLeakApp = (): Promise<TestApp> =>
  createProductTestApp({
    product,
    modules: [...buffcoreModules(product, { uploads }), publish, docs, blog, site],
  });

export const LOCALES = ['en', 'es'] as const;
export type Locale = (typeof LOCALES)[number];
export const KINDS = {
  doc: { kind: DOC_KIND, prefix: '/docs' },
  post: { kind: POST_KIND, prefix: '/blog' },
  page: { kind: PAGE_KIND, prefix: '' },
} as const;
export type Short = keyof typeof KINDS;
export type Hidden = 'draft' | 'sched' | 'newer' | 'down' | 'gone';

/** A field's word: `zzleakdocendrafttitle` (hidden), `zzgatepageessoontitle` (a campaign's). */
export type Words = (field: string) => string;
export const hiddenWords =
  (short: Short, locale: Locale, state: string): Words =>
  (field) =>
    `zzleak${short}${locale}${state}${field}`;
export const gateWords =
  (locale: Locale, state: string): Words =>
  (field) =>
    `zzgatepage${locale}${state}${field}`;
/** The live words a reader must see: `okseendocentitle`. */
export const shown =
  (short: Short, locale: Locale): Words =>
  (field) =>
    `okseen${short}${locale}${field}`;

/** The path as a reader asks for it: the language's prefix before the stored path. */
export const served = (locale: string, path: string) =>
  locale === 'en' ? path : `/${locale}${path}`;

const para = (text: string): SavedBlock => ({ type: 'paragraph', version: 1, settings: { text } });
const image = (uploadId: string, alt: string): SavedBlock => ({
  type: 'image',
  version: 1,
  settings: { uploadId, alt },
});

export interface Use {
  upload: string;
  author: string;
  campaign?: Record<string, string>;
  /** Its path, when not the words' own (the docs home at `/docs`). */
  path?: string;
  /** The record it translates. */
  source?: string;
}

/** A record's content in `short`'s kind, every text from `w`; every body holds `kumquat`. */
export function content(short: Short, w: Words, use: Use) {
  const path = use.path ?? `${KINDS[short].prefix}/${w('path')}`;
  const body = [para(`kumquat ${w('body')}`), image(use.upload, w('alt'))];
  const base = { title: w('title'), path, summary: w('summary') };
  if (short === 'doc') {
    const callout = {
      type: 'docs.callout',
      version: 1,
      settings: { tone: 'tip', text: w('callout') },
    };
    return { ...base, fields: { group: w('group'), order: 1 }, body: [...body, callout] };
  }
  if (short === 'post') {
    return {
      ...base,
      fields: { cover: use.upload, topics: [w('topic')], author: use.author },
      body,
    };
  }
  const hero = {
    type: 'site.hero',
    version: 1,
    settings: { title: w('hero'), text: w('lead'), image: use.upload, imageAlt: w('heroalt') },
  };
  return { ...base, fields: { menu: 'shown', ...use.campaign }, body: [hero, ...body] };
}
