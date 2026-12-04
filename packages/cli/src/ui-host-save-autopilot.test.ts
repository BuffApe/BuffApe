import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { readVersions } from './commands/prototype/versions.ts';
import { automaticLoop, automaticSave } from './commands/ui/autopilot-loop.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import type { ChatEngine } from './commands/ui/chat/turn.ts';
import { contentHash, type HostSave } from './commands/ui/host-save.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { commit, fixtureEngine, git } from './test/autopilot-fixture.ts';
import { snapshotStudio } from './test/autopilot-snapshot.ts';
import { clearHostSaves, hostSaveFixture, viewer } from './test/host-save-fixture.ts';

// S4: Autopilot's prototype approval goes through a fresh critique and approver turn; its own
// tests are ai-approval*.test.ts and ui-autopilot-ai.test.ts. Here the approver approves.
vi.mock('./commands/ui/autopilot-ai-approve.ts', () => ({
  aiApprove: async () => ({
    agent: 'claude',
    ai: { model: 'sonnet-5.5', reason: 'Looks finished.' },
  }),
}));

afterEach(clearHostSaves);
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });
it.each(['saved', 'not_saved', 'pending'] as const)(
  'Autopilot’s brief save uses the sending person and host gate (%s)',
  async (status) => {
    const save = vi.fn<HostSave>(async () => {
      expect(f.head()).toBe(base);
      return status === 'saved'
        ? { status, receipt: 'auto' }
        : status === 'pending'
          ? { status }
          : { status, code: 'denied' };
    });
    const f = await hostSaveFixture(save);
    const base = f.head();
    const engine = fixtureEngine(f.root).engine;
    try {
      const chat = await engine.create({ work: 'loop', page: 'brief' });
      f.put('plan/brief.md', '# Brief\n\n## Why\nA real need.\n');
      f.put('plan/agents.md', '---\ndefault: codex\nwork: {}\nlevel: auto\n---\n');
      const source = { identity: { viewer }, hosted: true, save };
      const result = automaticSave(f.root, 'brief', chat, source, () => true);
      if (status === 'saved') await expect(result).resolves.not.toBe(base);
      else {
        await expect(result).rejects.toThrow(status === 'pending' ? 'Waiting' : 'host did not');
        expect(f.head()).toBe(base);
      }
      expect(save).toHaveBeenCalledTimes(1);
      // Planning ownership excludes agents settings: Autopilot must leave that draft out.
      expect(save.mock.calls[0]?.[0].files.some((file) => file.path === 'plan/agents.md')).toBe(
        false,
      );
      expect(save.mock.calls[0]?.[0]).toMatchObject({
        step: 'brief',
        base,
        viewer,
        files: [{ path: 'plan/brief.md', hash: contentHash(f.read('plan/brief.md')) }],
      });
    } finally {
      await engine.shutdown();
    }
  },
);

it('the send route passes its private save capability and verified viewer, never body identity', async () => {
  const save = vi.fn<HostSave>();
  const send = vi.fn<ChatEngine['send']>(async () => true);
  const engine = { send } as unknown as ChatEngine;
  const route = chatRoutes(engine).find((r) => r.path === '/api/chats/:id/send');
  if (!route) throw new Error('Missing send route');
  const request = {
    params: { id: 'chat-123' },
    identity: { viewer },
    hosted: true,
    save,
    saveTimeoutMs: 123,
    signal: new AbortController().signal,
    req: { headers: {} },
    body: async () => ({ text: 'Continue', viewer: { name: 'Forged' } }),
  } as unknown as UiRequest;
  // Attachment parsing reads the body and preserves only the text/attachments contract.
  const result = await route.handle(request);
  expect(result.status).toBe(202);
  expect(send.mock.calls[0]?.[4]).toMatchObject({
    identity: { viewer },
    save,
    saveTimeoutMs: 123,
    signal: request.signal,
  });
});

it('Autopilot gates the brand save and Brand approval separately with the sender', async () => {
  const save = vi.fn<HostSave>(async (input) => {
    expect(input.viewer).toEqual(viewer);
    if (input.step === 'brand-approval')
      expect(existsSync(join(f.root, 'design/approval.json'))).toBe(false);
    return { status: 'saved', receipt: input.step };
  });
  const f = await hostSaveFixture(save);
  const { engine } = fixtureEngine(f.root);
  try {
    const chat = await engine.create({ work: 'loop', page: 'brand' });
    f.put('design/DESIGN.md', '# Brand\nA new direction.\n');
    await automaticLoop(f.root, chat, { identity: { viewer }, hosted: true, save }, () => true);
    expect(save.mock.calls.map(([input]) => input.step)).toEqual([
      'brand',
      'brand-approval',
      'brand',
    ]);
    expect(save.mock.calls[1]?.[0].files).toEqual([
      { path: 'design/approval.json', hash: contentHash(f.read('design/approval.json')) },
    ]);
    expect(JSON.parse(f.read('design/approval.json')).signatures[0]).toMatchObject({
      by: viewer.email,
      agent: chat.agent,
    });
  } finally {
    await engine.shutdown();
  }
});

it.each(['saved', 'not_saved'] as const)(
  'Autopilot gates the version before approval with the sender (%s)',
  async (status) => {
    const file = 'prototype/versions/C-001.json';
    let base: string | undefined;
    const save = vi.fn<HostSave>(async (input) => {
      expect(input.viewer).toEqual(viewer);
      if (input.step === 'prototype-version') {
        base = f.head();
        expect(input.base).toBe(base);
        expect(existsSync(join(f.root, file))).toBe(false);
        if (status === 'not_saved') return { status, code: 'version_denied' };
      }
      if (input.step === 'prototype-approval') {
        expect(readVersions(f.root, 'C-001').approved).toBeUndefined();
        expect(f.head()).toBe(base);
      }
      return { status: 'saved', receipt: input.step };
    });
    const f = await hostSaveFixture(save);
    f.put(
      'plan/changes/C-001-notes.md',
      '---\nid: C-001\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
    );
    commit(f.root);
    const { engine } = fixtureEngine(f.root);
    const studio = snapshotStudio(f.root);
    try {
      const chat = await engine.create({ work: 'loop', page: 'prototype' });
      const result = automaticLoop(
        f.root,
        chat,
        { identity: { viewer }, hosted: true, save },
        () => true,
      );
      if (status === 'not_saved') {
        await expect(result).rejects.toThrow('Reason: version_denied');
        expect(base).toBeDefined();
        expect(f.head()).toBe(base);
        expect(existsSync(join(f.root, file))).toBe(false);
        expect(readVersions(f.root, 'C-001')).toEqual({ change: 'C-001', versions: [] });
        expect(save.mock.calls.map(([input]) => input.step)).toEqual([
          'prototype',
          'prototype-version',
        ]);
      } else {
        await expect(result).resolves.toMatchObject({ change: 'C-001', version: 1 });
        expect(save.mock.calls.map(([input]) => input.step)).toEqual([
          'prototype',
          'prototype-version',
          'prototype-approval',
        ]);
        const record = readVersions(f.root, 'C-001');
        expect(record.approved?.approval.signatures[0]).toMatchObject({
          by: viewer.email,
          agent: chat.agent,
        });
        expect(JSON.parse(git(f.root, 'show', `HEAD:${file}`))).toEqual(record);
        expect(f.head()).not.toBe(base);
      }
    } finally {
      await engine.shutdown();
      studio.close();
    }
  },
);
