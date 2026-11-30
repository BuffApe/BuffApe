import './test/without-studio-lock.ts';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { agentCheckRoute } from './commands/ui/agent-check-route.ts';
import { agentDiscovery } from './commands/ui/agent-discovery.ts';
import { findAgents } from './commands/ui/chat/find.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import type { Runner } from './commands/ui/runner.ts';
import type { Stack } from './commands/ui/stack.ts';
import { studioState } from './commands/ui/studio-state.ts';

vi.mock('./commands/ui/chat/find.ts', () => ({ findAgents: vi.fn() }));
const detect = vi.mocked(findAgents);
const request = (body: unknown = {}) => ({ body: async () => body }) as UiRequest;

describe('explicit agent availability recheck', () => {
  it('replaces the studio cache with fresh probe facts without writing saved choices', async () => {
    const root = 'fixture-recheck';
    detect.mockResolvedValueOnce([{ id: 'codex', state: 'missing' }]);
    await expect(agentDiscovery(root)).resolves.toEqual([{ id: 'codex', state: 'missing' }]);
    detect.mockResolvedValueOnce([{ id: 'codex', state: 'setup' }]);
    const route = agentCheckRoute(root);
    expect(route).toMatchObject({
      method: 'POST',
      path: '/api/agents/check',
      right: 'read:agents',
    });
    await expect(route.handle(request())).resolves.toEqual({
      status: 200,
      body: { found: [{ id: 'codex', state: 'setup' }] },
    });
    await expect(agentDiscovery(root)).resolves.toEqual([{ id: 'codex', state: 'setup' }]);
    expect(detect).toHaveBeenLastCalledWith(undefined, root);
  });

  it('rejects setup and credential inputs before any probe and permits retry after failure', async () => {
    const root = 'fixture-retry';
    const route = agentCheckRoute(root);
    detect.mockClear();
    await expect(route.handle(request({ elevate: true, credential: 'fixture' }))).rejects.toThrow();
    expect(detect).not.toHaveBeenCalled();
    detect.mockRejectedValueOnce(new Error('fixture probe failed'));
    await expect(route.handle(request())).rejects.toThrow('fixture probe failed');
    detect.mockResolvedValueOnce([{ id: 'codex', state: 'ready' }]);
    await expect(route.handle(request())).resolves.toEqual({
      status: 200,
      body: { found: [{ id: 'codex', state: 'ready' }] },
    });
  });
});

describe('one probe set per studio at a time', () => {
  it('publishes the fresh availability checked when choosing an agent for a chat', async () => {
    await mkdir(resolve('.ape'), { recursive: true });
    const root = await mkdtemp(join(resolve('.ape'), 'agent-use-'));
    const chat = new ChatEngine(root, { environment: { PATH: '' } });
    try {
      detect.mockResolvedValueOnce([{ id: 'codex', state: 'missing' }]);
      await expect(agentDiscovery(root)).resolves.toEqual([{ id: 'codex', state: 'missing' }]);
      detect.mockResolvedValueOnce([{ id: 'codex', state: 'ready' }]);
      await chat.create({ page: 'agents', work: 'loop' });
      await expect(agentDiscovery(root)).resolves.toEqual([{ id: 'codex', state: 'ready' }]);
    } finally {
      await chat.shutdown();
      await rm(root, { recursive: true, force: true });
    }
  }, 120_000);

  it('shares the running probe between concurrent rechecks and starts the next only after it settles', async () => {
    const root = 'fixture-concurrent';
    detect.mockClear();
    let finish: (found: { id: 'codex'; state: 'ready' }[]) => void = () => {};
    detect.mockImplementationOnce(
      () =>
        new Promise((resolveProbe) => {
          finish = resolveProbe;
        }),
    );
    const route = agentCheckRoute(root);
    const calls = Array.from({ length: 20 }, () => route.handle(request()));
    await new Promise((later) => setTimeout(later, 20));
    expect(detect).toHaveBeenCalledTimes(1);
    finish([{ id: 'codex', state: 'ready' }]);
    for (const reply of await Promise.all(calls))
      expect(reply).toEqual({ status: 200, body: { found: [{ id: 'codex', state: 'ready' }] } });
    expect(detect).toHaveBeenCalledTimes(1);
    detect.mockResolvedValueOnce([{ id: 'codex', state: 'missing' }]);
    await route.handle(request());
    expect(detect).toHaveBeenCalledTimes(2);
  });

  it('keeps the last good result when a recheck fails and does not poison the next call', async () => {
    const root = 'fixture-keep';
    detect.mockResolvedValueOnce([{ id: 'codex', state: 'ready' }]);
    await agentDiscovery(root);
    detect.mockRejectedValueOnce(new Error('fixture probe failed'));
    await expect(agentDiscovery(root, true)).rejects.toThrow('fixture probe failed');
    detect.mockClear();
    await expect(agentDiscovery(root)).resolves.toEqual([{ id: 'codex', state: 'ready' }]);
    expect(detect).not.toHaveBeenCalled();
    detect.mockResolvedValueOnce([{ id: 'codex', state: 'setup' }]);
    await expect(agentDiscovery(root, true)).resolves.toEqual([{ id: 'codex', state: 'setup' }]);
  });

  it('lets the studio poll report what a successful recheck found', async () => {
    await mkdir(resolve('.ape'), { recursive: true });
    const root = await mkdtemp(join(resolve('.ape'), 'fu43-'));
    try {
      const poll = studioState(root, {
        product: 'Fixture',
        stack: {
          info: () => ({ state: 'stopped', app: '', api: '', admin: '' }),
        } as unknown as Stack,
        runner: { all: () => ({}) } as unknown as Runner,
        plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
      });
      detect.mockResolvedValueOnce([{ id: 'codex', state: 'missing' }]);
      expect((await poll()).agents.found).toEqual([{ id: 'codex', state: 'missing' }]);
      detect.mockResolvedValueOnce([{ id: 'codex', state: 'ready' }]);
      await agentCheckRoute(root).handle(request());
      expect((await poll()).agents.found).toEqual([{ id: 'codex', state: 'ready' }]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
