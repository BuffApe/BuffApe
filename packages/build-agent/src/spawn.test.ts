// The real spawner, with Node standing in for the build tools.
import { describe, expect, it } from 'vitest';
import { spawnStep } from './spawn.ts';

const node = (code: string, signal = new AbortController().signal) => {
  let said = '';
  const output = (text: string) => {
    said += text;
  };
  const done = spawnStep([process.execPath, '-e', code], {
    cwd: '.',
    env: process.env,
    output,
    signal,
  });
  return done.then((exit) => ({ exit, said }));
};

describe('a step', () => {
  it('streams stdout and stderr, and answers the exit code', async () => {
    const run = await node(
      'process.stdout.write("out "); process.stderr.write("err"); process.exit(3)',
    );
    expect(run).toEqual({ exit: 3, said: 'out err' });
  });

  it('is stopped when the job is', async () => {
    const stop = new AbortController();
    const running = node('setTimeout(() => {}, 60_000)', stop.signal);
    setTimeout(() => stop.abort('canceled'), 200);
    expect((await running).exit).not.toBe(0);
    stop.abort();
    expect((await node('', stop.signal)).exit).not.toBe(0);
  });

  it('answers 127 for a program that isn’t there', async () => {
    let said = '';
    const signal = new AbortController().signal;
    const exit = await spawnStep(['no-such-build-tool'], {
      cwd: '.',
      env: process.env,
      output: (t) => {
        said += t;
      },
      signal,
    });
    expect(exit).toBe(127);
    expect(said).toMatch(/ENOENT/);
  });
});
