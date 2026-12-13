import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { usageReply } from '@buffcore/contracts/workbench';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { letter, star } from './commands/community.ts';
import { trackTools } from './commands/mcp-usage.ts';
import type { UiRequest, UiRoute } from './commands/ui/routes.ts';
import { usageRoutes } from './commands/ui/usage-route.ts';
import { usageAnswer, usageForget, usageLog, usageShow } from './commands/usage.ts';
import { readState, updateState } from './community-state.ts';
import {
  DAILY,
  flushUsage,
  offSwitches,
  projectId,
  resetUsageSender,
  setSurface,
  sharing,
  track,
} from './usage.ts';
import { resetId, settleInstall, setUsage } from './usage-actions.ts';
import { KEEP, readLog, writeLog } from './usage-log.ts';

// A fake home on 127.0.0.1 (contracts 3 and 4): it records each POST and answers `status`.
const posts: { path?: string; body: Record<string, unknown> }[] = [];
let status = 202;
/**
 * Runs as a POST arrives, before the answer: another `ape` acting while a batch is in flight. A
 * promise it returns holds the answer until it settles.
 */
let during: ((path?: string) => unknown) | undefined;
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
      void Promise.resolve(during?.(req.url)).then(() =>
        res.writeHead(status, { 'content-type': 'application/json' }).end('{}'),
      );
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

let home = '';
let root = '';
let clock = new Date('2026-12-12T10:00:00.000Z');
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ape-usage-'));
  root = mkdtempSync(join(tmpdir(), 'ape-usage-root-'));
  posts.length = 0;
  status = 202;
  during = undefined;
  clock = new Date('2026-12-12T10:00:00.000Z');
  return () => {
    rmSync(home, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  };
});
afterEach(() => {
  resetUsageSender();
  setSurface(undefined);
});

const env = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  APE_COMMUNITY_URL: site,
  ...extra,
});
const options = (extra: NodeJS.ProcessEnv = {}) => ({
  env: env(extra),
  home,
  root,
  now: () => clock,
});
const quiet = { print: () => {} };
const on = () => usageAnswer('on', { home, ...quiet });
const check = (o = options()) => track('check_finished', { kind: 'tests', ok: true }, o);
const usagePosts = () => posts.filter((post) => post.path === '/api/usage');

describe('consent', () => {
  it('sends nothing before an answer, and nothing after no', async () => {
    check();
    expect(await flushUsage(options())).toBe('off');
    usageAnswer('off', { home, ...quiet });
    check();
    expect(await flushUsage(options())).toBe('off');
    expect(readLog(home)).toEqual([]);
    expect(posts).toEqual([]);
  });

  it.each([
    ['DO_NOT_TRACK', { DO_NOT_TRACK: '1' }],
    ['APE_USAGE', { APE_USAGE: '0' }],
    ['CI', { CI: 'true' }],
    ['APE_COMMUNITY_URL', { APE_COMMUNITY_URL: '' }],
  ])('%s sends nothing, whatever the answer', async (name, extra) => {
    on();
    expect(offSwitches(env(extra))).toEqual([name]);
    expect(sharing(options(extra))).toBe(false);
    check(options(extra));
    expect(await flushUsage(options(extra))).toBe('off');
    expect(readLog(home).filter((entry) => entry.state === 'sent')).toEqual([]);
    expect(posts).toEqual([]);
  });

  it('turning off stops sending at once, with no approval', async () => {
    on();
    check();
    usageAnswer('off', { home, ...quiet });
    expect(await flushUsage(options())).toBe('off');
    expect(posts).toEqual([]);
  });

  it('off then on never sends what was recorded before off', async () => {
    on();
    check();
    usageAnswer('off', { home, ...quiet });
    on();
    expect(await flushUsage(options())).toBe('empty');
    expect(posts).toEqual([]);
    expect(readLog(home).map((entry) => entry.state)).toEqual(['dropped']);
  });

  it('what waits while an off switch is set is dropped, not sent once it is unset', async () => {
    on();
    check();
    expect(await flushUsage(options({ DO_NOT_TRACK: '1' }))).toBe('off');
    expect(await flushUsage(options())).toBe('empty');
    expect(posts).toEqual([]);
    expect(readLog(home).map((entry) => entry.state)).toEqual(['dropped']);
  });

  it('the commands that exist send nothing without an answer', async () => {
    const run = { ...options(), fetch: globalThis.fetch, ...quiet };
    star('done', run);
    await letter('no', run);
    usageShow(run);
    usageLog(run);
    settleInstall(null, run);
    resetId(run);
    expect(await flushUsage(run)).toBe('off');
    expect(readState(home).usage).toBeNull();
    expect(posts).toEqual([]);
  });
});

