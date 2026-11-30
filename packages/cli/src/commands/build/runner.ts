// How `ape build` runs the tools it builds with (pnpm, Expo, Vite, git, Docker, eas). One small
// interface, so the tests stand in for every tool, Docker and Expo's service included.
import { spawnSync } from 'node:child_process';

export interface RunOptions {
  cwd: string;
  /** Added to the environment. */
  env?: Record<string, string>;
  /** Keep stdout and answer it (otherwise the tool's output goes to stderr, never stdout). */
  capture?: boolean;
  /** The person may answer the tool's questions (an Apple login, say): stdin is theirs. */
  interactive?: boolean;
  /** How long it may take before it is stopped. */
  minutes?: number;
}

/** Run one command line through the shell: its exit code (`null` when stopped) and its stdout. */
export type Runner = (
  command: string,
  options: RunOptions,
) => { code: number | null; stdout: string };

/** The real tools. Their output goes to stderr, so `--json` keeps stdout for its one object. */
export const shell: Runner = (command, options) => {
  const result = spawnSync(command, {
    cwd: options.cwd,
    shell: true,
    env: { ...process.env, ...options.env },
    encoding: 'utf8',
    stdio: [
      options.interactive ? 'inherit' : 'ignore',
      options.capture ? 'pipe' : process.stderr,
      process.stderr,
    ],
    timeout: (options.minutes ?? 30) * 60_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  return { code: result.status, stdout: result.stdout ?? '' };
};

/** A path or value on a command line, quoted the same way for sh and cmd. */
export const quote = (value: string) => `"${value}"`;
