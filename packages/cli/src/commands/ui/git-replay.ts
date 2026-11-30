import type { GitRead } from '../prototype/report.ts';
import { hostGit, hostGitBuffer, localGitEnv } from '../safe-git.ts';

const bounds = { timeout: 10_000, env: localGitEnv };
/** Blobs are read as bytes (a hash is taken of them); every other answer is text. */
const raw = (args: readonly string[]) => args[0] === 'show' || args[0] === 'cat-file';
const fetched = async (cwd: string, args: string[]): Promise<Buffer> =>
  raw(args)
    ? hostGitBuffer(cwd, args, bounds)
    : Buffer.from(await hostGit(cwd, args, bounds), 'utf8');
const MOST_ROUNDS = 40;
/** A round's commands run together, never more than this many Git processes at once. */
const AT_ONCE = 4;

type Held = { bytes: Buffer } | { failure: unknown };

/**
 * Runs checks written against a synchronous Git reader without ever blocking the event loop.
 * Each round runs `check` on the answers fetched so far; a command not fetched yet fails inside the
 * check (whatever it does with that failure is discarded), is recorded, and is fetched with the
 * same 10 s bound as the poll's other reads, all of a round's together. The round that needed
 * nothing new is the answer, and every command in it was answered once. Commands of different
 * rounds are fetched at different moments, so this is not one view of the tree: a command that
 * compares against HEAD can see a newer HEAD than the commit another one named. The poll reads HEAD
 * again after its status, before these replays (see `readSnapshotCheckout`), and a record checks the
 * source again.
 */
export async function withoutBlocking<T>(
  check: (read: GitRead) => T,
  fetch: (cwd: string, args: string[]) => Promise<Buffer> = fetched,
): Promise<T> {
  const held = new Map<string, Held>();
  const key = (cwd: string, args: string[]) => [cwd, ...args].join('\0');
  for (let round = 0; round < MOST_ROUNDS; round++) {
    const wanted = new Map<string, [string, string[]]>();
    const read: GitRead = (cwd, args) => {
      const answer = held.get(key(cwd, args));
      if (!answer) {
        wanted.set(key(cwd, args), [cwd, args]);
        throw new Error('Git has not answered yet');
      }
      if ('failure' in answer) throw answer.failure;
      return answer.bytes;
    };
    // A check names the commands it will need whatever the next answer says, so one round fetches them.
    read.want = (cwd, args) => {
      if (!held.has(key(cwd, args))) wanted.set(key(cwd, args), [cwd, args]);
    };
    let result: { value: T } | { failure: unknown };
    try {
      result = { value: check(read) };
    } catch (failure) {
      result = { failure };
    }
    if (!wanted.size) {
      if ('failure' in result) throw result.failure;
      return result.value;
    }
    const queue = [...wanted];
    await Promise.all(
      Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          const [name, [cwd, args]] = next;
          try {
            held.set(name, { bytes: await fetch(cwd, args) });
          } catch (failure) {
            held.set(name, { failure });
          }
        }
      }),
    );
  }
  throw new Error('Git read too many times');
}
