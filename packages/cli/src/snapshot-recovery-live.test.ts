import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import {
  inSnapshotFolder,
  recoverSnapshots,
  snapshotRunFolder,
} from './commands/prototype/snapshot-storage.ts';
import { snapshotEnvironment } from './test/snapshot-runner.ts';

const storage = new URL('./commands/prototype/snapshot-storage.ts', import.meta.url).href;
const id = '11111111-1111-1111-1111-111111111111';
const otherId = '99999999-9999-9999-9999-999999999999';
const commit = 'aaaaaaa';
const roots: string[] = [];
vi.setConfig({ testTimeout: 20_000 });
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'sn4-'));
  roots.push(dir);
  const report = JSON.stringify({
    commit,
    createdAt: '2026-11-15T00:00:00Z',
    scenes: [],
    problems: [],
  });
  const put = (folder: string, photo: string) => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'report.json'), report);
    writeFileSync(join(folder, 'photo.png'), photo);
  };
  return { dir, report, put };
}

it('leaves a live publisher in its rename gap alone so the completed replacement publishes', async () => {
  const f = fixture();
  f.put(join(f.dir, commit), 'OLD');
  const gap = join(f.dir, 'gap');
  const resume = join(f.dir, 'resume');
  const script = `
    const fs = require('node:fs');
    const { join } = require('node:path');
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      rename(from, to);
      if (to.endsWith('previous')) {
        fs.writeFileSync(${JSON.stringify(gap)}, 'gap');
        while (!fs.existsSync(${JSON.stringify(resume)}))
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
      }
    };
    require('node:module').syncBuiltinESMExports();
    (async () => {
      const { inSnapshotFolder } = await import(${JSON.stringify(storage)});
      await inSnapshotFolder(${JSON.stringify(f.dir)}, ${JSON.stringify(commit)}, ${JSON.stringify(id)}, async out => {
        fs.writeFileSync(join(out, 'report.json'), ${JSON.stringify(f.report)});
        fs.writeFileSync(join(out, 'photo.png'), 'NEW');
      });
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `;
  const child = spawn(process.execPath, ['--import', 'tsx', '-e', script], {
    env: snapshotEnvironment(),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errors = '';
  child.stderr.on('data', (chunk) => {
    errors += chunk;
  });
  const closed = new Promise<number | null>((resolve, reject) => {
    child.once('close', resolve);
    child.once('error', reject);
  });
  try {
    await vi.waitFor(() => expect(existsSync(gap)).toBe(true), { timeout: 10_000 });
    const privateDir = join(f.dir, `${commit}.run-${id}.${child.pid}`);
    expect(readFileSync(join(privateDir, 'previous/photo.png'), 'utf8')).toBe('OLD');
    recoverSnapshots(f.dir);
    const deferred = !existsSync(join(f.dir, commit));
    writeFileSync(resume, 'resume');
    expect(await closed, errors).toBe(0);
    expect(deferred).toBe(true);
    expect(readFileSync(join(f.dir, commit, 'photo.png'), 'utf8')).toBe('NEW');
    expect(readFileSync(join(f.dir, commit, 'report.json'), 'utf8')).toBe(f.report);
    expect(existsSync(privateDir)).toBe(false);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await closed;
  }
});

it.each([undefined, id])(
  'defers a commit with another live writer even when stoppedId is %s',
  (stoppedId) => {
    const f = fixture();
    const first = join(f.dir, `${commit}.run-${id}.${process.pid}`);
    const other = join(f.dir, `${commit}.run-${otherId}.${process.pid}`);
    f.put(join(first, 'previous'), 'FIRST');
    f.put(join(other, 'snapshot'), 'OTHER');
    recoverSnapshots(f.dir, stoppedId);
    expect(existsSync(join(f.dir, commit))).toBe(false);
    expect(readFileSync(join(first, 'previous/photo.png'), 'utf8')).toBe('FIRST');
    expect(readFileSync(join(other, 'snapshot/photo.png'), 'utf8')).toBe('OTHER');
  },
);

it('restores a deliberately stopped run despite its still-live PID', () => {
  const f = fixture();
  const run = join(f.dir, `${commit}.run-${id}.${process.pid}`);
  f.put(join(run, 'previous'), 'OLD');
  recoverSnapshots(f.dir, id);
  expect(readFileSync(join(f.dir, commit, 'photo.png'), 'utf8')).toBe('OLD');
  expect(existsSync(run)).toBe(false);
});

it('recovers and cleans an old folder even when its owner PID is alive', () => {
  const f = fixture();
  const run = join(f.dir, `${commit}.run-${id}.${process.pid}`);
  f.put(join(run, 'previous'), 'OLD');
  const earlier = new Date(Date.now() - 11 * 60 * 1000);
  utimesSync(run, earlier, earlier);
  recoverSnapshots(f.dir);
  expect(readFileSync(join(f.dir, commit, 'photo.png'), 'utf8')).toBe('OLD');
  expect(readFileSync(join(f.dir, commit, 'report.json'), 'utf8')).toBe(f.report);
  expect(existsSync(run)).toBe(false);
});

it.each(['alive', 'EPERM'] as const)(
  'defers a fresh %s owner only until ten missed heartbeats',
  (owner) => {
    const f = fixture();
    const run = join(f.dir, `${commit}.run-${id}.${process.pid}`);
    f.put(join(run, 'previous'), 'OLD');
    const now = Date.now();
    utimesSync(run, new Date(now), new Date(now));
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 9 * 60 * 1000);
    const kill = process.kill.bind(process);
    vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
      if (pid === process.pid && signal === 0 && owner === 'EPERM')
        throw Object.assign(new Error('Foreign owner'), { code: 'EPERM' });
      return kill(pid, signal);
    });
    recoverSnapshots(f.dir);
    expect(existsSync(join(f.dir, commit))).toBe(false);
    expect(readFileSync(join(run, 'previous/photo.png'), 'utf8')).toBe('OLD');
    clock.mockReturnValue(now + 10 * 60 * 1000 + 1);
    recoverSnapshots(f.dir);
    expect(readFileSync(join(f.dir, commit, 'photo.png'), 'utf8')).toBe('OLD');
    expect(readdirSync(f.dir)).toEqual([commit]);
  },
);

