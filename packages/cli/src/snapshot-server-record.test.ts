import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import {
  holdsPath,
  processTable,
  processTrees,
  reapable,
  reapServers,
  recordServers,
  type ServerProcess,
  serverTrees,
} from './commands/prototype/snapshot-server-record.ts';

const checkout = 'C:\\work\\product';
const vite = 'node C:/work/product/admin/node_modules/vite/bin/vite.js --port 5173';
const entry = (pid: number, start: string, command = vite, parent = 1): ServerProcess => ({
  pid,
  parent,
  start,
  command,
});

let dir = '';
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = '';
});

it('stops a recorded process only while its id, start time and command line all still match', () => {
  const recorded = [
    entry(10, '100'),
    entry(11, '100'),
    entry(12, '100'),
    entry(13, '100', 'bash -c "vite --port 5173"'),
    entry(14, ''),
    entry(15, '100'),
  ];
  const now = [
    entry(10, '100'),
    // The id went to another process: a different start time, or the same one with another command.
    entry(11, '200'),
    entry(12, '100', 'node C:/other/vite.js'),
    // Its line does not hold this checkout.
    entry(13, '100', 'bash -c "vite --port 5173"'),
    entry(14, ''),
  ];
  expect(reapable(recorded, now, checkout)).toEqual([10]);
});

it('never kills a recorded process whose id the system gave to another one', async () => {
  dir = mkdtempSync(join(tmpdir(), 'ape-servers-'));
  const file = join(dir, 'servers.json');
  recordServers(file, [entry(4242, '100')]);
  const kill = vi.fn();
  const table = async () => [entry(4242, '999', 'C:\\Windows\\explorer.exe')];
  expect(await reapServers(file, checkout, table, kill)).toEqual([]);
  expect(kill).not.toHaveBeenCalled();
  expect(existsSync(file)).toBe(false);
});

it('keeps the record when the process table cannot be read', async () => {
  dir = mkdtempSync(join(tmpdir(), 'ape-servers-'));
  const file = join(dir, 'servers.json');
  writeFileSync(file, JSON.stringify([entry(4242, '100')]));
  const kill = vi.fn();
  await reapServers(file, checkout, () => Promise.reject(new Error('no table')), kill);
  expect(kill).not.toHaveBeenCalled();
  expect(existsSync(file)).toBe(true);
});

it('really stops a recorded server tree of this checkout, and leaves a live process it does not match', async () => {
  dir = mkdtempSync(join(tmpdir(), 'ape-servers-'));
  const file = join(dir, 'servers.json');
  // A stand-in server whose command line holds the checkout's folder, as a dev server's does.
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', dir], {
    stdio: 'ignore',
  });
  const exited = new Promise((done) => child.once('exit', done));
  try {
    const pid = child.pid as number;
    await vi.waitFor(
      async () => expect((await processTable()).some((p) => p.pid === pid)).toBe(true),
      {
        timeout: 20_000,
      },
    );
    const table = await processTable();
    const tree = serverTrees(table, [pid]);
    expect(tree.map((p) => p.pid)).toContain(pid);
    // This test's own process, recorded with another start time: the id now belongs to someone else.
    const self = table.find((p) => p.pid === process.pid) as ServerProcess;
    recordServers(file, [
      ...tree,
      { ...self, start: `${self.start}1`, command: `${self.command} ${dir}` },
    ]);
    expect(await reapServers(file, dir)).toEqual([pid]);
    await exited;
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
    expect(existsSync(file)).toBe(false);
  } finally {
    child.kill();
  }
}, 60_000);

it('never takes a process whose dead parent id was given to a later process as its child', () => {
  // 30 ran under a parent that died; the id 20 then went to a later process, the server's root.
  const table = [
    entry(20, '500', 'cmd.exe', 1),
    entry(21, '510', vite, 20),
    entry(30, '100', 'node C:/work/product/app/node_modules/expo/bin/cli', 20),
    entry(31, '120', 'node worker', 30),
  ];
  expect([...processTrees(table, [20])].sort()).toEqual([20, 21]);
  expect(serverTrees(table, [20]).map((p) => p.pid)).toEqual([20, 21]);
});

it('matches the checkout path only as a whole folder name', () => {
  const snap = String.raw`C:\work\snap`;
  expect(holdsPath(String.raw`node C:\work\snap\admin\vite.js`, snap)).toBe(true);
  expect(holdsPath('node "C:/work/snap" dev', snap)).toBe(true);
  expect(holdsPath(String.raw`node C:\work\snap-speed\admin\vite.js`, snap)).toBe(false);
  expect(holdsPath('node C:/work/snap-speed/admin/vite.js', snap)).toBe(false);
  const other = entry(9, '1', 'node C:/work/snap-speed/x.js');
  expect(reapable([other], [other], snap)).toEqual([]);
});
