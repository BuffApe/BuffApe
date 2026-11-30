import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { MAIN_REF } from './main-ref.ts';

const exec = promisify(execFile);
export const AGENTS_FILE_LIMIT = 1024 * 1024;
export type AgentsFileBytes = Buffer | 'ABSENT' | 'NOT-A-FILE' | 'TOO-BIG';

async function git(root: string, args: string[]): Promise<AgentsFileBytes> {
  try {
    const { stdout } = await exec('git', ['--no-optional-locks', '--no-replace-objects', ...args], {
      cwd: root,
      encoding: 'buffer',
      windowsHide: true,
      timeout: 10_000,
      maxBuffer: AGENTS_FILE_LIMIT + 1,
    });
    return stdout.length > AGENTS_FILE_LIMIT ? 'TOO-BIG' : stdout;
  } catch (error) {
    // Stderr is bounded and discarded; its overflow never measures the file.
    const failure = error as NodeJS.ErrnoException & { stdout?: Buffer };
    return failure.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' &&
      failure.message === 'stdout maxBuffer length exceeded' &&
      Buffer.isBuffer(failure.stdout) &&
      failure.stdout.length > AGENTS_FILE_LIMIT
      ? 'TOO-BIG'
      : 'NOT-A-FILE';
  }
}

/** One committed contents read, shared by launch, who's settings and the difference notice. */
export async function mainAgentsFile(root: string): Promise<AgentsFileBytes> {
  // ./ keeps the path relative to the product, including products in a repository subfolder.
  const path = `${MAIN_REF}:./plan/agents.md`;
  const type = await git(root, ['cat-file', '-t', path]);
  if (!Buffer.isBuffer(type)) return type;
  if (!type.equals(Buffer.from('blob\n'))) return 'NOT-A-FILE';
  return git(root, ['show', path]);
}