it('keeps nested output safe from another process after 45 minutes of live heartbeats', async () => {
  const f = fixture();
  f.put(join(f.dir, commit), 'OLD');
  vi.useFakeTimers({ toFake: ['Date'] });
  const start = Date.now();
  const intervals = vi.spyOn(globalThis, 'setInterval');
  let release!: () => void;
  let entered!: () => void;
  let output = '';
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const writing = inSnapshotFolder(f.dir, commit, id, async (out) => {
    output = out;
    f.put(out, 'NEW');
    entered();
    await gate;
  });
  const observed = writing.then(
    () => undefined,
    (error: Error) => error,
  );
  try {
    await ready;
    const beat = intervals.mock.calls[0]?.[0];
    for (let minute = 1; minute <= 45; minute++) {
      vi.setSystemTime(start + minute * 60_000);
      // Advance the registered real timer without waiting; await each real filesystem touch.
      if (beat) await beat();
      writeFileSync(join(output, 'photo.png'), 'NEW');
    }
    const script = `
      Date.now = () => ${Date.now()};
      import(${JSON.stringify(storage)}).then(({ recoverSnapshots }) => {
        recoverSnapshots(${JSON.stringify(f.dir)});
      }).catch(error => { console.error(error); process.exitCode = 1; });
    `;
    const reader = spawnSync(process.execPath, ['--import', 'tsx', '-e', script], {
      env: snapshotEnvironment(),
      windowsHide: true,
      encoding: 'utf8',
      timeout: 15_000,
    });
    expect(reader.error, reader.stderr).toBeUndefined();
    expect(reader.status, reader.stderr).toBe(0);
    expect(readFileSync(join(output, 'photo.png'), 'utf8')).toBe('NEW');
  } finally {
    release();
    await observed;
  }
  expect(await observed).toBeUndefined();
  expect(readFileSync(join(f.dir, commit, 'photo.png'), 'utf8')).toBe('NEW');
});

