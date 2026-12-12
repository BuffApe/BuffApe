// @vitest-environment node
// The read-only docs tools, on Postgres: offered to a signed-in MCP client as `docs_search` and
// `docs_read_doc`; a search finds published text only and a read gives a live doc's Markdown
// (another language's, the default one's in place, a moved doc's new path); a draft, a scheduled
// doc, a doc taken down and a newer draft never answer; content's roles only; CT24's limit holds.

import { actAs, member, type TestApp } from '@buffcore/modules/testing';
import { publishRecord, scheduleRecord, unpublishRecord, updateRecord } from '@buffcore/publish';
import type { Actor } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEARCH_LIMIT } from '../search/guard.ts';
import { block, createApp, liveDoc, owner, saveDoc } from '../test-app.ts';

const para = (text: string) => block('paragraph', { text });
const CLIENT = '01900000-0000-7000-8000-00000000c11e';
const viaMcp = (actor: Actor): Actor => ({ ...actor, via: 'mcp', credentialId: CLIENT });

describe('the docs tools', () => {
  let t: TestApp;
  const ctx = () => t.app.ctx({ actor: owner });
  const call = (url: string, actor: Actor = viaMcp(owner)) =>
    t.server.inject({ method: 'GET', url: `/v1/admin/ext/docs${url}`, headers: actAs(actor) });
  const search = async (q: string, locale = '') =>
    (await call(`/search?q=${encodeURIComponent(q)}${locale ? `&locale=${locale}` : ''}`)).json();
  const read = (path: string, locale = '') =>
    call(`/doc?path=${encodeURIComponent(path)}${locale ? `&locale=${locale}` : ''}`);

  beforeAll(async () => {
    t = await createApp(['mcp-server']);
    const install = await liveDoc(t, '/docs/install', [para('Fetch the quokka binary.')], {
      title: 'Install the CLI',
    });
    const hooks = await liveDoc(t, '/docs/webhooks', [para('Hooks.')], { title: 'Webhooks' });
    await liveDoc(t, '/docs/webhooks', [para('Un gancho avisa.')], {
      title: 'Webhooks ES',
      locale: 'es',
      sourceItemId: hooks,
    });
    const old = await liveDoc(t, '/docs/old', [para('Moved here.')], { title: 'Moved' });
    const moved = await updateRecord(ctx(), old, {
      content: { path: '/docs/new' },
      baseVersionId: null,
      revision: null,
    });
    await publishRecord(ctx(), old, {
      versionId: moved.versionId,
      revision: moved.revision as string,
    });
    await saveDoc(t, '/docs/draft', [para('A secretdraft page.')]);
    const later = await saveDoc(t, '/docs/later', [para('A scheduledword page.')]);
    await scheduleRecord(ctx(), later.itemId, {
      versionId: later.versionId,
      revision: later.revision as string,
      publishAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const gone = await liveDoc(t, '/docs/gone', [para('A takendown page.')]);
    await unpublishRecord(ctx(), gone);
    await updateRecord(ctx(), install, {
      content: { body: [para('An unreleasedword in the next draft.')] },
      baseVersionId: null,
      revision: null,
    });
  });
  afterAll(() => t?.close());

  it('offers both tools to a signed-in MCP client, read-only', async () => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/mcp',
      headers: { ...actAs(viaMcp(owner)), accept: 'application/json, text/event-stream' },
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    const tools = res.json().result.tools as { name: string; annotations: object }[];
    const ours = tools.filter((tool) => tool.name.startsWith('docs_'));
    expect(ours.map((tool) => tool.name).sort()).toEqual(['docs_read_doc', 'docs_search']);
    for (const tool of ours) expect(tool.annotations).toEqual({ readOnlyHint: true });
  });

  it('searches published text only, as text', async () => {
    expect(await search('quokka')).toEqual({
      locale: 'en',
      results: [
        {
          title: 'Install the CLI',
          path: '/docs/install',
          locale: 'en',
          section: 'Docs',
          group: null,
          snippet: 'Fetch the quokka binary.',
        },
      ],
    });
    for (const word of ['secretdraft', 'scheduledword', 'takendown', 'unreleasedword']) {
      expect((await search(word)).results, word).toEqual([]);
    }
    expect((await search('gancho', 'es')).results[0]).toMatchObject({ title: 'Webhooks ES' });
    expect((await search('quokka', 'xx')).locale).toBe('en');
  });

  it('reads a live doc as Markdown, never its draft', async () => {
    const res = await read('/docs/install');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      path: '/docs/install',
      locale: 'en',
      title: 'Install the CLI',
      markdown: '# Install the CLI\n\nFetch the quokka binary.\n',
    });
    expect((await read('/docs/install.md')).json().title).toBe('Install the CLI');
    expect((await read('/docs/webhooks', 'es')).json()).toMatchObject({
      path: '/es/docs/webhooks',
      locale: 'es',
      title: 'Webhooks ES',
    });
    expect((await read('/docs/install', 'es')).json()).toMatchObject({
      path: '/es/docs/install',
      locale: 'en',
    });
    expect((await read('/docs/old')).json()).toMatchObject({ path: '/docs/new', title: 'Moved' });
    for (const path of ['/docs/draft', '/docs/later', '/docs/gone', '/pricing', '/docsx']) {
      expect((await read(path)).statusCode, path).toBe(404);
    }
  });

  it('reads the paths a search answers, in their language (Spanish)', async () => {
    const [hit] = (await search('gancho', 'es')).results;
    expect(hit.path).toBe('/es/docs/webhooks');
    expect((await read(hit.path)).json()).toMatchObject({
      path: '/es/docs/webhooks',
      locale: 'es',
      title: 'Webhooks ES',
      markdown: '# Webhooks ES\n\nUn gancho avisa.\n',
    });
    // A Spanish path for a doc Spanish lacks: the English one, at its Spanish path.
    const [fallback] = (await search('quokka', 'es')).results;
    expect((await read(`${fallback.path}.md`)).json()).toMatchObject({
      path: '/es/docs/install',
      locale: 'en',
    });
    // The path's language wins over the one asked.
    expect((await read('/es/docs/webhooks', 'en')).json().locale).toBe('es');
  });

  it('is for content’s roles: writer, editor and Owner; no other operator or member', async () => {
    const operator = (roles: string[]): Actor => ({ kind: 'operator', id: owner.id, roles });
    for (const roles of [['writer'], ['editor'], ['owner']]) {
      expect((await call('/search?q=quokka', viaMcp(operator(roles)))).statusCode, roles[0]).toBe(
        200,
      );
      expect((await call('/doc?path=/docs/install', operator(roles))).statusCode).toBe(200);
    }
    expect((await call('/search?q=quokka', viaMcp(operator([])))).statusCode).toBe(403);
    expect((await call('/doc?path=/docs/install', operator(['support']))).statusCode).toBe(403);
    expect((await call('/search?q=quokka', member)).statusCode).toBe(403);
    expect((await call('/doc?path=/docs/install', member)).statusCode).toBe(403);
  });

  it('holds a caller to CT24’s limit across both tools, with a retry hint', async () => {
    const other: Actor = { ...owner, id: '01900000-0000-7000-8000-0000000000f1' };
    let last = 0;
    for (let i = 0; i < SEARCH_LIMIT; i++) {
      last = (await call(i % 2 ? '/search?q=quokka' : '/doc?path=/docs/install', other)).statusCode;
    }
    expect(last).toBe(200);
    for (const url of ['/search?q=quokka', '/doc?path=/docs/install']) {
      const refused = await call(url, other);
      expect(refused.statusCode).toBe(429);
      expect(refused.json()).toMatchObject({
        code: 'rate_limited',
        message: 'Too many requests. Wait a minute and try again.',
        details: { retryAfter: expect.any(Number) },
      });
    }
  });
});