describe('the sender', () => {
  it('sends batches of at most 100 with the install, session, project and version, then logs them sent', async () => {
    writeFileSync(join(root, 'buffcore.config.ts'), '');
    on();
    for (let i = 0; i < 120; i++) check();
    track('mcp_tool_used', { tool: 'nope' as never, ok: true }, options());
    expect(readLog(home)).toHaveLength(120);
    expect(await flushUsage(options())).toBe('sent');
    const sent = usagePosts();
    expect(sent.map((post) => (post.body.events as unknown[]).length)).toEqual([100, 20]);
    const body = sent[0]?.body as Record<string, unknown>;
    expect(body.install).toEqual(readState(home).install);
    expect(body.project).toBe(projectId(root));
    expect(readFileSync(join(root, '.ape', 'usage-project'), 'utf8').trim()).toBe(body.project);
    expect(typeof body.session).toBe('string');
    expect(body.events).toContainEqual({
      name: 'check_finished',
      at: clock.toISOString(),
      props: { surface: 'terminal', kind: 'tests', ok: true },
    });
    expect(readLog(home).every((entry) => entry.state === 'sent')).toBe(true);
  });

  it('tells an agent from a person, and the studio from both', () => {
    on();
    check(options({ APE_SURFACE: 'agent' }));
    setSurface('studio');
    check();
    expect(readLog(home).map((entry) => entry.props.surface)).toEqual(['agent', 'studio']);
  });

  it('keeps a failed batch queued and drops it after a day', async () => {
    on();
    check();
    status = 500;
    expect(await flushUsage(options())).toBe('failed');
    expect(readLog(home)[0]?.state).toBe('queued');
    status = 202;
    clock = new Date(clock.getTime() + 25 * 60 * 60 * 1000);
    posts.length = 0;
    expect(await flushUsage(options())).toBe('empty');
    expect(posts).toEqual([]);
    expect(readLog(home)[0]?.state).toBe('dropped');
  });

  it("counts the day's share by when events were sent, not when they were made", async () => {
    on();
    for (let i = 0; i < DAILY; i++) check();
    status = 500;
    await flushUsage(options());
    status = 202;
    clock = new Date(clock.getTime() + 20 * 60 * 60 * 1000);
    expect(await flushUsage(options())).toBe('sent');
    expect(readLog(home)[0]?.sentAt).toBe(clock.toISOString());
    clock = new Date(clock.getTime() + 5 * 60 * 60 * 1000);
    check();
    posts.length = 0;
    expect(await flushUsage(options())).toBe('empty');
    expect(posts).toEqual([]);
    expect(readLog(home).at(-1)?.state).toBe('dropped');
  });

  it('slows down on 429', async () => {
    on();
    check();
    status = 429;
    expect(await flushUsage(options())).toBe('slow');
    status = 202;
    posts.length = 0;
    expect(await flushUsage(options())).toBe('slow');
    expect(posts).toEqual([]);
  });

  it('turning off between batches stops the next one', async () => {
    on();
    for (let i = 0; i < 120; i++) check();
    during = () => setUsage('off', home);
    expect(await flushUsage(options())).toBe('off');
    expect(usagePosts()).toHaveLength(1);
  });

  it('a batch the home took while off was written is logged sent, the rest dropped', async () => {
    on();
    // A millisecond apart, so each entry is told from the others.
    for (let i = 0; i < 120; i++) {
      clock = new Date(clock.getTime() + 1);
      check();
    }
    during = () => setUsage('off', home);
    await flushUsage(options());
    const states = readLog(home).map((entry) => entry.state);
    expect(states.filter((state) => state === 'sent')).toHaveLength(100);
    expect(states.filter((state) => state === 'dropped')).toHaveLength(20);
  });

  it('a reset during a flush stops it: no old event leaves under the new ID', async () => {
    on();
    for (let i = 0; i < 120; i++) check();
    during = () => resetId(options());
    await flushUsage(options());
    expect(usagePosts()).toHaveLength(1);
    expect(usagePosts()[0]?.body.install).not.toEqual(readState(home).install);
    expect(readLog(home).filter((entry) => entry.state === 'queued')).toEqual([]);
  });

  it("the home's first yes marks the ID as shared, and a reset clears it", async () => {
    on();
    check();
    expect(readState(home).sharedFrom).toBeNull();
    await flushUsage(options());
    expect(readState(home).sharedFrom).toBe(readState(home).install?.id);
    resetId(options());
    expect(readState(home).sharedFrom).toBeNull();
  });

  it('keeps only the last entries', () => {
    on();
    check();
    const [entry] = readLog(home);
    writeLog(
      Array.from({ length: KEEP + 5 }, () => entry as never),
      home,
    );
    expect(readLog(home)).toHaveLength(KEEP);
  });
});

