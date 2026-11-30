import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UiRequest } from './commands/ui/routes.ts';
import { saveRoute } from './commands/ui/save-route.ts';
import { clearManualSnapshots, manualSnapshotFixture } from './test/manual-snapshot-fixture.ts';
import { snapshotEnvironment } from './test/snapshot-runner.ts';

afterEach(async () => {
  vi.unstubAllEnvs();
  await clearManualSnapshots();
});
// Real Git worktrees and HTTP requests are slower under Windows coverage instrumentation.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/** The studio's own save route, called as the server calls it. */
const save = async (root: string, body: unknown) => {
  const answer = await saveRoute(root).handle({ body: async () => body } as unknown as UiRequest);
  return { status: answer.status, body: answer.body as Record<string, unknown> };
};

describe('FU37 change checkouts and the failed list', () => {
  it('marks a change in its own checkout as linked, and main as not', async () => {
    const f = await manualSnapshotFixture();
    expect((await f.read()).linked).toBe(false);
    const tree = f.linked();
    const reply = await f.read();
    expect(reply.linked).toBe(true);
    expect(reply.source.checkout).toBe(tree);
  });
  it('refuses to record a change that lives in its own checkout, naming the checkout', async () => {
    const f = await manualSnapshotFixture();
    const tree = f.linked();
    await f.start();
    expect((await f.finish()).status).toBe('passed');
    f.git('-C', tree, 'add', '.');
    f.git('-C', tree, 'commit', '-qm', 'review files');
    const answer = await f.call('/api/run', { id: 'version:C-001' });
    expect(answer.status).toBe(409);
    expect(answer.body.error).toContain(tree);
    expect(answer.body.error).toContain('pnpm ape prototype version C-001');
    expect(f.started).toHaveLength(1);
  });
  it('refuses the prototype save for a linked change and leaves main untouched', async () => {
    const f = await manualSnapshotFixture();
    const tree = f.linked();
    f.put('main-only.ts', 'export const other = 1;');
    const head = f.git('rev-parse', 'HEAD');
    const answer = await save(f.root, { step: 'prototype', change: 'C-001' });
    expect(answer.status).toBe(200);
    expect(answer.body.ok).toBe(false);
    expect(String(answer.body.detail)).toContain(tree);
    expect(answer.body.candidates).toBeUndefined();
    const forced = await save(f.root, {
      step: 'prototype',
      change: 'C-001',
      files: ['main-only.ts'],
    });
    expect(forced.body.ok).toBe(false);
    expect(f.git('rev-parse', 'HEAD')).toBe(head);
  });
  it('still offers the prototype save for a change that lives in main', async () => {
    const f = await manualSnapshotFixture();
    f.put('main-only.ts', 'export const other = 1;');
    const answer = await save(f.root, { step: 'prototype', change: 'C-001' });
    expect(answer.body.candidates).toEqual(['main-only.ts']);
  });
  it('lists only the structured problems of a failed snapshot, never its progress lines', async () => {
    const script = `
      console.error('Notes list: 0 problems');
      console.error('Notes editor: 0 problems');
      console.error('Rendering every scene');
      console.log(JSON.stringify({ ok: false, remade: false, scene: null, problems: [{ scene: 'notes-empty', detail: 'contrast' }], folder: 'prototype/snapshots/abcdef0' }));
      process.exit(1);
    `;
    const f = await manualSnapshotFixture(undefined, (_spec, cwd) =>
      spawn(process.execPath, ['-e', script], {
        cwd,
        env: snapshotEnvironment(),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      }),
    );
    await f.start();
    const state = await f.finish();
    expect(state.status).toBe('failed');
    expect(state.problems).toEqual([{ path: 'prototype/scenes.ts', line: 1, message: 'contrast' }]);
    expect(state.problemCount).toBe(1);
    expect(state.diagnostics.subjects).toEqual(['notes-empty']);
    for (const progress of ['Notes list', 'Notes editor', 'Rendering every scene'])
      expect(JSON.stringify(state)).not.toContain(progress);
  });
});
