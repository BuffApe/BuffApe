// Heavy, run alone: the playground's admin in a real linked worktree (this repository when it is
// one, with its own install), drawn by its own real Vite and Playwright's Chromium, and the memory
// that one run uses (row 41, for S2b). It skips in a main checkout.
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { loadScenes, snapshot } from './commands/prototype/snapshot-command.ts';
import { isLinkedCheckout } from './commands/prototype/snapshot-env.ts';
import { descendants } from './commands/prototype/snapshot-owners.ts';
import { snapshotProgressDirectory } from './commands/prototype/validation.ts';
import { playgroundRun } from './test/playground-run-lock.ts';
import { chromiumInstalled } from './test/prototype-browser.ts';

vi.setConfig({ testTimeout: 600_000, hookTimeout: 600_000 });

const root = resolve(import.meta.dirname, '../../../apps/playground');
const linked = isLinkedCheckout(root) && existsSync(join(root, '../../node_modules/.modules.yaml'));
const where = vi.hoisted(() => ({ root: '' }));
vi.mock('./project.ts', async (original) => ({
  ...(await original<typeof import('./project.ts')>()),
  findRoot: () => where.root,
}));

/** The working sets, in bytes, of this process and everything below it. */
const run = promisify(execFile);
async function treeBytes(): Promise<number> {
  const table =
    process.platform === 'win32'
      ? (
          await run(
            'powershell',
            [
              '-NoProfile',
              '-Command',
              'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.WorkingSetSize)" }',
            ],
            { encoding: 'utf8', windowsHide: true },
          )
        ).stdout
      : (await run('ps', ['-A', '-o', 'pid=,ppid=,rss='], { encoding: 'utf8' })).stdout;
  const scale = process.platform === 'win32' ? 1 : 1024;
  const tree = descendants(table.replace(/^(\d+ \d+) \d+$/gm, '$1'), process.pid);
  let total = 0;
  for (const line of table.split(/\r?\n/)) {
    const [pid, , size] = line.trim().split(/\s+/).map(Number);
    if (pid !== undefined && tree.has(pid)) total += (size ?? 0) * scale;
  }
  return total;
}

let folder = '';
beforeAll(() => vi.stubEnv('LC_ALL', 'en'));
afterAll(() => {
  vi.unstubAllEnvs();
  if (folder) rmSync(folder, { recursive: true, force: true });
});

it.skipIf(!chromiumInstalled || !linked)(
  'draws a playground admin scene from its own servers and reports the memory one run uses',
  () => playgroundRun(root, drawOne),
);

async function drawOne() {
  {
    where.root = root;
    const scene = (await loadScenes(root)).scenes.find((one) => one.surface === 'admin');
    expect(scene).toBeDefined();
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
    folder = join(root, 'prototype', 'snapshots', commit);
    const before = existsSync(folder);
    // A run that fails keeps its finished scenes in the journal: one this test made goes too.
    const prefix = execFileSync('git', ['rev-parse', '--show-prefix'], {
      cwd: root,
      encoding: 'utf8',
    });
    const journal = snapshotProgressDirectory(root, prefix.trim());
    const journaled = existsSync(journal);
    let peak = 0;
    // Sampled without blocking: a blocked event loop would starve the run's own readiness checks.
    let sampling = false;
    const sample = setInterval(() => {
      if (sampling) return;
      sampling = true;
      treeBytes()
        .then((bytes) => {
          peak = Math.max(peak, bytes);
        })
        .catch(() => {})
        .finally(() => {
          sampling = false;
        });
    }, 2000);
    const out: string[] = [];
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      out.push(String(chunk));
      return true;
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await snapshot({ scene: scene?.key, json: true });
    } finally {
      clearInterval(sample);
      stdout.mockRestore();
      vi.restoreAllMocks();
    }
    const text = out.join('');
    if (!existsSync(join(folder, 'report.json'))) throw new Error(text.slice(0, 2000));
    const result = JSON.parse(text);
    const report = JSON.parse(readFileSync(join(folder, 'report.json'), 'utf8'));
    expect(report.api).toBe('stand-in');
    process.stderr.write(
      `ROW41 run: ok ${result.ok}, screenshots ${result.screenshots}, problems ${JSON.stringify(result.problems ?? []).slice(0, 300)}
`,
    );
    expect(report.scenes.some((one: { key: string }) => one.key === scene?.key)).toBe(true);
    process.stderr.write(`ROW41 peak memory of one run: ${Math.round(peak / 1024 / 1024)} MB\n`);
    expect(peak).toBeGreaterThan(0);
    if (!before) rmSync(folder, { recursive: true, force: true });
    if (!journaled) rmSync(journal, { recursive: true, force: true });
    process.exitCode = undefined;
  }
}
