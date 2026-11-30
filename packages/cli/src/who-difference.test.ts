import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  type TestContext,
  vi,
} from 'vitest';
import * as discovery from './commands/ui/chat/find.ts';
import { who } from './commands/who.ts';
import { agentsDiffer } from './commands/who-difference.ts';

const fixture = vi.hoisted(() => ({ root: '' }));
vi.mock('./project.ts', () => ({ findRoot: () => fixture.root }));
const sandbox = resolve('.ape/mf1r-who');
let context: TestContext;
const page = Buffer.from('---\ndefault: claude\nwork: {}\nlevel: guide\n---\n');
const small = Buffer.concat([page, Buffer.from('# a\n')]);
const changed = Buffer.concat([page, Buffer.from('# b\n')]);
const huge = Buffer.concat([page, Buffer.alloc(1024 * 1024 + 1 - page.length, 0x61)]);
const larger = Buffer.concat([huge, huge]);

type File = Buffer | 'ABSENT' | 'DIRECTORY' | 'GITLINK' | 'UNREADABLE' | 'LOOP';
interface Cell {
  name: string;
  working: File;
  main: File;
  notice: boolean;
  noGit?: boolean;
  noMain?: boolean;
  detached?: boolean;
}

// All sixteen state pairs, followed by byte boundaries and alternative NOT-A-FILE causes.
// TOO-BIG / TOO-BIG stays quiet even for the same huge file: neither side is compared.
const table: Cell[] = [
  { name: 'ABSENT / ABSENT', working: 'ABSENT', main: 'ABSENT', notice: false },
  { name: 'ABSENT / BYTES', working: 'ABSENT', main: small, notice: false },
  { name: 'ABSENT / NOT-A-FILE', working: 'ABSENT', main: 'DIRECTORY', notice: false },
  { name: 'ABSENT / TOO-BIG', working: 'ABSENT', main: huge, notice: false },
  { name: 'BYTES / ABSENT', working: small, main: 'ABSENT', notice: false },
  { name: 'BYTES / BYTES equal', working: small, main: small, notice: false },
  { name: 'BYTES / NOT-A-FILE tree', working: small, main: 'DIRECTORY', notice: false },
  { name: 'BYTES / TOO-BIG (1 MiB + 1)', working: small, main: huge, notice: true },
  { name: 'NOT-A-FILE / ABSENT', working: 'DIRECTORY', main: 'ABSENT', notice: false },
  { name: 'NOT-A-FILE / BYTES', working: 'DIRECTORY', main: small, notice: false },
  {
    name: 'NOT-A-FILE / NOT-A-FILE',
    working: 'DIRECTORY',
    main: 'DIRECTORY',
    notice: false,
  },
  { name: 'NOT-A-FILE / TOO-BIG', working: 'DIRECTORY', main: huge, notice: false },
  { name: 'TOO-BIG / ABSENT', working: huge, main: 'ABSENT', notice: false },
  { name: 'TOO-BIG (1 MiB + 1) / BYTES', working: huge, main: small, notice: true },
  { name: 'TOO-BIG / NOT-A-FILE', working: huge, main: 'DIRECTORY', notice: false },
  { name: 'TOO-BIG / TOO-BIG same huge file', working: huge, main: huge, notice: false },
  { name: 'BYTES differ by one byte', working: changed, main: small, notice: true },
  {
    name: 'CRLF working / LF main equal',
    working: Buffer.from(small.toString().replaceAll('\n', '\r\n')),
    main: small,
    notice: false,
  },
  {
    name: 'LF working / CRLF main equal',
    working: small,
    main: Buffer.from(small.toString().replaceAll('\n', '\r\n')),
    notice: false,
  },
  {
    name: 'invalid UTF-8 0x80 / 0x81 differ',
    working: Buffer.concat([page, Buffer.from([0x80])]),
    main: Buffer.concat([page, Buffer.from([0x81])]),
    notice: true,
  },
  {
    name: 'BOM / none differs',
    working: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), small]),
    main: small,
    notice: true,
  },
  { name: 'unreadable working / BYTES', working: 'UNREADABLE', main: small, notice: false },
  { name: 'symlink loop / BYTES', working: 'LOOP', main: small, notice: false },
  { name: 'BYTES / gitlink', working: small, main: 'GITLINK', notice: false },
  { name: 'BYTES / Git overflow', working: small, main: larger, notice: true },
  { name: 'two different TOO-BIG files', working: huge, main: larger, notice: false },
  {
    name: 'exactly 1 MiB is BYTES / TOO-BIG',
    working: huge.subarray(0, 1024 * 1024),
    main: huge,
    notice: true,
  },
  {
    name: 'bare CR is not normalized',
    working: Buffer.concat([small, Buffer.from('\r')]),
    main: small,
    notice: true,
  },
  {
    name: 'trailing newline differs',
    working: Buffer.concat([small, Buffer.from('\n')]),
    main: small,
    notice: true,
  },
  { name: 'detached HEAD differs', working: changed, main: small, notice: true, detached: true },
  { name: 'missing main stays quiet', working: changed, main: small, notice: false, noMain: true },
  { name: 'no git stays quiet', working: changed, main: small, notice: false, noGit: true },
];

