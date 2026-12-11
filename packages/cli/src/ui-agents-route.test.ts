import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { join, resolve, sep } from 'node:path';
import { type AgentsFile, studioStateSchema } from '@buffcore/contracts/workbench';
import { afterEach, describe, expect, it } from 'vitest';
import { readAgentsFile, writeAgentsFile } from './commands/agents-file.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import type { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import type { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';

let root: string | undefined;
let server: Server | undefined;
afterEach(async () => {
  if (server) await new Promise<void>((done) => server?.close(() => done()));
  server = undefined;
  if (root) {
    if (!root.startsWith(`${resolve('.ape')}${sep}br28d-`))
      throw new Error('outside test directory');
    await rm(root, { recursive: true, force: true });
  }
  root = undefined;
});

async function fixture() {
  await mkdir(resolve('.ape'), { recursive: true });
  root = await mkdtemp(join(resolve('.ape'), 'br28d-'));
  const options = {
    product: 'Fixture',
    stack: { info: () => ({ state: 'stopped', app: '', api: '', admin: '' }) } as unknown as Stack,
    runner: { all: () => ({}) } as unknown as Runner,
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  server = createUiServer({
    ...options,
    token: 'local-token',
    script: async () => '',
    routes: studioRoutes(
      root,
      studioState(root, options, async () => []),
    ),
  });
  const port = await listenLocal(server, 8180);
  const call = (body?: unknown, token: string | null = 'local-token') =>
    fetch(`http://127.0.0.1:${port}/api/agents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { 'x-ape-token': token } : {}) },
      body: JSON.stringify(body),
    });
  return { root, call, url: `http://127.0.0.1:${port}` };
}

describe('POST /api/agents', () => {
  it('clears incompatible models when the page changes assignments or the default', async () => {
    const f = await fixture();
    const settings = {
      default: 'claude',
      work: { coding: 'claude', tests: 'claude', validation: 'codex' },
      model: {
        coding: 'claude-sonnet-5-5',
        tests: 'anthropic/claude-sonnet-5-5',
        fixes: 'sonnet',
        validation: 'gpt-6.1-sol',
        planning: 'custom-model',
      },
      effort: { coding: 'high' },
      level: 'guide',
    } as const;
    await writeAgentsFile(f.root, settings);
    expect((await f.call({ role: 'loop', agent: 'codex' })).status).toBe(202);
    expect((await readAgentsFile(f.root))?.model).toEqual({
      coding: 'claude-sonnet-5-5',
      tests: 'anthropic/claude-sonnet-5-5',
      validation: 'gpt-6.1-sol',
    });
    expect((await f.call({ role: 'coding', agent: 'codex' })).status).toBe(202);
    expect((await f.call({ role: 'tests', agent: null })).status).toBe(202);
    expect(await readAgentsFile(f.root)).toEqual({
      ...settings,
      default: 'codex',
      work: { coding: 'codex', validation: 'codex' },
      model: { validation: 'gpt-6.1-sol' },
    });
  }, 120_000);

  it('clears inherited aliases, unknown models and unsupported efforts on reassignment', async () => {
    const f = await fixture();
    const settings = {
      default: 'claude',
      work: { tests: 'claude', validation: 'claude' },
      level: 'guide',
      model: { coding: 'opusplan', tests: 'custom-tests', planning: 'custom-planning' },
      effort: { coding: 'max', tests: 'medium', validation: 'high', planning: 'high' },
    } as const;
    await writeAgentsFile(f.root, settings);
    const assignments = [
      { role: 'coding', agent: 'codex' },
      { role: 'tests', agent: 'codex' },
      { role: 'validation', agent: 'opencode' },
    ];
    const responses = await Promise.all(assignments.map((assignment) => f.call(assignment)));
    expect(responses.map(({ status }) => status)).toEqual([202, 202, 202]);
    expect(await readAgentsFile(f.root)).toEqual({
      ...settings,
      work: { coding: 'codex', tests: 'codex', validation: 'opencode' },
      model: { planning: 'custom-planning' },
      effort: { tests: 'medium', planning: 'high' },
    });

    const before = {
      default: 'claude',
      work: {},
      level: 'guide',
      model: { fixes: 'gpt-6.1-sol', validation: 'gpt-99-unlisted' },
    } as const;
    await writeAgentsFile(f.root, before);
    expect((await f.call({ role: 'loop', agent: 'codex' })).status).toBe(202);
    expect((await readAgentsFile(f.root))?.model).toEqual({ fixes: 'gpt-6.1-sol' });
  }, 120_000);

  it('replays an assignment without restoring cleared overrides or rewriting the file', async () => {
    const f = await fixture();
    const settings = {
      default: 'claude',
      work: { coding: 'claude' },
      model: { coding: 'custom-model', tests: 'provider/custom-tests' },
      effort: { coding: 'max', tests: 'high' },
      level: 'review',
    } as const;
    await writeAgentsFile(f.root, settings);
    const assignment = { role: 'coding', agent: 'codex' };
    const expected = {
      ...settings,
      work: { coding: 'codex' },
      model: { tests: 'provider/custom-tests' },
      effort: { tests: 'high' },
    };
    expect((await f.call(assignment)).status).toBe(202);
    expect(await readAgentsFile(f.root)).toEqual(expected);

    const path = join(f.root, 'plan', 'agents.md');
    const earlier = new Date('2020-01-01T00:00:00Z');
    await utimes(path, earlier, earlier);
    const { mtimeMs } = await stat(path);
    expect((await f.call(assignment)).status).toBe(202);
    expect(await readAgentsFile(f.root)).toEqual(expected);
    expect((await stat(path)).mtimeMs).toBe(mtimeMs);

    const edited = {
      ...expected,
      work: { coding: 'codex', tests: 'opencode' },
      model: { coding: 'provider/custom-codex' },
      effort: { coding: 'max' },
    } as const;
    await writeAgentsFile(f.root, edited);
    expect((await f.call(assignment)).status).toBe(202);
    expect(await readAgentsFile(f.root)).toEqual(edited);
  }, 120_000);

  it('creates the settings file and keeps its body on later edits', async () => {
    const f = await fixture();
    const settings = { default: 'claude', work: { validation: 'codex' }, level: 'guide' };
    expect((await f.call({ role: 'validation', agent: 'codex' })).status).toBe(202);
    expect(await readAgentsFile(f.root)).toEqual(settings);
    const path = join(f.root, 'plan', 'agents.md');
    const notes = '\n# Notes\nKeep these words exactly.\n';
    await writeFile(path, `${await readFile(path, 'utf8')}${notes}`);
    expect((await f.call({ role: 'loop', agent: 'codex' })).status).toBe(202);
    expect((await readFile(path, 'utf8')).endsWith(notes)).toBe(true);
    expect(await readAgentsFile(f.root)).toEqual({ ...settings, default: 'codex' });
  }, 120_000);

  it('adds and removes only an ACP agent, kept in added', async () => {
    const f = await fixture();
    const settings = { default: 'claude', work: { coding: 'codex' }, level: 'guide' } as const;
    await writeAgentsFile(f.root, settings);
    expect((await f.call({ role: 'added', agent: 'amp', on: true })).status).toBe(202);
    expect((await f.call({ role: 'added', agent: 'amp', on: true })).status).toBe(202);
    expect((await f.call({ role: 'added', agent: 'goose', on: true })).status).toBe(202);
    expect(await readAgentsFile(f.root)).toEqual({ ...settings, added: ['amp', 'goose'] });
    // The three direct agents are always listed, so they are never added.
    expect((await f.call({ role: 'added', agent: 'codex', on: true })).status).toBe(400);
    expect((await f.call({ role: 'added', agent: 'amp' })).status).toBe(400);
    expect((await f.call({ role: 'added', agent: 'goose', on: false })).status).toBe(202);
    expect((await f.call({ role: 'added', agent: 'amp', on: false })).status).toBe(202);
    expect(await readAgentsFile(f.root)).toEqual(settings);
  }, 120_000);

  it('puts the jobs a removed agent held back to the default, in the same save', async () => {
    const f = await fixture();
    const settings: AgentsFile = {
      default: 'claude',
      work: { coding: 'amp', tests: 'amp', validation: 'codex' },
      model: { coding: 'amp-model', validation: 'gpt-6.1-sol' },
      level: 'guide',
      added: ['amp'],
    };
    await writeAgentsFile(f.root, settings);
    expect((await f.call({ role: 'added', agent: 'amp', on: false })).status).toBe(202);
    const after = await readAgentsFile(f.root);
    expect(after?.added).toBeUndefined();
    expect(after?.work).toEqual({ validation: 'codex' });
    expect(after?.model?.validation).toBe('gpt-6.1-sol');
  }, 120_000);

  it('refuses to remove the agent that is the default', async () => {
    const f = await fixture();
    await writeAgentsFile(f.root, { default: 'claude', work: {}, level: 'guide' });
    expect((await f.call({ role: 'added', agent: 'amp', on: true })).status).toBe(202);
    expect((await f.call({ role: 'loop', agent: 'amp' })).status).toBe(202);
    const path = join(f.root, 'plan', 'agents.md');
    const kept = await readFile(path, 'utf8');
    const response = await f.call({ role: 'added', agent: 'amp', on: false });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'agent_is_default' });
    expect(await readFile(path, 'utf8')).toBe(kept);
  }, 120_000);

  it('refuses a job for an ACP agent that is not added, the loop included', async () => {
    const f = await fixture();
    const settings: AgentsFile = { default: 'claude', work: {}, level: 'guide', added: ['goose'] };
    await writeAgentsFile(f.root, settings);
    for (const role of ['coding', 'loop']) {
      const response = await f.call({ role, agent: 'amp' });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'agent_not_added' });
    }
    expect(await readAgentsFile(f.root)).toEqual(settings);
    expect((await f.call({ role: 'coding', agent: 'goose' })).status).toBe(202);
    expect((await f.call({ role: 'tests', agent: 'opencode' })).status).toBe(202);
    expect((await readAgentsFile(f.root))?.work).toEqual({ coding: 'goose', tests: 'opencode' });
  }, 120_000);

  it('requires this run token before writing and rejects malformed assignments', async () => {
    const f = await fixture();
    for (const token of [null, 'wrong'])
      expect((await f.call({ role: 'loop', agent: 'codex' }, token)).status).toBe(403);
    for (const body of [
      { role: 'other', agent: 'codex' },
      { role: 'coding', agent: 'other' },
      { role: 'loop', agent: null },
      { role: 'coding' },
      { role: 'coding', agent: 'codex', level: 'auto' },
      { default: 'claude', work: { coding: 'codex' }, level: 'guide' },
    ])
      expect((await f.call(body)).status).toBe(400);
    expect(await readAgentsFile(f.root)).toBeNull();
  }, 120_000);

  it('polls current chat summaries from the existing store without leaking messages or sessions', async () => {
    const f = await fixture();
    const store = new ChatStore(f.root);
    const chat = store.create({ page: 'brief', work: 'loop' }, 'claude');
    chat.messages.push({ from: 'you', text: 'Private notes', at: '2026-11-03T12:00:00.000Z' });
    chat.session = 'private-session';
    store.save(chat);
    const read = async () =>
      studioStateSchema.parse(
        await (
          await fetch(`${f.url}/api/studio`, { headers: { 'x-ape-token': 'local-token' } })
        ).json(),
      );
    expect((await read()).chats).toEqual([
      { id: chat.id, title: 'brief', page: 'brief', agent: 'claude', state: 'idle' },
    ]);
    chat.state = 'running';
    store.save(chat);
    expect((await read()).chats?.[0]?.state).toBe('running');
  });
});
