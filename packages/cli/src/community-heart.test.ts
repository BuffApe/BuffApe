import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { letter, star } from './commands/community.ts';
import { heartOf, heartRoutes } from './commands/ui/heart-route.ts';
import type { UiRequest, UiRoute } from './commands/ui/routes.ts';
import { communityHome, repositoryUrl, signUp, surfaceOf } from './community-home.ts';
import { defaultState, readState, updateState } from './community-state.ts';

// The addresses come from the package, so no test names a product.
const cli = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  homepage: string;
  repository: { url: string };
};
const repository = cli.repository.url.replace(/^git\+/, '').replace(/\.git$/, '');

// A fake home on 127.0.0.1 (contract 2): it records each sign-up and answers 202, or `status`.
const posts: { path?: string; body: unknown }[] = [];
let status = 202;
let server: Server;
let site = '';
beforeAll(async () => {
  server = createServer((req, res) => {
    let text = '';
    req.on('data', (chunk) => {
      text += chunk;
    });
    req.on('end', () => {
      posts.push({ path: req.url, body: JSON.parse(text || '{}') });
      res.writeHead(status).end();
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

let home = '';
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ape-heart-'));
  posts.length = 0;
  status = 202;
  return () => rmSync(home, { recursive: true, force: true });
});
const env = () => ({ APE_COMMUNITY_URL: `${site}/` });
const quiet = { print: () => {} };

describe('the local state', () => {
  it("adds the dot's first win and the panel's opening, with defaults", () => {
    expect(defaultState()).toMatchObject({ firstWin: null, heartOpened: false });
    updateState((state) => {
      state.firstWin = '2026-12-12T00:00:00.000Z';
      state.heartOpened = true;
    }, home);
    expect(readState(home)).toMatchObject({
      firstWin: '2026-12-12T00:00:00.000Z',
      heartOpened: true,
    });
  });
});

describe("the project's home", () => {
  it('is the package homepage, overridden by APE_COMMUNITY_URL, and off when that is empty', () => {
    expect(communityHome({})).toBe(cli.homepage.replace(/\/+$/, ''));
    expect(communityHome({ APE_COMMUNITY_URL: 'http://127.0.0.1:9/' })).toBe('http://127.0.0.1:9');
    expect(communityHome({ APE_COMMUNITY_URL: '' })).toBeNull();
    expect(communityHome({ APE_COMMUNITY_URL: '  ' })).toBeNull();
  });

  it("reads the repository's web address and the surface", () => {
    expect(repositoryUrl()).toBe(repository);
    expect(surfaceOf({})).toBe('terminal');
    expect(surfaceOf({ APE_SURFACE: 'agent' })).toBe('agent');
  });
});

describe('the letter', () => {
  it('posts { email, source, locale } to <home>/api/letter and records the sign-up', async () => {
    expect(await signUp('a@example.test', 'studio', 'es', { env: env(), home })).toBe('sent');
    expect(posts).toEqual([
      { path: '/api/letter', body: { email: 'a@example.test', source: 'studio', locale: 'es' } },
    ]);
    expect(readState(home).letter).toBe('sent');
  });

  it('records nothing when the home is off or answers anything but 202', async () => {
    expect(
      await signUp('a@example.test', 'studio', 'en', { env: { APE_COMMUNITY_URL: '' }, home }),
    ).toBe('off');
    status = 500;
    expect(await signUp('a@example.test', 'studio', 'en', { env: env(), home })).toBe('failed');
    expect(
      await signUp('a@example.test', 'studio', 'en', {
        env: { APE_COMMUNITY_URL: 'http://127.0.0.1:9' },
        home,
      }),
    ).toBe('failed');
    expect(readState(home).letter).toBeNull();
  });

  it('`ape letter` sends from the terminal, or as an agent, and `no` records a decline', async () => {
    expect(await letter('b@example.test', { env: env(), home, ...quiet })).toBe(0);
    expect(
      await letter('c@example.test', { env: { ...env(), APE_SURFACE: 'agent' }, home, ...quiet }),
    ).toBe(0);
    expect(posts.map(({ body }) => (body as { source: string }).source)).toEqual([
      'terminal',
      'agent',
    ]);
    expect(await letter('no', { env: env(), home, ...quiet })).toBe(0);
    expect(readState(home).letter).toBe('declined');
  });

  it('`ape letter` refuses a non-email and says when nothing went out', async () => {
    const lines: string[] = [];
    const print = (line: string) => lines.push(line);
    expect(await letter('not-an-email', { env: env(), home, print })).toBe(1);
    expect(await letter('a@example.test', { env: { APE_COMMUNITY_URL: '' }, home, print })).toBe(1);
    status = 503;
    expect(await letter('a@example.test', { env: env(), home, print })).toBe(1);
    expect(posts).toHaveLength(1);
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('APE_COMMUNITY_URL');
  });

  it('`ape star` records done or no, and refuses anything else', () => {
    expect(star('maybe', { home, ...quiet })).toBe(1);
    expect(readState(home).star).toBeNull();
    expect(star('no', { home, ...quiet })).toBe(0);
    expect(readState(home).star).toBe('declined');
    expect(star('done', { home, ...quiet })).toBe(0);
    expect(readState(home).star).toBe('done');
  });
});

describe('the heart', () => {
  const route = (method: 'GET' | 'POST', options = { env: env(), home }) =>
    heartRoutes(process.cwd(), options).find((r) => r.method === method) as UiRoute;
  const ask = (r: UiRoute, request: Partial<UiRequest>) =>
    r.handle({ body: async () => ({}), ...request } as UiRequest);

  it('asks both lines, shows its dot after the first win until opened, and hides once both are done', () => {
    const state = defaultState();
    expect(heartOf(state, 'me@example.test', site)).toMatchObject({
      on: true,
      star: true,
      letter: true,
      dot: false,
      email: 'me@example.test',
    });
    state.firstWin = 'now';
    expect(heartOf(state, '', site).dot).toBe(true);
    state.heartOpened = true;
    expect(heartOf(state, '', site).dot).toBe(false);
    state.star = 'done';
    state.letter = 'declined';
    expect(heartOf(state, '', site).on).toBe(false);
    expect(heartOf(defaultState(), '', null).on).toBe(false);
  });

  it('records the win, the opening, the star and the sign-up in the state `ape` reads', async () => {
    const post = route('POST');
    const send = (body: unknown) => ask(post, { body: async () => body });
    expect((await send({ action: 'win' })).body).toMatchObject({ dot: true });
    expect((await send({ action: 'opened' })).body).toMatchObject({ dot: false });
    expect((await send({ action: 'star' })).body).toMatchObject({ star: false, letter: true });
    const signed = await send({ action: 'letter', email: 'd@example.test', locale: 'en' });
    expect(signed).toMatchObject({ status: 200, body: { on: false } });
    expect(posts[0]?.body).toEqual({ email: 'd@example.test', source: 'studio', locale: 'en' });
    expect(readState(home)).toMatchObject({ star: 'done', letter: 'sent', heartOpened: true });
  });

  it('never shows the dot once the panel was opened, even before the first win', async () => {
    const post = route('POST');
    const send = (body: unknown) => ask(post, { body: async () => body });
    expect((await send({ action: 'opened' })).body).toMatchObject({ dot: false });
    expect((await send({ action: 'win' })).body).toMatchObject({ dot: false });
    expect(readState(home)).toMatchObject({ heartOpened: true });
  });

  it('knows an answer given in the terminal', async () => {
    await letter('no', { env: env(), home, ...quiet });
    expect((await ask(route('GET'), {})).body).toMatchObject({
      on: true,
      letter: false,
      email: '',
    });
  });

  it('says a failed sign-up and records nothing', async () => {
    status = 500;
    const answer = await ask(route('POST'), {
      body: async () => ({ action: 'letter', email: 'e@example.test', locale: 'en' }),
    });
    expect(answer.status).toBe(502);
    expect(readState(home).letter).toBeNull();
  });

  it('is off when hosted or when APE_COMMUNITY_URL is empty, and its writes are refused', async () => {
    expect((await ask(route('GET'), { hosted: true })).body).toMatchObject({ on: false });
    const off = { env: { APE_COMMUNITY_URL: '' }, home };
    expect((await ask(route('GET', off), {})).body).toMatchObject({ on: false });
    expect((await ask(route('POST', off), { body: async () => ({ action: 'star' }) })).status).toBe(
      409,
    );
    expect((await ask(route('POST'), { hosted: true })).status).toBe(409);
    expect(readState(home).star).toBeNull();
  });

  it('is a settings write of the seat’s own person, from its own origin', () => {
    expect(route('POST')).toMatchObject({ right: 'settings', own: true, origin: true });
  });
});
