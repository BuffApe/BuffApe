import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as snapshots from './commands/prototype/snapshot-command.ts';
import {
  prototypeSceneReader,
  SCENES_OUTPUT_LIMIT,
  SCENES_TIMEOUT,
} from './commands/ui/prototype-scenes-read.ts';
import { prototypeScenesRoute } from './commands/ui/prototype-scenes-route.ts';
import type { Runner } from './commands/ui/runner.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioState } from './commands/ui/studio-state.ts';

vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  return { ...actual, spawn: vi.fn(actual.spawn) };
});
beforeEach(() => vi.clearAllMocks());

const base = resolve('.ape/fu38-scene-reads');
const roots: string[] = [];
function fixture(source?: string) {
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  roots.push(root);
  mkdirSync(join(root, 'prototype'));
  if (source !== undefined) writeFileSync(join(root, 'prototype/scenes.ts'), source);
  return root;
}
function scene(key: string) {
  return `export default { scenes: [{ key: ${JSON.stringify(key)}, title: 'Console', surface: 'admin', props: { secret: 'not metadata' } }] };`;
}
afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) {
    if (!root.startsWith(`${base}${sep}case-`)) throw new Error('Unexpected test path');
    rmSync(root, { recursive: true, force: true });
  }
});

describe('bounded on-demand scene metadata', () => {
  it('keeps a child bootstrap failure typed and allows the next read to recover', async () => {
    const root = fixture(scene('recovered'));
    vi.mocked(spawn).mockImplementationOnce(() => {
      throw new Error('private bootstrap failure');
    });
    const read = prototypeSceneReader(root);
    expect(await read()).toEqual({ ok: false, reason: 'failed' });
    expect(await read()).toMatchObject({ ok: true, scenes: [{ key: 'recovered' }] });
  });

  it('returns none without spawning when no scenes file exists', async () => {
    const childStart = vi.mocked(spawn);
    expect(await prototypeSceneReader(fixture())()).toEqual({ ok: false, reason: 'none' });
    expect(childStart).not.toHaveBeenCalled();
  });

  it('returns a typed failure for a throwing file, without its private reason', async () => {
    expect(await prototypeSceneReader(fixture("throw new Error('private reason');"))()).toEqual({
      ok: false,
      reason: 'failed',
    });
  });

  it('waits for a 400 ms scene only on demand and strips props', async () => {
    const root = fixture(
      `await new Promise(resolve => setTimeout(resolve, 400)); ${scene('slow')}`,
    );
    const started = performance.now();
    expect(await prototypeSceneReader(root)()).toEqual({
      ok: true,
      scenes: [{ key: 'slow', title: 'Console', surface: 'admin' }],
    });
    expect(performance.now() - started).toBeGreaterThanOrEqual(400);
  });

  it('kills a hanging loader at the hard deadline', async () => {
    const root = fixture(
      "import { writeFileSync } from 'node:fs'; writeFileSync('loader.pid', String(process.pid)); await new Promise(() => { setInterval(() => {}, 1000); });",
    );
    const started = performance.now();
    expect(await prototypeSceneReader(root)()).toEqual({ ok: false, reason: 'timeout' });
    const pid = Number(readFileSync(join(root, 'loader.pid'), 'utf8'));
    expect(() => process.kill(pid, 0)).toThrow();
    expect(performance.now() - started).toBeGreaterThanOrEqual(SCENES_TIMEOUT);
    expect(performance.now() - started).toBeLessThan(SCENES_TIMEOUT + 3000);
  }, 10_000);

  it('coalesces concurrent reads but starts a fresh child after a file changes', async () => {
    const root = fixture(scene('before'));
    const childStart = vi.mocked(spawn);
    const read = prototypeSceneReader(root);
    const first = read();
    expect(read()).toBe(first);
    expect(await first).toMatchObject({ ok: true, scenes: [{ key: 'before' }] });
    writeFileSync(join(root, 'prototype/scenes.ts'), scene('after'));
    expect(await read()).toMatchObject({ ok: true, scenes: [{ key: 'after' }] });
    expect(childStart).toHaveBeenCalledTimes(2);
  });

  it.each(['stdout', 'stderr', 'metadata'])('caps huge %s output', async (pipe) => {
    const output =
      pipe === 'metadata'
        ? scene('x'.repeat(SCENES_OUTPUT_LIMIT))
        : `await new Promise(resolve => process.${pipe}.write('x'.repeat(${SCENES_OUTPUT_LIMIT * 2}), resolve)); ${scene('console')}`;
    expect(await prototypeSceneReader(fixture(output))()).toEqual({ ok: false, reason: 'failed' });
  });

  it('reads a named view inside the studio, but the route answers identities only', async () => {
    const root = fixture(
      "export default { scenes: [{ key: 'list', title: 'List', surface: 'app', view: 'NotesList' }, { key: 'drawn', title: 'Drawn', surface: 'app', view: () => null }] };",
    );
    expect(await prototypeSceneReader(root)()).toEqual({
      ok: true,
      scenes: [
        { key: 'list', title: 'List', surface: 'app', view: 'NotesList' },
        { key: 'drawn', title: 'Drawn', surface: 'app' },
      ],
    });
    expect((await prototypeScenesRoute(root).handle({} as never)).body).toEqual({
      ok: true,
      scenes: [
        { key: 'list', title: 'List', surface: 'app' },
        { key: 'drawn', title: 'Drawn', surface: 'app' },
      ],
    });
  });

  it('rejects malformed metadata and uses the studio readable GET convention', async () => {
    const route = prototypeScenesRoute(
      fixture("export default { scenes: [{ key: 123, title: 'Bad', surface: 'console' }] };"),
    );
    expect(route).toMatchObject({
      method: 'GET',
      path: '/api/prototype/scenes',
      readable: true,
      right: 'build',
      origin: true,
    });
    expect(await route.handle({} as never)).toEqual({
      status: 200,
      body: { ok: false, reason: 'failed' },
    });
  });

  it('never calls the project loader from a state poll, even with a throwing scenes file', async () => {
    const root = fixture("throw new Error('poll must not import this');");
    const loader = vi.spyOn(snapshots, 'loadScenes').mockRejectedValue(new Error('not in poll'));
    const state = studioState(
      root,
      {
        product: 'Fixture',
        stack: new Stack(root, { app: '', admin: '', api: '' }),
        runner: { all: () => ({}) } as unknown as Runner,
        plan: () => ({ seeds: [], changes: [], prototypeHome: false }),
      },
      async () => [],
    );
    expect(await state()).not.toHaveProperty('prototypeScenes');
    expect(loader).not.toHaveBeenCalled();
  });
});