it.each(['passed', 'failed'] as const)(
  'clears its unref heartbeat when a run %s and exits naturally',
  (outcome) => {
    const f = fixture();
    const script = `
    const fs = require('node:fs');
    const { join } = require('node:path');
    const interval = global.setInterval;
    const clear = global.clearInterval;
    const timers = [];
    const cleared = [];
    let liveRef;
    let touched;
    global.setInterval = (...args) => {
      const timer = interval(...args);
      timers.push({ timer, beat: args[0], delay: args[1] });
      return timer;
    };
    global.clearInterval = timer => { cleared.push(timer); clear(timer); };
    (async () => {
      const { inSnapshotFolder } = await import(${JSON.stringify(storage)});
      let error;
      try {
        await inSnapshotFolder(${JSON.stringify(f.dir)}, ${JSON.stringify(commit)}, ${JSON.stringify(id)}, async out => {
          fs.writeFileSync(join(out, 'report.json'), ${JSON.stringify(f.report)});
          fs.writeFileSync(join(out, 'photo.png'), 'NEW');
          liveRef = timers[0]?.timer.hasRef();
          // A vanished folder makes a heartbeat fail: that failure must stay harmless.
          fs.rmSync(out, { recursive: true });
          fs.rmSync(join(out, '..'), { recursive: true });
          if (timers[0]) { await timers[0].beat(); touched = true; }
          fs.mkdirSync(out, { recursive: true });
          fs.writeFileSync(join(out, 'report.json'), ${JSON.stringify(f.report)});
          if (${JSON.stringify(outcome)} === 'failed') throw new Error('fixture stop');
        });
      } catch (caught) { error = caught.message; }
      console.log(JSON.stringify({ created: timers.length, liveRef, touched,
        delay: timers[0]?.delay, cleared: timers.filter(({ timer }) => cleared.includes(timer)).length, error }));
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `;
    const child = spawnSync(process.execPath, ['--import', 'tsx', '-e', script], {
      env: snapshotEnvironment(),
      windowsHide: true,
      encoding: 'utf8',
      timeout: 15_000,
    });
    expect(child.error, child.stderr).toBeUndefined();
    expect(child.status, child.stderr).toBe(0);
    expect(JSON.parse(child.stdout)).toEqual({
      created: 1,
      liveRef: false,
      touched: true,
      delay: 60_000,
      cleared: 1,
      ...(outcome === 'failed' ? { error: 'fixture stop' } : {}),
    });
  },
);

it.each(['passed', 'failed'] as const)(
  'a same-process %s run releases ownership while another run is live',
  async (outcome) => {
    const f = fixture();
    f.put(join(f.dir, commit), 'OLD');
    let releaseFirst!: () => void;
    let releaseOther!: () => void;
    let firstReady!: () => void;
    let otherReady!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const otherGate = new Promise<void>((resolve) => {
      releaseOther = resolve;
    });
    const enteredFirst = new Promise<void>((resolve) => {
      firstReady = resolve;
    });
    const enteredOther = new Promise<void>((resolve) => {
      otherReady = resolve;
    });
    const first = inSnapshotFolder(f.dir, commit, id, async (out) => {
      f.put(out, 'FIRST');
      firstReady();
      await firstGate;
      if (outcome === 'failed') throw new Error('First stopped');
    });
    const observedFirst = first.then(
      () => 'passed',
      (error: Error) => error.message,
    );
    await enteredFirst;
    const other = inSnapshotFolder(f.dir, commit, otherId, async (out) => {
      f.put(out, 'OTHER');
      otherReady();
      await otherGate;
      throw new Error('Other stopped');
    });
    const observedOther = other.catch((error: Error) => error.message);
    try {
      await enteredOther;
      releaseFirst();
      expect(await observedFirst).toBe(outcome === 'passed' ? 'passed' : 'First stopped');
      expect(existsSync(snapshotRunFolder(f.dir, commit, id))).toBe(false);
    } finally {
      releaseFirst();
      releaseOther();
      await Promise.all([observedFirst, observedOther]);
    }
    recoverSnapshots(f.dir);
    expect(readFileSync(join(f.dir, commit, 'photo.png'), 'utf8')).toBe(
      outcome === 'passed' ? 'FIRST' : 'OLD',
    );
    expect(readdirSync(f.dir)).toEqual([commit]);
  },
);
