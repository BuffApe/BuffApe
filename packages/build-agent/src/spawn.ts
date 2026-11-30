// How a build step runs: one program and its arguments as an array (never a shell line), its
// output streamed to the job's log, and its whole process group stopped on cancel or timeout.
import { spawn } from 'node:child_process';

export interface SpawnOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** Each chunk the step prints, stdout and stderr alike. */
  output: (text: string) => void;
  signal: AbortSignal;
}

/** Runs one step: its exit code, `null` when stopped by a signal. Tests stand in a fake. */
export type Spawn = (argv: readonly string[], options: SpawnOptions) => Promise<number | null>;

const unix = process.platform !== 'win32';

export const spawnStep: Spawn = (argv, { cwd, env, output, signal }) =>
  new Promise((resolve) => {
    // caffeinate keeps the Mac awake for exactly as long as a step runs.
    const [command = '', ...args] =
      process.platform === 'darwin' ? ['caffeinate', '-i', ...argv] : argv;
    const child = spawn(command, args, {
      cwd,
      env,
      detached: unix,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const stop = () => {
      try {
        if (unix && child.pid) process.kill(-child.pid, 'SIGTERM');
        else child.kill();
      } catch {
        child.kill();
      }
    };
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    child.stdout.setEncoding('utf8').on('data', output);
    child.stderr.setEncoding('utf8').on('data', output);
    child.on('error', (error) => {
      output(`${error.message}\n`);
      resolve(127);
    });
    child.on('close', (code) => {
      signal.removeEventListener('abort', stop);
      resolve(code);
    });
  });
