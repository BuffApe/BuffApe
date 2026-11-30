import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MigrationCreateError } from '../../migrate-create-messages.ts';

export interface MigrationWrite {
  checkout: string;
  parts: string[];
  name: string;
  sql: { up: string; down: string };
}

/** A separate process can pin its cwd without changing Studio's other requests. */
export function writeTurnMigration(input: MigrationWrite, signal: AbortSignal): Promise<string> {
  const suffix = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
  const script = fileURLToPath(new URL(`./migration-file-worker.${suffix}`, import.meta.url));
  return new Promise((resolve, reject) => {
    const failed = () => reject(new MigrationCreateError('migration.create.failed'));
    const child = fork(script, [], {
      cwd: input.checkout,
      env: {},
      execArgv: [],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      windowsHide: true,
      signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    });
    let answer: unknown;
    child.on('error', () => {});
    child.once('message', (value: unknown) => {
      answer = value;
    });
    child.once('close', (code) => {
      if (code !== 0) return failed();
      if (answer === 'outside') reject(new MigrationCreateError('migration.create.worktree'));
      else if (typeof answer === 'string' && /^\d{4,}-[a-z0-9-]+\.ts$/.test(answer))
        resolve([...input.parts, answer].join('/'));
      else failed();
    });
    child.send(input, (error) => {
      if (error) child.kill();
    });
  });
}
