// Test-only: every output a signed-out reader, a signed-in member, or the lowest staff role that
// reads it can get, each collected as parts (one a URL or a read). A new output is one entry in
// `OUTPUTS`: its name, how to collect its parts, the live words it must show (so an empty answer
// can't pass), and which parts show a marker once the drafts go live (the self-test's controls).

import { actAs, member, type TestApp } from '@buffcore/modules/testing';
import type { Actor } from '@buffcore/server';
import { testRedisKeys } from '@buffcore/server/testing';
import { recordPageHandler } from '../../render/page.ts';
import { sourcesOf } from '../../render/sources.ts';
import { LOCALES, type Short, served, shown } from './app.ts';
import type { Seeded } from './fixtures.ts';

/** One URL's or one read's answer: its status, where it leads and its body (never the URL). */
export interface Part {
  id: string;
  text: string;
}

export interface Output {
  name: string;
  /** False when the output may show a live campaign page before or after its dates (staff reads). */
  gates?: false;
  collect(c: Collector): Promise<Part[]>;
  /** Live words the output must show. */
  shows(seeded: Seeded): string[];
  /** Whether a part shows a marker once the drafts go live; without it, every part does. */
  reveals?(seeded: Seeded, id: string): boolean;
}

const live = (shorts: Short[], field: string) =>
  shorts.flatMap((short) => LOCALES.map((locale) => shown(short, locale)(field)));
const each = (paths: string[]) => LOCALES.flatMap((l) => paths.map((p) => served(l, p)));
const pick = (pattern: RegExp) => async (c: Collector) =>
  (await c.pages()).map(({ id, text }) => ({ id, text: (text.match(pattern) ?? []).join('\n') }));
const all = ['doc', 'post', 'page'] as Short[];

export const OUTPUTS: Output[] = [
  {
    name: 'pages',
    collect: (c) => c.pages(),
    shows: () => live(all, 'title'),
    reveals: (s, id) => s.reveal.pages.has(id),
  },
  { name: 'sitemap', collect: (c) => c.urls(['/sitemap.xml']), shows: () => live(all, 'path') },
  {
    name: 'search',
    collect: (c) =>
      c.urls([
        ...LOCALES.map((l) => `/docs/search.json?q=kumquat&locale=${l}`),
        ...each(['/docs/search?q=kumquat']),
      ]),
    shows: () => live(['doc'], 'title'),
  },
  {
    name: 'llms',
    collect: (c) => c.urls(each(['/llms.txt', '/llms-full.txt'])),
    shows: () => live(['doc'], 'body'),
  },
  {
    name: 'markdown',
    collect: (c) => c.urls(c.seeded.docPaths.map((p) => `${p}.md`)),
    shows: () => live(['doc'], 'callout'),
    reveals: (s, id) => s.reveal.docs.has(id.slice(0, -'.md'.length)),
  },
  {
    name: 'rss',
    collect: (c) => c.urls(each(['/blog/rss.xml'])),
    shows: () => live(['post'], 'title'),
  },
  {
    name: 'media',
    collect: (c) => c.media(),
    shows: (s) => [s.uploads.live],
    reveals: (_s, id) => id === 'hidden',
  },
  {
    name: 'content api',
    collect: (c) => c.contentReads(),
    shows: () => live(all, 'title'),
    reveals: (s, id) => s.reveal.keys.has(id),
  },
  {
    name: 'docs tools',
    collect: (c) => c.docsTools(),
    shows: () => live(['doc'], 'title'),
    reveals: (s, id) => id.startsWith('search') || s.reveal.docs.has(id.slice('read '.length)),
  },
  {
    name: 'export',
    // A campaign page stays live for staff (CT16): a writer's export marks it published.
    gates: false,
    collect: (c) => c.exported(),
    shows: () => live(all, 'summary'),
    reveals: (_s, id) => id === 'writer',
  },
  {
    name: 'menus',
    collect: (c) => c.menus(),
    shows: () => [...LOCALES.map((l) => `okseenmenu${l}`), ...live(['doc'], 'group')],
  },
  {
    name: 'share tags',
    collect: pick(/<meta [^>]*>|<link rel="canonical"[^>]*>/g),
    shows: () => live(all, 'summary'),
    reveals: (s, id) => s.reveal.records.has(id),
  },
  {
    // `hreflang` alternates and the language switcher: a page's translations.
    name: 'languages',
    collect: pick(/<link rel="alternate"[^>]*>|<a [^>]*hreflang[^>]*>/g),
    shows: () => live(all, 'path'),
    // The docs home keeps its path, `/docs`: only its text holds markers.
    reveals: (s, id) => s.reveal.records.has(id) && !/^(\/es)?\/docs$/.test(id),
  },
  {
    name: 'json-ld',
    collect: pick(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g),
    shows: () => live(['doc', 'post'], 'title'),
    reveals: (s, id) => s.reveal.structured.has(id),
  },
  // Last: what the outputs above left in the cache.
  { name: 'cache', collect: (c) => c.cache(), shows: () => live(all, 'title') },
];

/** Collects outputs from one app, as a signed-out reader, or as `writer` for staff reads. */
export class Collector {
  private kept: Promise<Part[]> | null = null;
  readonly t: TestApp;
  readonly seeded: Seeded;
  readonly writer: Actor;
  constructor(t: TestApp, seeded: Seeded, writer: Actor) {
    this.t = t;
    this.seeded = seeded;
    this.writer = writer;
  }

