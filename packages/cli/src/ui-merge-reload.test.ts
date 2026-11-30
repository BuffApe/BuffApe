import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultMergeTools, type MergeTools } from './commands/change-merge.ts';
import { readRecord, updateRecord } from './commands/ui/autopilot-records.ts';
import { delegatedTools } from './commands/ui/merge-delegation.ts';
import { beginLocalMerge, endLocalMerge, studioRun } from './commands/ui/merge-record.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import { mergeStudio } from './commands/ui/merge-state.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import type { UiServerOptions } from './commands/ui/server.ts';
import { requestContext } from './commands/ui/server-request.ts';
import { clearProducts } from './test/autopilot-fixture.ts';
import { emptyStudio, mergeFixture, studioRead } from './test/merge-authority-fixture.ts';

// The merge's stop signal is what the route hands the merge tools; the real function still runs.
vi.mock('./commands/ui/merge-delegation.ts', async (original) => {
  const actual = await original<typeof import('./commands/ui/merge-delegation.ts')>();
  return { ...actual, delegatedTools: vi.fn(actual.delegatedTools) };
});

afterAll(clearProducts);
const env = { ...process.env };
beforeEach(() => {
  delete process.env.LC_ALL;
  process.env.LANG = 'en_US.UTF-8';
});
afterEach(() => {
  vi.restoreAllMocks();
  process.env = { ...env };
});
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();

/**
 * A Merge click through the server's own request context: req is the page's connection (it
 * emits 'aborted' when the page reloads) and shutdown is the studio closing.
 */
function connection() {
  const req = Object.assign(new EventEmitter(), { headers: {} }) as unknown as IncomingMessage;
  const shutdown = new AbortController();
  const request: UiRequest = {
    ...requestContext({} as UiServerOptions, req, {}, undefined as never, shutdown.signal),
    body: async () => ({ change: 'C-001' }),
  };
  /** What the route handed the merge as its stop. */
  const stop = () => vi.mocked(delegatedTools).mock.calls.at(-1)?.[3];
  return { req, shutdown, request, stop };
}
function click(root: string, request: UiRequest = connection().request) {
  const route = mergeRoutes(root)[0];
  assert(route);
  return route.handle(request);
}
const reload = async (root: string) =>
  (await mergeStudio(root, emptyStudio(), studioRead())).work?.merges ?? [];

/** A check that waits for the test, then ends as the test says (a failure with its reason). */
function gated(refuse: boolean) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const check = vi.fn<MergeTools['check']>(async (_cwd, _change, _report, _measure, failed) => {
    await gate;
    if (refuse) failed?.({ kind: 'check', name: 'pnpm test', exitCode: 1, tail: 'the last line' });
    return !refuse;
  });
  return { check, release };
}
const started = (check: ReturnType<typeof gated>['check']) =>
  vi.waitFor(() => expect(check).toHaveBeenCalledOnce(), { timeout: 30000 });
/** The studio's record file for this product, found beside its lock. */
const recordFile = (root: string) => {
  const dir = join(root, '.git', 'ape-autopilot');
  return join(dir, readdirSync(dir).find((name) => name.endsWith('.json')) ?? '');
};

