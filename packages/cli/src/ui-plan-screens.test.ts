import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { readChanges } from './commands/change-file.ts';
import * as screens from './commands/change-screens.ts';
import { changeStates } from './commands/ui/plan-files.ts';

const folders: string[] = [];
// Real Git fixtures: the default 5 s is too short on a loaded machine.
vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
  vi.restoreAllMocks();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});
const git = (root: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
const header = (id: string) =>
  `---\nid: ${id}\ntitle: T\nmilestone: First\ntype: extension\ntouches: {}\nnoScreens: true\ndoneWhen: [pnpm test]\n---\nWords.\n`;

/** The studio's poll reads main once for all no-screens changes, never one git call each. */
it('asks main once, asynchronously, for any number of no-screens changes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-screens-'));
  folders.push(root);
  git(root, 'init', '-b', 'main', '--quiet');
  git(root, 'config', 'user.email', 'person@example.test');
  git(root, 'config', 'user.name', 'Person');
  mkdirSync(join(root, 'plan/changes'), { recursive: true });
  for (const n of [1, 2, 3, 4, 5])
    writeFileSync(join(root, `plan/changes/C-00${n}-x.md`), header(`C-00${n}`));
  git(root, 'add', '.');
  git(root, 'commit', '-m', 'plan');
  const listing = vi.spyOn(screens, 'readTree');
  const original = screens.needsPrototype;
  let running = 0;
  let most = 0;
  const asked = vi.spyOn(screens, 'needsPrototype').mockImplementation(async (...args) => {
    most = Math.max(most, ++running);
    try {
      return await original(...args);
    } finally {
      running--;
    }
  });
  const states = await changeStates(root, (await readChanges(root)).changes);
  expect(states.every((state) => state.noScreens === true)).toBe(true);
  expect(listing).toHaveBeenCalledTimes(1);
  expect(asked).toHaveBeenCalledTimes(5);
  // Each read is a Git process: at most four run at once.
  expect(most).toBe(4);
  for (const call of asked.mock.calls) expect(call[2]).toBeDefined();
  // A change that does not declare it never reads main.
  listing.mockClear();
  writeFileSync(
    join(root, 'plan/changes/C-001-x.md'),
    header('C-001').replace('noScreens: true\n', ''),
  );
  for (const n of [2, 3, 4, 5]) rmSync(join(root, `plan/changes/C-00${n}-x.md`));
  await changeStates(root, (await readChanges(root)).changes);
  expect(listing).not.toHaveBeenCalled();
});