describe('ape usage', () => {
  it('shows the answer, the switches and the log; on and off', () => {
    const lines: string[] = [];
    const print = (line: string) => lines.push(line);
    usageShow({ ...options({ DO_NOT_TRACK: '1' }), print });
    expect(lines[0]).toContain('ape usage on');
    expect(lines[1]).toContain('DO_NOT_TRACK');
    on();
    check();
    lines.length = 0;
    usageShow({ ...options(), print });
    expect(lines[1]).toContain('check_finished');
    lines.length = 0;
    usageLog({ home, json: true, print });
    expect(JSON.parse(lines[0] as string)).toHaveLength(1);
  });

  it('forget deletes what was sent at the home, drops what waits and makes a new ID', async () => {
    on();
    check();
    await flushUsage(options());
    const before = readState(home).install;
    check();
    expect(await usageForget({ ...options(), ...quiet })).toBe(0);
    const forget = posts.find((post) => post.path === '/api/usage/forget');
    expect(forget?.body).toEqual({ install: before });
    expect(readLog(home).map((entry) => entry.state)).toEqual(['dropped']);
    expect(readState(home).install?.id).not.toBe(before?.id);
    posts.length = 0;
    expect(await flushUsage(options())).toBe('empty');
    expect(posts).toEqual([]);
    status = 500;
    check();
    expect(await usageForget({ ...options(), ...quiet })).toBe(1);
    expect(readLog(home).map((entry) => entry.state)).toEqual(['dropped', 'queued']);
  });

  it('a forget marks the install before it asks: a flush meanwhile sends no further batch, and the held answer rotates the ID', async () => {
    on();
    for (let i = 0; i < 250; i++) {
      clock = new Date(clock.getTime() + 1);
      check();
    }
    let release = () => {};
    const held = new Promise<void>((done) => {
      release = done;
    });
    let forgetting: Promise<number> | undefined;
    during = (path) => {
      if (path === '/api/usage') forgetting ??= usageForget({ ...options(), ...quiet });
      if (path === '/api/usage/forget') return held;
    };
    expect(await flushUsage(options())).toBe('off');
    expect(usagePosts()).toHaveLength(1);
    const old = readState(home).install;
    expect(readState(home).forgetting).toEqual(old);
    expect(sharing(options())).toBe(false);
    check();
    expect(readLog(home)).toHaveLength(250);
    release();
    expect(await forgetting).toBe(0);
    expect(posts.find((post) => post.path === '/api/usage/forget')?.body).toEqual({ install: old });
    const state = readState(home);
    expect(state).toMatchObject({ forgetting: null, sharedFrom: null });
    expect(state.install?.id).not.toBe(old?.id);
    expect(new Set(readLog(home).map((entry) => entry.state))).toEqual(new Set(['dropped']));
  });

  it('a failed forget keeps the mark and the old ID; nothing is sent until a retry succeeds', async () => {
    on();
    check();
    await flushUsage(options());
    const old = readState(home).install;
    check();
    status = 500;
    const lines: string[] = [];
    const print = (line: string) => lines.push(line);
    expect(await usageForget({ ...options(), print })).toBe(1);
    expect(lines[0]).toContain('ape usage forget');
    expect(readState(home)).toMatchObject({ forgetting: old, install: old });
    expect(readLog(home).map((entry) => entry.state)).toEqual(['sent', 'queued']);
    posts.length = 0;
    usageAnswer('on', { home, print });
    expect(lines.at(-1)).toContain('ape usage forget');
    expect(await flushUsage(options())).toBe('off');
    expect(usagePosts()).toEqual([]);
    status = 202;
    expect(await usageForget({ ...options(), ...quiet })).toBe(0);
    expect(posts.find((post) => post.path === '/api/usage/forget')?.body).toEqual({ install: old });
    expect(readState(home).forgetting).toBeNull();
    expect(readState(home).install?.id).not.toBe(old?.id);
  });

  it('a malformed forget mark reads as none', () => {
    updateState((state) => {
      state.usage = 'on';
    }, home);
    const file = join(home, 'community.json');
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...saved, forgetting: { id: 3 } }));
    expect(readState(home).forgetting).toBeNull();
  });

  it('reset-id drops what waits, so nothing recorded under the old ID leaves under the new one', async () => {
    on();
    check();
    resetId(options());
    expect(readLog(home).map((entry) => entry.state)).toEqual(['dropped']);
    expect(await flushUsage(options())).toBe('empty');
    expect(posts).toEqual([]);
  });

  it('forget asks the home whenever the home took something under the ID, even with the log cleared and the answer off', async () => {
    on();
    check();
    await flushUsage(options());
    const install = readState(home).install;
    writeLog([], home);
    usageAnswer('off', { home, ...quiet });
    expect(await usageForget({ ...options(), ...quiet })).toBe(0);
    expect(posts.find((post) => post.path === '/api/usage/forget')?.body).toEqual({ install });
    expect(readState(home).sharedFrom).toBeNull();
  });

  it('forget asks the home nothing when nothing was ever sent under the ID', async () => {
    on();
    check();
    usageAnswer('off', { home, ...quiet });
    const before = resetId(options());
    const lines: string[] = [];
    expect(await usageForget({ ...options(), print: (line) => lines.push(line) })).toBe(0);
    expect(posts).toEqual([]);
    expect(readLog(home).map((entry) => entry.state)).toEqual(['dropped']);
    expect(readState(home).install?.id).not.toBe(before.id);
    expect(lines[0]).toContain('reset earlier');
  });
});

