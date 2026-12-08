// A change written in Japanese (English headings and front matter keys, Japanese words) saves
// through the studio's save step and reads back the same: the machine-read structure is English.
import { chmodSync, copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';
import { readChanges } from './commands/change-file.ts';
import { readPlan } from './commands/ui/plan-files.ts';
import {
  clearProducts,
  commit,
  fixtureEngine,
  git,
  product,
  put,
} from './test/autopilot-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
vi.mock('./commands/ui/autopilot.ts', () => ({ finishAutopilot: vi.fn(async () => {}) }));
afterAll(clearProducts);

const file = 'plan/changes/C-001-yoyaku.md';
const before = `---
id: C-001
title: 予約フォーム
type: feature
milestone: 最初のマイルストーン
touches: {}
noScreens: true
doneWhen: [pnpm test]
---
お客様が電話から予約できるようにします。
`;
const after = `${before}
## Steps
1. **フォーム**を開く
2. 予約を保存する
## Notes
- これは手順ではありません
`;

it('saves a change written in Japanese and reads it back with its steps', async () => {
  const root = product('auto');
  put(root, '.gitignore', '.ape/\nnode_modules/\n');
  put(root, file, before);
  mkdirSync(join(root, '.githooks'));
  copyFileSync(
    resolve('templates/product/.githooks/commit-msg'),
    join(root, '.githooks', 'commit-msg'),
  );
  chmodSync(join(root, '.githooks', 'commit-msg'), 0o755);
  const head = commit(root);
  git(root, 'config', 'core.hooksPath', '.githooks');
  const tree = join(root, '.ape', 'worktrees', 'C-001');
  git(root, 'worktree', 'add', '-qb', 'change/C-001-yoyaku', tree);
  const { turn } = fixtureEngine(root);
  await turn({ page: 'work', work: 'coding', change: 'C-001' }, () => {
    put(tree, file, after);
    put(tree, 'src/yoyaku.ts', 'export const yoyaku = true;\n');
  });
  // The save step committed the Japanese file exactly as written.
  expect(git(tree, 'rev-parse', 'HEAD^')).toBe(head);
  expect(git(tree, 'show', `HEAD:${file}`)).toBe(after.trimEnd());
  expect(readFileSync(join(tree, file), 'utf8')).toBe(after);
  const { changes, problems } = await readChanges(tree);
  expect(problems).toEqual([]);
  expect(changes[0]).toMatchObject({ id: 'C-001', title: '予約フォーム' });
  const plan = await readPlan(tree);
  expect(plan.changes[0]).toMatchObject({
    file,
    steps: ['フォームを開く', '予約を保存する'],
    done: ['pnpm test'],
  });
});