describe('a merge whose page reloaded', { timeout: 40000 }, () => {
  it('finishes, keeps its refusal with the reason, and a reloaded page shows it; the page that stayed gets the same answer', async () => {
    const f = mergeFixture();
    const { check, release } = gated(true);
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(check);
    const page = connection();
    const answer = click(f.root, page.request);
    await started(check);
    // While it runs the record says it is merging, and a reloaded page lists no refusal yet.
    expect(readRecord(f.root)?.local).toMatchObject([{ change: 'C-001', head: f.head }]);
    expect(await reload(f.root)).toEqual([]);
    page.req.emit('aborted');
    release();
    const result = await answer;
    const body = result.body as { detail: string };
    expect(result.status).toBe(409);
    expect(body.detail).toContain('The failing check: pnpm test (exit code 1).');
    // The reloaded page finds the same words, as a refusal on the merge card.
    expect(await reload(f.root)).toMatchObject([
      { change: 'C-001', head: f.head, kind: 'refused', detail: body.detail },
    ]);
    expect(JSON.stringify(readRecord(f.root))).toContain('the last line');
  });

  it('a closed connection does not stop the merge, the studio closing does', async () => {
    const f = mergeFixture();
    const { check, release } = gated(true);
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(check);
    const page = connection();
    const answer = click(f.root, page.request);
    await started(check);
    expect(page.request.signal?.aborted).toBe(false);
    page.req.emit('aborted');
    // The request's own signal follows the connection; the merge's stop does not.
    expect(page.request.signal?.aborted).toBe(true);
    expect(page.stop()?.aborted).toBe(false);
    page.shutdown.abort();
    expect(page.stop()?.aborted).toBe(true);
    release();
    await answer;
  });

  it('a second click while the first runs starts no second merge and leaves the first record', async () => {
    const f = mergeFixture();
    const { check, release } = gated(true);
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(check);
    const first = click(f.root);
    await started(check);
    const at = readRecord(f.root)?.local[0]?.at;
    const second = await click(f.root);
    expect(second).toMatchObject({ status: 409, body: { reason: 'busy' } });
    expect(check).toHaveBeenCalledOnce();
    expect(readRecord(f.root)?.local).toMatchObject([{ at }]);
    expect(readRecord(f.root)?.local[0]?.detail).toBeUndefined();
    release();
    expect((await first).status).toBe(409);
    // The refusal is the first merge's, not the busy answer.
    expect(readRecord(f.root)?.local[0]?.detail).toContain('pnpm test');
  });

  it('is cleared when the next merge goes through', async () => {
    const f = mergeFixture();
    const refused = gated(true);
    const spy = vi.spyOn(defaultMergeTools, 'check').mockImplementation(refused.check);
    refused.release();
    expect((await click(f.root)).status).toBe(409);
    expect(await reload(f.root)).toHaveLength(1);
    spy.mockImplementation(f.check);
    expect((await click(f.root)).status).toBe(200);
    expect(readRecord(f.root)?.local).toEqual([]);
    expect(await reload(f.root)).toEqual([]);
  });

  it('is not shown once main holds the head (merged another way) or the branch has moved on', async () => {
    const f = mergeFixture();
    const refused = gated(true);
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(refused.check);
    refused.release();
    expect((await click(f.root)).status).toBe(409);
    expect(await reload(f.root)).toHaveLength(1);
    // A new commit on the branch: the old refusal says nothing about it.
    git(f.tree, 'commit', '--allow-empty', '-qm', 'more');
    expect(await reload(f.root)).toEqual([]);
    git(f.tree, 'reset', '--hard', '-q', f.head);
    expect(await reload(f.root)).toHaveLength(1);
    // Merged with git itself: the branch ref stays, main holds its head.
    git(f.root, 'merge', '--no-ff', '-q', '-m', 'by hand', 'change/C-001-notes');
    expect(await reload(f.root)).toEqual([]);
  });
});

describe('a merge whose studio stopped before it answered', { timeout: 40000 }, () => {
  const stale = (root: string, head: string, change = 'C-001') =>
    updateRecord(root, (record) => ({
      ...record,
      local: [{ change, head, at: new Date().toISOString(), run: 'a-studio-that-is-gone' }],
    }));

  it('reads as ended without an answer, in the studio’s words, until a new merge starts', async () => {
    const f = mergeFixture();
    stale(f.root, f.head);
    expect(await reload(f.root)).toMatchObject([
      {
        change: 'C-001',
        kind: 'refused',
        detail:
          'The last merge of this change ended without an answer (the studio stopped). Merge again.',
      },
    ]);
    process.env.LANG = 'es_ES.UTF-8';
    expect((await reload(f.root))?.[0]?.detail).toContain('terminó sin respuesta');
    // A new merge replaces it.
    expect(beginLocalMerge(f.root, 'C-001', f.head)).toBe(true);
    expect(readRecord(f.root)?.local).toMatchObject([{ run: studioRun }]);
    expect(await reload(f.root)).toEqual([]);
    endLocalMerge(f.root, 'C-001');
  });

  it('is told apart by the run each studio process names, never by a timer', async () => {
    const f = mergeFixture();
    expect(beginLocalMerge(f.root, 'C-001', f.head, 'run-one')).toBe(true);
    // The same process still running: a second begin is refused. A restarted one is not.
    expect(beginLocalMerge(f.root, 'C-001', f.head, 'run-one')).toBe(false);
    expect(beginLocalMerge(f.root, 'C-001', f.head, 'run-two')).toBe(true);
  });

  it('shows nothing once the branch moved on, main holds its head, or the branch is gone', async () => {
    const f = mergeFixture();
    stale(f.root, f.head, 'C-009');
    expect(await reload(f.root)).toEqual([]);
    stale(f.root, f.head);
    expect(await reload(f.root)).toHaveLength(1);
    git(f.tree, 'commit', '--allow-empty', '-qm', 'more');
    expect(await reload(f.root)).toEqual([]);
    git(f.tree, 'reset', '--hard', '-q', f.head);
    git(f.root, 'merge', '--no-ff', '-q', '-m', 'by hand', 'change/C-001-notes');
    expect(await reload(f.root)).toEqual([]);
  });

  it('a record of this process that is no longer running reads as unanswered, never as live', async () => {
    const f = mergeFixture();
    expect(beginLocalMerge(f.root, 'C-001', f.head)).toBe(true);
    expect(await reload(f.root)).toEqual([]);
    // The end write never reached the file (the merge ended, its answer was lost).
    const file = recordFile(f.root);
    const kept = readFileSync(file, 'utf8');
    endLocalMerge(f.root, 'C-001', undefined, 'refused');
    writeFileSync(file, kept);
    expect(await reload(f.root)).toMatchObject([
      { detail: expect.stringContaining('ended without an answer') },
    ]);
  });
});