describe('the studio routes', () => {
  const route = (method: 'GET' | 'POST', path = '/api/usage') =>
    usageRoutes(options()).find((r) => r.method === method && r.path === path) as UiRoute;
  const ask = (r: UiRoute, request: Partial<UiRequest>) =>
    r.handle({ body: async () => ({}), ...request } as UiRequest);

  it('reads the answer and the log, records acts, and is off when hosted', async () => {
    expect((await ask(route('GET'), {})).body).toMatchObject({ answer: null, sharing: false });
    const turned = await ask(route('POST'), { body: async () => ({ action: 'on' }) });
    expect(turned.body).toMatchObject({ answer: 'on', sharing: true, off: [] });
    expect((await ask(route('POST'), { hosted: true } as never)).status).toBe(409);
    expect(route('POST').own).toBe(true);
  });

  it('settles the install ID by the rule and records the merge', async () => {
    on();
    const install = route('POST', '/api/usage/install');
    const first = await ask(install, { body: async () => null });
    const kept = (first.body as { install: { id: string; since: string } }).install;
    expect(first.body).toEqual({ install: readState(home).install, merged: false });
    const older = { id: '00000000-0000-4000-8000-000000000001', since: '2026-01-01T00:00:00.000Z' };
    const merged = await ask(install, { body: async () => older });
    expect(merged.body).toEqual({ install: older, merged: true });
    expect(readState(home).install).toEqual(older);
    expect(readLog(home).at(-1)).toMatchObject({
      name: 'install_merged',
      props: { surface: 'studio', from: kept.id },
    });
  });

  it("the log's entries hold exactly the contract's four fields", async () => {
    on();
    check();
    await flushUsage(options());
    const reply = (await ask(route('GET'), {})).body;
    expect(Object.keys((reply as { log: object[] }).log[0] as object).sort()).toEqual([
      'at',
      'name',
      'props',
      'state',
    ]);
    expect(usageReply.strict().parse(reply)).toBeTruthy();
  });

  it("reset and forget answer the new ID, and the page's older copy never brings the old one back", async () => {
    on();
    const install = route('POST', '/api/usage/install');
    const old = readState(home).install ?? resetId(options());
    clock = new Date('2026-12-12T11:00:00.000Z');
    for (const action of ['reset', 'forget'] as const) {
      const reply = await ask(route('POST'), { body: async () => ({ action }) });
      const fresh = readState(home).install;
      expect((reply.body as { install: unknown }).install).toEqual(fresh);
      expect(fresh?.id).not.toBe(old.id);
      const settled = await ask(install, { body: async () => old });
      expect(settled.body).toEqual({ install: fresh, merged: false });
      expect(readState(home).install).toEqual(fresh);
      expect(readLog(home).some((entry) => entry.name === 'install_merged')).toBe(false);
      clock = new Date('2026-12-12T12:00:00.000Z');
    }
  });

  it('a write from before a reset never brings the old ID back', () => {
    const old = resetId(options());
    clock = new Date('2026-12-12T11:00:00.000Z');
    const fresh = updateState((state) => {
      // Another `ape` reset while this one was changing an older read.
      resetId(options());
      state.install = old;
      state.letter = 'sent';
    }, home);
    expect(fresh.install?.id).not.toBe(old.id);
    expect(readState(home)).toMatchObject({ letter: 'sent', resetAt: clock.toISOString() });
    expect(readState(home).install?.id).not.toBe(old.id);
  });
});

describe('ape mcp', () => {
  it('records each tool by name with ok, as an agent; a failing tool as not ok', async () => {
    on();
    const kept: Record<string, () => Promise<unknown>> = {};
    const fake = {
      registerTool: (name: string, _config: unknown, handler: () => Promise<unknown>) => {
        kept[name] = handler;
      },
    };
    trackTools(fake as unknown as McpServer);
    const register = fake.registerTool as (...args: unknown[]) => void;
    register('search_docs', {}, async () => ({ content: [] }));
    register('db_query', {}, async () => ({ content: [], isError: true }));
    vi.stubEnv('APE_CONFIG_HOME', home);
    vi.stubEnv('APE_COMMUNITY_URL', site);
    for (const name of ['CI', 'DO_NOT_TRACK', 'APE_USAGE', 'APE_SURFACE']) vi.stubEnv(name, '');
    try {
      await kept.search_docs?.();
      await kept.db_query?.();
    } finally {
      vi.unstubAllEnvs();
    }
    expect(readLog(home).map((entry) => entry.props)).toEqual([
      { surface: 'agent', tool: 'search_docs', ok: true },
      { surface: 'agent', tool: 'db_query', ok: false },
    ]);
  });
});
