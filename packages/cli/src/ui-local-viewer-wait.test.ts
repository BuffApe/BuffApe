// A studio request never waits for the Git identity past a short bound, an identity Git could not
// give is read again later (at most once every 30 s), and one with an email is kept.
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as safeGit from './commands/safe-git.ts';
import { localViewer, PERSON_RETRY_MS, startLocalViewer } from './commands/ui/local-viewer.ts';

vi.mock('./commands/safe-git.ts', async (original) => {
  const actual = await original<typeof safeGit>();
  return { ...actual, hostGit: vi.fn(actual.hostGit) };
});

const hostGit = vi.mocked(safeGit.hostGit);
/** The next identity read is held: it answers when the test calls the returned function. */
function heldRead(): (text: string) => void {
  let answer: (text: string) => void = () => {};
  hostGit.mockImplementationOnce(
    () =>
      new Promise<string>((done) => {
        answer = done;
      }),
  );
  return (text) => answer(text);
}

let root: string;
beforeEach(async () => {
  hostGit.mockClear();
  root = await mkdtemp(join(tmpdir(), 'local-viewer-wait-'));
  // safe-git drops inherited GIT_* settings: an empty home keeps this person's identity out.
  for (const home of ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME']) vi.stubEnv(home, root);
  execFileSync('git', ['init', '-q'], { cwd: root });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});
const git = (...args: string[]) => execFileSync('git', args, { cwd: root });
const local = { name: 'machine-user', role: 'owner', rights: 'all' as const, own: true };

it('names no one by Git when the studio never started the read', async () => {
  git('config', 'user.email', 'person@example.test');
  expect(await localViewer(root, local)).toEqual(local);
  expect(hostGit).not.toHaveBeenCalled();
});

it('answers without the identity when the read outlasts the bound, and names the person later', async () => {
  const answer = heldRead();
  startLocalViewer(root);
  const started = performance.now();
  // The read never ends on its own: only the bound lets the request answer.
  expect(await localViewer(root, local, { waitMs: 50 })).toEqual(local);
  expect(performance.now() - started).toBeLessThan(5_000);
  answer('user.name Person Example\nuser.email person@example.test\n');
  expect(await localViewer(root, local, { waitMs: 50 })).toMatchObject({
    name: 'Person Example',
    email: 'person@example.test',
  });
  expect(hostGit).toHaveBeenCalledTimes(1);
});

it('reads a failed or emailless identity again after 30 s, then keeps the one it finds', async () => {
  let clock = 1_000;
  const options = { waitMs: 60_000, now: () => clock };
  hostGit.mockRejectedValueOnce(new Error('timed out'));
  startLocalViewer(root, options.now);
  expect(await localViewer(root, local, options)).toEqual(local);
  // The person sets an email: it shows once 30 s have passed since the last read, not before.
  git('config', 'user.email', 'person@example.test');
  clock += PERSON_RETRY_MS - 1;
  expect(await localViewer(root, local, options)).toEqual(local);
  expect(hostGit).toHaveBeenCalledTimes(1);
  clock += 1;
  expect((await localViewer(root, local, options))?.email).toBe('person@example.test');
  expect(hostGit).toHaveBeenCalledTimes(2);
  // Found is kept: Git is not asked again, however long the studio runs.
  git('config', 'user.email', 'other@example.test');
  clock += 10 * PERSON_RETRY_MS;
  expect((await localViewer(root, local, options))?.email).toBe('person@example.test');
  expect(hostGit).toHaveBeenCalledTimes(2);
});

it('reads again when Git gave a name but no email', async () => {
  let clock = 0;
  const options = { waitMs: 60_000, now: () => clock };
  git('config', 'user.name', 'Person Example');
  startLocalViewer(root, options.now);
  expect(await localViewer(root, local, options)).toEqual({ ...local, name: 'Person Example' });
  git('config', 'user.email', 'person@example.test');
  clock += PERSON_RETRY_MS;
  expect(await localViewer(root, local, options)).toMatchObject({ email: 'person@example.test' });
  expect(hostGit).toHaveBeenCalledTimes(2);
});
