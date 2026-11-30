import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  devRecordFile,
  owner,
  type Proc,
  readWindowsProcesses,
  recorded,
  refuseWhileDev,
  startedFrom,
  stop,
} from './commands/stop.ts';

// The chain Windows shows for `pnpm dev` run from an agent's shell: shells and pnpm in between,
// the agent's own process on top.
const table: Proc[] = [
  { pid: 1, ppid: 0, command: String.raw`claude.exe --add-dir C:\Work\Product` },
  { pid: 9, ppid: 1, command: 'bash.exe -c "ape dev"' },
  { pid: 10, ppid: 9, command: 'sh.exe /c/Work/Product/node_modules/.bin/ape dev' },
  {
    pid: 11,
    ppid: 10,
    command: 'node.exe C:/Work/Product/node_modules/.bin/../@buffcore/cli/bin/ape.mjs dev',
  },
  { pid: 12, ppid: 11, command: 'cmd.exe /d /s /c "pnpm exec tsx watch src/server.ts"' },
  {
    pid: 13,
    ppid: 12,
    command: String.raw`node "C:\Work\Product\node_modules\.bin\..\tsx\dist\cli.mjs" "watch"`,
  },
  {
    pid: 14,
    ppid: 13,
    command: String.raw`node.exe --require C:\Work\Product\node_modules\tsx src/server.ts`,
  },
  { pid: 20, ppid: 1, command: 'node C:/Work/Other/node_modules/.bin/expo start --web' },
];

describe('ape stop', () => {
  it("stops the server's ape dev, highest up, so the watcher can't restart the server", () => {
    // `bash -c "ape dev"` (9) is pnpm's script shell: it ends when its child does.
    expect(owner(14, table)).toBe(9);
  });

  it('never climbs past ape dev to the terminal or agent that ran it', () => {
    expect(owner(14, table)).not.toBe(1);
  });

  it('stops only the server when no ape dev started it', () => {
    expect(owner(20, table)).toBe(20);
    expect(owner(99, table)).toBe(99);
  });
});

describe('whose server it is', () => {
  // One machine, three checkouts: Product, Other, and a worktree inside Product's folder.
  const worktree = 'C:/Work/Product/.ape/wt/s12';
  const more: Proc[] = [
    ...table,
    // An agent working in Product (2) starts Other's ape dev; Other's servers run under it.
    { pid: 2, ppid: 0, command: 'node C:/Work/Product/node_modules/.bin/agent --task other' },
    { pid: 30, ppid: 2, command: 'node C:/Work/Other/node_modules/@buffcore/cli/bin/ape.mjs dev' },
    {
      pid: 31,
      ppid: 30,
      command: 'node C:/Work/Other/node_modules/tsx/dist/cli.mjs src/server.ts',
    },
    // A worktree of Product, a checkout of its own.
    { pid: 40, ppid: 1, command: `node ${worktree}/node_modules/@buffcore/cli/bin/ape.mjs dev` },
    { pid: 41, ppid: 40, command: `node ${worktree}/node_modules/vite/bin/vite.js --port 4398` },
    // A server whose parent has gone.
    { pid: 50, ppid: 999, command: 'node C:/Work/Product/node_modules/vite/bin/vite.js' },
  ];

  it("is this checkout's when its command line, or one up to its ape dev, names the folder", () => {
    // Pid 14's command line has backslashes; the folder may be written either way, in any case.
    expect(startedFrom('C:/Work/Product', 14, more)).toBe(true);
    expect(startedFrom('C:\\Work\\Product', 14, more)).toBe(true);
    expect(startedFrom('c:/work/product', 14, more)).toBe(true);
    expect(startedFrom('C:/Work/Product', 50, more)).toBe(true);
  });

  it('is not when another checkout started it, even under the same agent', () => {
    expect(startedFrom('C:/Work/Product', 31, more)).toBe(false);
    expect(startedFrom('C:/Work/Product', 20, more)).toBe(false);
    // The agent above ape dev (2) names Product, and does not count.
    expect(startedFrom('C:/Work/Other', 31, more)).toBe(true);
  });

  it('is not when a checkout nested in this one started it', () => {
    expect(startedFrom('C:/Work/Product', 41, more)).toBe(false);
    expect(startedFrom(worktree, 41, more)).toBe(true);
    expect(startedFrom(worktree, 14, more)).toBe(false);
  });

  it('is not when the process is gone', () => {
    expect(startedFrom('C:/Work/Product', 99, more)).toBe(false);
  });
});

