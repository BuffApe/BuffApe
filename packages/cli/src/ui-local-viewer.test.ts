// On `ape ui` the studio names its viewer by the repository's Git identity, so a choice made for
// this person (its `by` is their `user.email`) reads "for you" and a teammate's names the teammate.
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StudioState } from '@buffcore/contracts/workbench';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { localIdentity } from './commands/ui/host.ts';
import { localViewer, startLocalViewer } from './commands/ui/local-viewer.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'local-viewer-'));
  // Only the repository's own settings count, never this person's global Git identity. The read goes
  // through safe-git, which drops every inherited GIT_* setting: git finds no home config instead.
  for (const home of ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME']) vi.stubEnv(home, root);
  execFileSync('git', ['init', '-q'], { cwd: root });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});
const git = (...args: string[]) => execFileSync('git', args, { cwd: root });
const local = { name: 'machine-user', role: 'owner', rights: 'all' as const, own: true };
// A loaded machine can be slow to start git: these cases wait for the read itself.
const settled = { waitMs: 60_000 };

it('names the local viewer by Git user.email and user.name, kept once found', async () => {
  git('config', 'user.email', 'person@example.test');
  git('config', 'user.name', 'Person Example');
  startLocalViewer(root);
  expect(await localViewer(root, local, settled)).toEqual({
    ...local,
    name: 'Person Example',
    email: 'person@example.test',
  });
  git('config', 'user.email', 'other@example.test');
  expect((await localViewer(root, local, settled))?.email).toBe('person@example.test');
});

it('keeps the viewer as it was when Git names no one, or no email a viewer can carry', async () => {
  startLocalViewer(root);
  expect(await localViewer(root, local, settled)).toEqual(local);
  const other = await mkdtemp(join(tmpdir(), 'local-viewer-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: other });
    execFileSync('git', ['config', 'user.email', 'not an email'], { cwd: other });
    startLocalViewer(other);
    expect(await localViewer(other, local, settled)).toEqual(local);
  } finally {
    await rm(other, { recursive: true, force: true });
  }
  expect(await localViewer(root, undefined)).toBeUndefined();
});

it('shows the Git-named viewer on a local studio and the signed-in one when hosted', async () => {
  git('config', 'user.email', 'person@example.test');
  const state = async () =>
    ({
      product: { name: 'Fixture', branch: 'main' },
      agents: { file: null, found: [] },
      stack: { state: 'stopped', app: '', admin: '', api: '' },
      runs: {},
    }) as unknown as StudioState;
  // As `ape ui` does at its start, so the route's own short wait finds the read done.
  startLocalViewer(root);
  await localViewer(root, localIdentity().viewer, settled);
  const route = studioRoutes(root, state).find((entry) => entry.path === '/api/studio');
  if (!route) throw new Error('no studio route');
  const read = async (request: Partial<UiRequest>) =>
    ((await route.handle(request as UiRequest)) as { body: StudioState }).body.viewer;
  expect(await read({ identity: localIdentity() })).toMatchObject({
    email: 'person@example.test',
    own: true,
  });
  const hosted = { name: 'Signed In', role: 'owner', rights: 'all' as const };
  expect(await read({ identity: { viewer: hosted }, hosted: true })).toEqual(hosted);
});