describe('what the record keeps', { timeout: 40000 }, () => {
  it('cuts an over-long refusal on write, so the write is never lost', async () => {
    const f = mergeFixture();
    expect(beginLocalMerge(f.root, 'C-001', f.head, 'run-a')).toBe(true);
    endLocalMerge(f.root, 'C-001', 'run-a', `${'x'.repeat(20_000)}end`);
    expect(readRecord(f.root)?.local[0]?.detail?.length).toBe(8192);
    // Nothing is running any more: the next merge starts.
    expect(beginLocalMerge(f.root, 'C-001', f.head, 'run-a')).toBe(true);
  });

  it('reads a tampered file safely: control characters gone, a long line cut, bad entries skipped, the last ten kept', async () => {
    const f = mergeFixture();
    expect(beginLocalMerge(f.root, 'C-001', f.head, 'run-a')).toBe(true);
    endLocalMerge(f.root, 'C-001', 'run-a');
    const file = recordFile(f.root);
    const value = JSON.parse(readFileSync(file, 'utf8'));
    const at = new Date().toISOString();
    const entry = (n: number, detail?: string) => ({
      change: `C-${100 + n}`,
      head: f.head,
      at,
      run: 'r',
      ...(detail ? { detail } : {}),
    });
    const record = {
      ...(Array.isArray(value) ? { choices: value, pending: [] } : value),
      local: [
        ...Array.from({ length: 50 }, (_, n) => entry(n)),
        { change: 'not-a-change', head: 'x', at, run: 'r' },
        entry(60, `line\u001b[31m\u0000‮evil${'y'.repeat(20_000)}`),
      ],
    };
    writeFileSync(file, JSON.stringify(record));
    const local = readRecord(f.root)?.local ?? [];
    expect(local).toHaveLength(10);
    expect(local.at(-1)?.change).toBe('C-160');
    const detail = local.at(-1)?.detail ?? '';
    expect(detail.length).toBe(8192);
    expect(detail).not.toMatch(/[\p{Cc}\p{Cf}]/u);
  });

  it('keeps no more than ten records when merges are written', async () => {
    const f = mergeFixture();
    for (let n = 0; n < 12; n++) beginLocalMerge(f.root, `C-${100 + n}`, f.head, `run-${n}`);
    expect(readRecord(f.root)?.local).toHaveLength(10);
  });

  it('never stops a merge for a record it cannot read, nor leaves it running forever', async () => {
    const f = mergeFixture();
    expect(beginLocalMerge(f.root, 'C-001', f.head, 'run-a')).toBe(true);
    writeFileSync(recordFile(f.root), 'not json');
    endLocalMerge(f.root, 'C-001', 'run-a', 'refused');
    expect(beginLocalMerge(f.root, 'C-001', f.head, 'run-a')).toBe(true);
    endLocalMerge(f.root, 'C-001', 'run-a');
  });
});
