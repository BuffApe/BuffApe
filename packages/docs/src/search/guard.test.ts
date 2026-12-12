// @vitest-environment node
// What holds docs search back: 30 asks a minute per address across the three paths (429 with
// `Retry-After`, in the reader's words), and 4 searches at once per process (503, `Retry-After: 2`).
import type { TestApp } from '@buffcore/modules/testing';
import type { Ctx } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { liveDocs, sharingLiveDocs } from '../nav/source.ts';
import { block, createApp, liveDoc } from '../test-app.ts';
import { guarded, MAX_RUNNING, overLimit, refusalAnswer, SEARCH_LIMIT } from './guard.ts';

describe('the search limits', () => {
  let t: TestApp;
  const from = (url: string, remoteAddress: string) =>
    t.server.inject({ method: 'GET', url, remoteAddress });
  const request = (ip?: string) => ({
    method: 'GET' as const,
    path: '/docs/search.json',
    canonical: true,
    query: new URLSearchParams(),
    ...(ip ? { ip } : {}),
  });

  beforeAll(async () => {
    t = await createApp();
    await liveDoc(t, '/docs', [block('paragraph', { text: 'Start here.' })], { title: 'Guides' });
  });
  afterAll(() => t?.close());

  it('lets an address ask 30 times a minute across the paths, then answers 429', async () => {
    const ip = '203.0.113.9';
    // The window is the clock's minute: start well inside one.
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 10_000) await new Promise((r) => setTimeout(r, left + 50));
    for (let i = 0; i < SEARCH_LIMIT - 2; i++) {
      expect((await from('/docs/search.json?q=start', ip)).statusCode).toBe(200);
    }
    expect((await from('/docs/search.js', ip)).statusCode).toBe(200);
    expect((await from('/es/docs/search?q=start', ip)).statusCode).toBe(200);
    const json = await from('/docs/search.json?q=start&locale=es', ip);
    expect(json.statusCode).toBe(429);
    expect(Number(json.headers['retry-after'])).toBeGreaterThan(0);
    expect(json.headers['cache-control']).toBe('no-store');
    expect(json.json()).toMatchObject({ error: 'rate_limited', results: [] });
    expect(json.json().summary).toContain('Demasiadas búsquedas');
    const page = await from('/docs/search?q=start', ip);
    expect([page.statusCode, page.headers['content-type']]).toEqual([
      429,
      'text/html; charset=utf-8',
    ]);
    expect(page.body).toContain('<p role="alert">Too many searches from here.');
    expect(page.body).toContain('<meta name="robots" content="noindex">');
    const script = await from('/docs/search.js', ip);
    expect([script.statusCode, script.headers['content-type']]).toEqual([
      429,
      'text/plain; charset=utf-8',
    ]);
    // The counter always has its expiry.
    const window = Math.floor(Date.now() / 60_000);
    const ttl = await t.app.redis.pttl(`${t.app.keyPrefix}docs:search:${window}:${ip}`);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60_000);
    // Another address is its own.
    expect((await from('/docs/search.json?q=start', '203.0.113.10')).statusCode).toBe(200);
  });

  it('runs 4 searches at once in a process, then answers 503 with Retry-After 2', async () => {
    const ctx = t.app.ctx();
    const gates: (() => void)[] = [];
    const slow = () => new Promise<string>((done) => gates.push(() => done('ran')));
    const held = Array.from({ length: MAX_RUNNING }, () => guarded(request(), ctx, slow));
    await vi.waitFor(() => expect(gates).toHaveLength(MAX_RUNNING));
    expect(await guarded(request(), ctx, slow)).toEqual({
      status: 503,
      retryAfter: 2,
      message: 'docs.search.busy',
    });
    for (const open of gates) open();
    expect(await Promise.all(held)).toEqual(Array(MAX_RUNNING).fill('ran'));
    expect(await guarded(request(), ctx, async () => 'again')).toBe('again');
    const answer = refusalAnswer(
      { status: 503, retryAfter: 2, message: 'docs.search.busy' },
      'Busy <now>',
      'json',
      'en',
    );
    expect(answer).toMatchObject({ status: 503, headers: { 'retry-after': '2' } });
    expect(JSON.parse(answer.html)).toMatchObject({ error: 'busy', summary: 'Busy <now>' });
    const html = refusalAnswer(
      { status: 503, retryAfter: 2, message: 'docs.search.busy' },
      '<b>',
      'html',
      'ar',
    );
    expect(html.html).toContain('<html lang="ar" dir="auto">');
    expect(html.html).toContain('<p role="alert">&lt;b&gt;</p>');
  });

  it('lets a search through when there is no address or Redis fails, and says so', async () => {
    const ctx = t.app.ctx();
    expect(await overLimit(ctx, undefined)).toBeNull();
    const warn = vi.fn();
    const broken = {
      ...ctx,
      log: { ...ctx.log, warn },
      app: {
        ...ctx.app,
        redis: {
          eval: async () => {
            throw new Error('down');
          },
        },
      },
    } as unknown as Ctx;
    expect(await overLimit(broken, '198.51.100.1')).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('reads the live docs once for the results page, its menu and its search', async () => {
    const shared = sharingLiveDocs(t.app.ctx());
    const execute = vi.spyOn(shared.em, 'execute');
    const [first, again] = [await liveDocs(shared, 'en'), await liveDocs(shared, 'en')];
    expect(first).toBe(again);
    expect(execute).toHaveBeenCalledOnce();
  });
});
