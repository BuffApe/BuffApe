import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import type { Server } from 'node:http';
import { join, resolve, sep } from 'node:path';
import type { StudioState, Viewer } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as readers from './commands/ui/prototype-scenes-read.ts';
import type { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';

const base = resolve('.ape/fu38-access-tests');
const roots: string[] = [];
const servers: Server[] = [];
const actualReader = readers.prototypeSceneReader;
const reads: ReturnType<typeof vi.fn<ReturnType<typeof actualReader>>>[] = [];
beforeEach(() => {
  vi.spyOn(readers, 'prototypeSceneReader').mockImplementation((root) => {
    const read = vi.fn(actualReader(root));
    reads.push(read);
    return read;
  });
});
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  for (const root of roots.splice(0)) {
    if (!root.startsWith(`${base}${sep}case-`)) throw new Error('Unexpected fixture path');
    rmSync(root, { recursive: true, force: true });
  }
  reads.length = 0;
  vi.restoreAllMocks();
});
afterAll(() => {
  if (existsSync(base) && readdirSync(base).length === 0) rmdirSync(base);
});

async function fixture(rights: Viewer['rights'], hosted = true) {
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  roots.push(root);
  mkdirSync(join(root, 'prototype'));
  writeFileSync(
    join(root, 'prototype/scenes.ts'),
    `import { writeFileSync } from 'node:fs';
    writeFileSync('executed', 'project code ran');
    export default { scenes: [{ key: 'console', title: 'Console', surface: 'admin' }] };`,
  );
  const viewer: Viewer = { name: 'Viewer', role: 'owner', rights };
  const run = vi.fn(() => true);
  const stack = new Stack(root, { app: '', admin: '', api: '' });
  const state: StudioState = {
    product: { name: 'Fixture', branch: 'main' },
    agents: { file: null, found: [] },
    stack: stack.info(),
    runs: {},
    seeds: [],
  };
  const server = createUiServer({
    token: 'fixture-token',
    product: 'Fixture',
    script: async () => '',
    stack,
    runner: { cwd: root, all: () => ({}), run } as unknown as Runner,
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    ...(hosted ? { signIn: async () => ({ viewer }) } : {}),
    routes: studioRoutes(root, async () => state),
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const origin = `http://127.0.0.1:${port}`;
  const call = (path: string, body?: unknown, headers: Record<string, string | undefined> = {}) =>
    fetch(`${origin}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: Object.fromEntries(
        Object.entries({ origin, 'x-ape-token': 'fixture-token', ...headers }).filter(
          ([, value]) => value !== undefined,
        ),
      ) as Record<string, string>,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { call, root, read: reads.at(-1), run };
}

describe('scene discovery uses snapshot authority', () => {
  it.each([{ rights: [] }, { rights: ['comment'] }, { rights: ['read:runs'] }] as {
    rights: Viewer['rights'];
  }[])('refuses rights $rights before calling the reader or writing files', async ({ rights }) => {
    const f = await fixture(rights);
    const snapshot = await f.call('/api/run', { id: 'snapshot' });
    const scenes = await f.call('/api/prototype/scenes');
    expect(snapshot.status).toBe(403);
    expect(scenes.status).toBe(403);
    expect(await scenes.json()).toEqual(await snapshot.json());
    expect(f.read).not.toHaveBeenCalled();
    expect(existsSync(join(f.root, 'executed'))).toBe(false);
    expect(f.run).not.toHaveBeenCalled();
  });

  it.each([{ rights: ['build'] }, { rights: 'all' }] as { rights: Viewer['rights'] }[])(
    'allows rights $rights to read the scene list',
    async ({ rights }) => {
      const f = await fixture(rights);
      const response = await f.call('/api/prototype/scenes');
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        ok: true,
        scenes: [{ key: 'console', title: 'Console', surface: 'admin' }],
      });
      expect(f.read).toHaveBeenCalledTimes(1);
      expect(existsSync(join(f.root, 'executed'))).toBe(true);
    },
  );

  it.each([
    { origin: 'https://other.example.test' },
    { origin: undefined },
    { origin: undefined, 'sec-fetch-site': 'same-site' },
    { origin: 'https://other.example.test', 'sec-fetch-site': 'same-origin' },
  ])('applies snapshot Origin protection before reading: %j', async (headers) => {
    const f = await fixture(['build']);
    const snapshot = await f.call('/api/run', { id: 'snapshot' }, headers);
    const scenes = await f.call('/api/prototype/scenes', undefined, headers);
    expect(snapshot.status).toBe(403);
    expect(scenes.status).toBe(403);
    expect(await scenes.json()).toEqual(await snapshot.json());
    expect(f.read).not.toHaveBeenCalled();
    expect(existsSync(join(f.root, 'executed'))).toBe(false);
  });

  it('accepts the same-origin Fetch Metadata sent by a hosted browser GET', async () => {
    const f = await fixture('all');
    const response = await f.call('/api/prototype/scenes', undefined, {
      origin: undefined,
      'sec-fetch-site': 'same-origin',
    });
    expect(response.status).toBe(200);
    expect((await response.json()).ok).toBe(true);
    expect(f.read).toHaveBeenCalledTimes(1);
  });

  it('keeps the local token-authenticated owner working without Origin', async () => {
    const f = await fixture('all', false);
    const response = await f.call('/api/prototype/scenes', undefined, { origin: undefined });
    expect(response.status).toBe(200);
    expect((await response.json()).ok).toBe(true);
    expect(f.read).toHaveBeenCalledTimes(1);
  });
});
