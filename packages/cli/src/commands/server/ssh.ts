import { spawn } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { progressOutput } from './deploy-output.ts';

/** Run a command, showing its output as it comes and also returning stdout for structured results. */
export type RemoteRun = (
  command: string,
  input: string | Readable,
) => Promise<string> | Promise<void>;
/** Run a command on the server and answer what it printed (what it says on errors shows). */
export type RemoteRead = (command: string, input: string) => Promise<string>;

/** A step that ended with an exit code other than 0, which says how it ended (`SCRIPT_EXIT`). */
export class StepFailed extends Error {
  override name = 'StepFailed';
  readonly code: number | null;
  constructor(where: string, code: number | null) {
    super(`A step on ${where} failed (exit code ${code}); see above.`);
    this.code = code;
  }
}

/**
 * `ssh`'s arguments: never a prompt (a key, not a password), and a server seen for the first time
 * is remembered, while one whose key changed is refused (OpenSSH's `accept-new`).
 */
export function sshArgs(destination: string, identity: string | undefined, command: string) {
  return [
    '-o',
    'BatchMode=yes',
    '-o',
    'StrictHostKeyChecking=accept-new',
    ...(identity ? ['-i', identity] : []),
    destination,
    command,
  ];
}

/**
 * Where a step's output shows: here as it comes, or on stderr (`--json`, whose stdout is only
 * the answer), or kept to be read.
 */
export type Output = 'show' | 'stderr' | 'keep';

/** One command, its input from a string or a stream, its output shown or kept. */
function run(
  program: string,
  args: string[],
  where: string,
  input: string | Readable,
  output: Output,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let out = '';
    const progress = progressOutput((text) => {
      if (output !== 'keep') (output === 'stderr' ? process.stderr : process.stdout).write(text);
    });
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      out += chunk;
      progress.data(chunk);
    });
    child.stdout?.on('end', () => progress.end());
    child.on('error', () => reject(new Error(`${program} is not installed, or not on the PATH.`)));
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new StepFailed(where, code))));
    const stdin = child.stdin as Writable;
    stdin.on('error', () => {});
    if (typeof input === 'string') return void stdin.end(input);
    input.on('error', (error) => {
      child.kill();
      reject(error);
    });
    input.pipe(stdin);
  });
}

/** Commands on `destination` over the computer's own `ssh`. */
export function ssh(destination: string, identity?: string, output: Output = 'show'): RemoteRun {
  return (command, input) =>
    run('ssh', sshArgs(destination, identity, command), destination, input, output);
}

/** A command on `destination` whose output is the answer. */
export function sshRead(destination: string, identity?: string): RemoteRead {
  return (command, input) =>
    run('ssh', sshArgs(destination, identity, command), destination, input, 'keep');
}

/** The same commands on this machine (`ape deploy --local`): as `ssh` would run them there. */
export function here(output: Output = 'show'): { run: RemoteRun; read: RemoteRead } {
  return {
    run: (command, input) => run('sh', ['-c', command], 'this machine', input, output),
    read: (command, input) => run('sh', ['-c', command], 'this machine', input, 'keep'),
  };
}