describe('readWindowsProcesses', () => {
  it('reads a command line that holds a raw control character', () => {
    const json =
      '[{"ProcessId":7,"ParentProcessId":1,"CommandLine":"node a\u0007b.js"},{"ProcessId":8,"ParentProcessId":7,"CommandLine":null}]';
    expect(readWindowsProcesses(json)).toEqual([
      { pid: 7, ppid: 1, command: 'node a b.js' },
      { pid: 8, ppid: 7, command: '' },
    ]);
  });
});

describe('what ape dev recorded', () => {
  const record = {
    pid: 11,
    children: [
      { pid: 12, command: 'pnpm exec tsx watch src/server.ts' },
      { pid: 60, command: 'pnpm exec tsx src/worker.ts' },
      { pid: 61, command: 'pnpm exec tsx src/other.ts' },
    ],
  };
  const live: Proc[] = [
    ...table,
    // The worker's shell, whose ape dev was closed with its terminal: no parent, no port.
    { pid: 60, ppid: 999, command: 'cmd.exe /d /s /c "pnpm exec tsx src/worker.ts"' },
    // A process id Windows gave to something else since.
    { pid: 61, ppid: 1, command: 'notepad.exe' },
  ];

  it('is still running when its process holds its command', () => {
    expect(recorded(record, live)).toEqual([11, 12, 60]);
  });

  it('is nothing without a record, or once its processes are gone', () => {
    expect(recorded(undefined, live)).toEqual([]);
    expect(recorded(record, [])).toEqual([]);
  });
});

// Real processes: a stand-in `ape dev` and a worker it started, whose `ape dev` then ends (its
// terminal closed), so nothing above the worker says whose it is but the record.
describe('ape stop, on real processes', () => {
  it('stops a worker that holds no port, refusing ape add until then', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ape-stop-'));
    const alive = (pid: number) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    const forever = 'setInterval(() => {}, 1000);\n';
    writeFileSync(join(root, 'buffcore.config.ts'), 'export default {};\n');
    writeFileSync(
      join(root, '.env'),
      [
        'DATABASE_URL=postgres://localhost:4932/none',
        'REDIS_URL=redis://localhost:4979',
        `APE_AUTH_SECRET=${'s'.repeat(48)}`,
        `APE_ENCRYPTION_KEY=${Buffer.alloc(32).toString('base64')}`,
        'APE_API_PORT=4990',
        'APE_API_URL=http://localhost:4990',
        'APE_ADMIN_URL=http://localhost:4991',
        'APE_APP_URL=http://localhost:4992',
      ].join('\n'),
    );
    writeFileSync(join(root, 'ape.mjs'), forever);
    const pidFile = join(root, 'worker.pid');
    writeFileSync(
      join(root, 'worker.mjs'),
      `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(pidFile)}, String(process.pid));\n${forever}`,
    );
    const dev = spawn(process.execPath, [join(root, 'ape.mjs'), 'dev'], { stdio: 'ignore' });
    const command = `node ${join(root, 'worker.mjs')}`;
    const worker = spawn(command, { shell: true, stdio: 'ignore' });
    mkdirSync(join(root, '.ape'));
    writeFileSync(
      devRecordFile(root),
      JSON.stringify({ pid: dev.pid, children: [{ pid: worker.pid, command }] }),
    );
    await vi.waitFor(() => expect(existsSync(pidFile)).toBe(true), { timeout: 10_000 });
    const grandchild = Number(readFileSync(pidFile, 'utf8'));
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      expect(() => refuseWhileDev(root, 'add')).toThrow(
        /ape dev is running: stop it first \(ape stop/,
      );
      dev.kill();
      await stop();
      expect(log.mock.calls[0]?.[0]).toMatch(/^Stopped: /);
      expect(alive(grandchild)).toBe(false);
      expect(existsSync(devRecordFile(root))).toBe(false);
      expect(() => refuseWhileDev(root, 'add')).not.toThrow();
    } finally {
      vi.restoreAllMocks();
      for (const pid of [dev.pid, worker.pid, grandchild]) if (pid && alive(pid)) process.kill(pid);
      rmSync(root, { recursive: true, force: true });
    }
  }, 60_000);
});
