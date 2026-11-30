import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { commandEnvironment } from './commands/ui/command-environment.ts';
import {
  readSnapshotEvidence,
  snapshotDefinition,
  snapshotFiles,
  snapshotTarget,
  writeSnapshotEvidence,
} from './commands/ui/snapshot-evidence.ts';
import {
  clearProducts,
  commit,
  git,
  product,
  put,
  roots,
} from './test/change-environment-fixture.ts';

afterEach(clearProducts);

it('redacts padded and trimmed quoted example values in linked check output', () => {
  const { tree } = product();
  put(tree, '.env.example', 'KEY=" secret "\nSHORT=" five "\nTINY=tiny\n');
  commit(tree);
  const scope = commandEnvironment(tree, {});
  expect(scope.environment.KEY).toBe(' secret ');
  expect(scope.environment.SHORT).toBe(' five ');
  expect(
    scope.redact('padded:< secret > trimmed:<secret> padded:< five > trimmed:<five> tiny'),
  ).toBe('padded:<[redacted]> trimmed:<[redacted]> padded:<[redacted]> trimmed:<five> tiny');
  expect(scope.hidden).toEqual(expect.arrayContaining([' secret ', 'secret', ' five ']));
  expect(scope.hidden).not.toContain('five');
});

it.each([
  ['     x', '     x|x', '[redacted]|x'],
  [' abcdef ', ' abcdef |abcdef', '[redacted]|[redacted]'],
  ['short', 'short', 'short'],
  ['secret', 'secret', '[redacted]'],
])(
  'checks each padded or trimmed value against the six-character floor (%j)',
  (value, output, redacted) => {
    const { tree } = product();
    put(tree, '.env.example', `PRIVATE_SETTING="${value}"\n`);
    commit(tree);
    const scope = commandEnvironment(tree, {});
    expect(scope.redact(output)).toBe(redacted);
  },
);

it('opens the snapshot gate for a tree whose unrelated listing exceeds 64 MiB', () => {
  const { root } = product(true);
  const object = (args: string[], input: string) =>
    execFileSync('git', args, {
      cwd: root,
      input,
      encoding: 'utf8',
      stdio: 'pipe',
      windowsHide: true,
    }).trim();
  const blob = object(['hash-object', '-w', '--stdin'], 'fixture');
  const entries = Array.from({ length: 4096 }, (_, n) => `${n}-${'x'.repeat(220)}`);
  const subtree = object(
    ['mktree'],
    entries.map((name) => `100644 blob ${blob}\t${name}\n`).join(''),
  );
  const directories = Array.from({ length: 80 }, (_, n) => `unrelated-${n}`);
  const listingBytes = directories.reduce(
    (sum, directory) =>
      sum + entries.reduce((bytes, name) => bytes + Buffer.byteLength(`${directory}/${name}\n`), 0),
    0,
  );
  expect(listingBytes).toBeGreaterThan(64 * 1024 * 1024);
  const scenes = object(['mktree'], `100644 blob ${blob}\tscenes.ts\n`);
  const tree = object(
    ['mktree'],
    [
      `100644 blob ${blob}\tbuffcore.config.ts\n`,
      `040000 tree ${scenes}\tprototype\n`,
      ...directories.map((name) => `040000 tree ${subtree}\t${name}\n`),
    ].join(''),
  );
  const head = object(['commit-tree', tree], 'large tree fixture\n');
  git(root, 'update-ref', 'HEAD', head);
  expect(snapshotDefinition(root, head)).toEqual({ product: true, prototype: true });
  expect(snapshotTarget(root)).toEqual({ root, commit: head, required: true });
}, 20_000);

it.each(['İ', 'ẞ'])(
  'keeps %s in the canonical evidence directory without Unicode case folding',
  async (letter) => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'ape-fu60-')));
    roots.push(root);
    const common = join(root, '.ape', `${letter}-repository.git`);
    mkdirSync(dirname(common));
    git(root, 'init', '-qb', 'main', '--separate-git-dir', common);
    const canonical = realpathSync.native(common);
    expect(dirname(snapshotFiles(root).evidence)).toBe(canonical);
    expect(dirname(snapshotFiles(root).lock)).toBe(canonical);
    const record = {
      commit: 'a'.repeat(40),
      result: 'passed' as const,
      at: '2026-11-11T12:00:00.000Z',
    };
    await writeSnapshotEvidence(root, record);
    expect(readSnapshotEvidence(root)).toEqual({
      state: 'record',
      evidence: { version: 1, ...record },
    });
  },
);