  /** A GET as `actor` (signed out without one), as a part named `id`. */
  async get(
    url: string,
    actor?: Actor,
    id = url,
    more: Record<string, string> = {},
  ): Promise<Part> {
    const headers = { ...(actor ? actAs(actor) : {}), ...more };
    const res = await this.t.server.inject({ method: 'GET', url, headers });
    return { id, text: `${res.statusCode} ${res.headers.location ?? ''}\n${res.body}` };
  }

  async urls(urls: string[], actor?: Actor): Promise<Part[]> {
    const out: Part[] = [];
    for (const url of urls) out.push(await this.get(url, actor));
    return out;
  }

  /** Every page: the sitemap's, the lists', and every record's path, live or not. */
  pages(): Promise<Part[]> {
    this.kept ??= this.readPages();
    return this.kept;
  }

  private async readPages(): Promise<Part[]> {
    const map = (await this.get('/sitemap.xml')).text;
    const fromMap = [...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      (m) => new URL(m[1] as string).pathname,
    );
    const { topics, authors } = this.seeded;
    const lists = each([
      '/docs',
      '/blog',
      ...topics.map((slug) => `/blog/topics/${slug}`),
      ...authors.map((handle) => `/blog/authors/${handle}`),
    ]);
    const out: Part[] = [];
    for (const path of new Set([...fromMap, ...lists, ...this.seeded.paths])) {
      out.push(isSite(path) ? await this.sitePage(path) : await this.get(path));
    }
    return out;
  }

  /** A site page, as its handler answers it: the page door doesn't route site paths yet. */
  private async sitePage(path: string): Promise<Part> {
    const request = { method: 'GET' as const, path, canonical: true, query: new URLSearchParams() };
    const answer = await recordPageHandler(request, this.t.app.ctx());
    if ('redirect' in answer) return { id: path, text: `${answer.status} ${answer.redirect}` };
    return { id: path, text: `${answer.status}\n${'html' in answer ? answer.html : ''}` };
  }

  /** Each upload's ID when `/media/<id>` serves it, named by its use. */
  async media(): Promise<Part[]> {
    const out: Part[] = [];
    for (const [use, id] of Object.entries(this.seeded.uploads)) {
      const res = await this.t.server.inject({ method: 'GET', url: `/media/${id}` });
      out.push({ id: use, text: `${res.statusCode === 200 ? id : 'none'} ${res.statusCode}` });
    }
    return out;
  }

  /** Content's own read of every record, as a signed-in member, in each language. */
  async contentReads(): Promise<Part[]> {
    const out: Part[] = [];
    for (const locale of LOCALES) {
      for (const key of new Set(this.seeded.contentKeys)) {
        const more = { 'accept-language': locale };
        out.push(await this.get(`/v1/content/${key}`, member, `${locale} ${key}`, more));
      }
    }
    return out;
  }

  /** `docs_search` and `docs_read_doc` for every doc path, as an MCP client for a writer. */
  async docsTools(): Promise<Part[]> {
    const actor: Actor = {
      ...this.writer,
      via: 'mcp',
      credentialId: '01940000-0000-7000-8000-00000000c11e',
    };
    const base = '/v1/admin/ext/docs';
    const out: Part[] = [];
    for (const l of LOCALES)
      out.push(await this.get(`${base}/search?q=kumquat&locale=${l}`, actor, `search ${l}`));
    for (const p of this.seeded.docPaths) {
      out.push(await this.get(`${base}/doc?path=${encodeURIComponent(p)}`, actor, `read ${p}`));
    }
    return out;
  }

  /**
   * Export as a writer, the lowest role it allows (CT6): the records it marks published. A writer
   * may read drafts, so those marked otherwise are staff text; signed out and a member get nothing.
   */
  async exported(): Promise<Part[]> {
    const url = '/v1/admin/ext/publish/export?format=json';
    const res = await this.t.server.inject({ method: 'GET', url, headers: actAs(this.writer) });
    const file = (res.json() as { files: { text: string }[] }).files[0]?.text ?? '{"records":[]}';
    const { records } = JSON.parse(file) as { records: { status: string }[] };
    const published = records.filter((r) => r.status === 'published');
    const someone = { kind: 'member' as const, id: this.writer.id, accountIds: [] };
    return [
      { id: 'writer', text: JSON.stringify(published) },
      await this.get(url, undefined, 'signed out'),
      await this.get(url, someone, 'member'),
    ];
  }

  /** The menus every layout draws, merged from every source, in each language. */
  async menus(): Promise<Part[]> {
    const out: Part[] = [];
    for (const locale of LOCALES) {
      for (const layout of ['docs', 'blog', 'site'] as const) {
        const menus = await sourcesOf(this.t.app).menus(this.t.app.ctx(), locale, layout);
        out.push({ id: `${locale} ${layout}`, text: JSON.stringify(menus) });
      }
    }
    return out;
  }

  /** Every kept answer in the product's Redis (pages, the sitemap, `llms.txt`, media facts). */
  async cache(): Promise<Part[]> {
    const { redis } = this.t.app;
    const out: string[] = [];
    for (const key of await testRedisKeys(redis, '*content:*')) {
      if ((await redis.type(key)) === 'string') out.push((await redis.get(key)) ?? '');
    }
    return [{ id: 'redis', text: out.join('\n') }];
  }
}

/** Site pages have no prefix: anything outside docs and the blog, in any language. */
function isSite(path: string): boolean {
  const bare = path.replace(/^\/es(?=\/|$)/, '') || '/';
  return !/^\/(docs|blog)(\/|$|\.md)/.test(bare);
}
