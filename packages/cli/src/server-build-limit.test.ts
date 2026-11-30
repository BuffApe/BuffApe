// A deploy's Docker step past its time limit: stopped with everything it started (on Windows,
// `docker build`'s docker-buildx.exe outlived it and hung the next deploy).
import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { ended } from './commands/server/build.ts';

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("ape deploy: a Docker step's time limit", () => {
  it('stops the process and its children, and says it took too long', async () => {
    // A parent that starts a long-lived child, prints its pid, and waits.
    const child = `setTimeout(() => {}, 60000)`;
    const parent = `const c = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'ignore' }); console.log(c.pid); setTimeout(() => {}, 60000)`;
    const run = spawn(process.execPath, ['-e', parent], { stdio: ['ignore', 'pipe', 'ignore'] });
    const grandchild = await new Promise<number>((resolve) =>
      run.stdout.once('data', (chunk) => resolve(Number(String(chunk).trim()))),
    );
    expect(alive(grandchild)).toBe(true);

    await expect(ended(run, 'docker build', 0.01)).rejects.toThrow(
      'docker build took longer than 0.01 minutes: is Docker running?',
    );
    // Elsewhere the child is stopped with the parent's signal; Windows needs the whole tree.
    if (process.platform === 'win32') expect(alive(grandchild)).toBe(false);
    else process.kill(grandchild);
  });

  it('names the exit code of a step that fails on its own', async () => {
    const run = spawn(process.execPath, ['-e', 'process.exit(3)']);
    await expect(ended(run, 'docker save', 1)).rejects.toThrow(
      'docker save failed (exit code 3); see above.',
    );
  });
});