function git(root: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    stdio: 'pipe',
  }).trim();
}

function put(root: string, file: File): void {
  const path = join(root, 'plan/agents.md');
  if (Buffer.isBuffer(file)) writeFileSync(path, file);
  else if (file === 'DIRECTORY') {
    mkdirSync(path);
    writeFileSync(join(path, 'child'), 'tree, not a blob');
  } else if (file === 'UNREADABLE') {
    writeFileSync(path, changed);
    chmodSync(path, 0);
  } else if (file === 'LOOP') symlinkSync('agents.md', path);
}

function product(cell: Cell): string {
  const root = mkdtempSync(join(sandbox, 'product-'));
  fixture.root = root;
  mkdirSync(join(root, 'plan'));
  if (!cell.noGit) {
    git(root, 'init', '-qb', 'main');
    git(root, 'config', 'user.email', 'test@example.test');
    git(root, 'config', 'user.name', 'Test');
    git(root, 'config', 'core.hooksPath', '.no-hooks');
    git(root, 'config', 'core.autocrlf', 'false');
    put(root, cell.main);
    git(root, 'add', '.');
    git(root, 'commit', '--allow-empty', '-qm', 'main fixture');
    if (cell.main === 'GITLINK') {
      git(
        root,
        'update-index',
        '--add',
        '--cacheinfo',
        `160000,${git(root, 'rev-parse', 'HEAD')},plan/agents.md`,
      );
      git(root, 'commit', '-qm', 'gitlink fixture');
    }
    if (cell.noMain) git(root, 'branch', '-m', 'other');
    if (cell.detached) git(root, 'checkout', '--detach', '-q');
  }
  if (!root.startsWith(`${sandbox}${sep}`)) throw new Error('outside sandbox');
  rmSync(join(root, 'plan/agents.md'), { recursive: true, force: true });
  put(root, cell.working);
  return root;
}

beforeAll(() => mkdirSync(sandbox, { recursive: true }));
beforeEach((current) => {
  context = current;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = 0;
});
afterAll(() => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  rmSync(sandbox, { recursive: true, force: true });
});

function removeProduct(root: string): void {
  if (!root.startsWith(`${sandbox}${sep}`)) throw new Error('outside sandbox');
  rmSync(root, { recursive: true, force: true });
}

it.each(
  table.flatMap((cell) =>
    ['en', 'es'].flatMap((locale) => [false, true].map((json) => ({ ...cell, locale, json }))),
  ),
)(
  '$name ($locale, json=$json)',
  async (cell) => {
    if (cell.working === 'UNREADABLE' && process.platform === 'win32')
      context.skip('Windows chmod does not deny file reads');
    if (cell.working === 'LOOP' && process.platform === 'win32')
      context.skip('Windows file symlinks require privileges or Developer Mode');
    const root = product(cell);
    try {
      if (cell.working === 'UNREADABLE') {
        let readable = false;
        try {
          readFileSync(join(root, 'plan/agents.md'));
          readable = true;
        } catch {
          // The permission test applies only when chmod actually denies reads.
        }
        if (readable) context.skip('This user can read files despite chmod 000');
      }
      vi.stubEnv('GIT_CEILING_DIRECTORIES', sandbox);
      vi.stubEnv('LC_ALL', cell.locale);
      vi.spyOn(discovery, 'findAgents').mockResolvedValue([{ id: 'claude', state: 'ready' }]);
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      expect.soft(await agentsDiffer(root)).toBe(cell.notice);
      await who('coding', { json: cell.json });
      const invalid =
        cell.working === 'DIRECTORY' || cell.working === 'UNREADABLE' || cell.working === 'LOOP';
      expect.soft(process.exitCode).toBe(invalid ? 2 : 0);
      const notice =
        cell.locale === 'en'
          ? "plan/agents.md has changes that main does not have; only main's counts"
          : 'plan/agents.md tiene cambios que main no tiene; solo cuenta el archivo guardado en main';
      if (cell.json) {
        const result = JSON.parse(String(log.mock.calls[0]?.[0]));
        if (cell.notice)
          expect.soft(result).toMatchObject({
            agentsDiffer: true,
            notice,
            model_effort_from: 'main',
            work_level_from: 'working',
          });
        else
          for (const key of ['agentsDiffer', 'notice', 'model_effort_from', 'work_level_from'])
            expect.soft(result).not.toHaveProperty(key);
      } else {
        expect
          .soft(log.mock.calls.filter(([line]) => line === notice))
          .toHaveLength(cell.notice ? 1 : 0);
        expect.soft(error.mock.calls.flat().join('\n')).not.toContain(notice);
      }
    } finally {
      if (cell.working === 'UNREADABLE') chmodSync(join(root, 'plan/agents.md'), 0o600);
      removeProduct(root);
    }
  },
  30_000,
);
