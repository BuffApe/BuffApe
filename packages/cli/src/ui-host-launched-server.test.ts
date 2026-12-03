// `createUiServer({ hostLaunched })` and `APE_HOST_LAUNCHED=1`: the server marks its product's
// turns as started by the host's launcher while it runs, and the studio says so; off by default.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hostLaunched, hostLaunchedEnv } from './commands/ui/chat/host-launched.ts';
import { uiEnvironment } from './commands/ui/index.ts';
import { createUiServer, listenLocal, type Runner, Stack } from './commands/ui/server.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';
import { boundaryFixture, viewer } from './test/approval-boundary-fixture.ts';
import { cleanup } from './test/milestone-fixture.ts';

// The product's .env is really loaded; only the settings check after it is left out.
vi.mock('./project.ts', async (original) => {
  const project = await original<typeof import('./project.ts')>();
  return {
    ...project,
    loadEnv: (root: string) => {
      project.loadEnvFile(root);
      return {};
    },
  };
});

afterEach(cleanup);

async function studio(
  mode: 'local' | 'hosted',
  hostLaunchedOption?: boolean,
  { root = boundaryFixture().root, cwd = true } = {},
) {
  const options = {
    product: 'Fixture',
    token: 'fixture',
    script: async () => '',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: { all: () => ({}), ...(cwd ? { cwd: root } : {}) } as unknown as Runner,
    plan: () => ({ seeds: [], changes: [], prototypeHome: false }),
  };
  const server = createUiServer({
    ...options,
    routes: studioRoutes(
      root,
      studioState(root, options, async () => []),
    ),
    ...(mode === 'hosted' ? { signIn: async () => ({ viewer }) } : {}),
    ...(hostLaunchedOption === undefined ? {} : { hostLaunched: hostLaunchedOption }),
  });
  const port = await listenLocal(server, 0);
  const read = async () => {
    const answer = await fetch(`http://127.0.0.1:${port}/api/studio`, {
      headers: { 'x-ape-token': 'fixture' },
    });
    expect(answer.status).toBe(200);
    return (await answer.json()) as Record<string, unknown>;
  };
  const close = () => new Promise<void>((done) => server.close(() => done()));
  return { root, read, close };
}

describe.each(['local', 'hosted'] as const)(
  'the host-launched mode (%s)',
  { timeout: 30_000 },
  (mode) => {
    it('is on for the server’s product while it runs, and the studio says so', async () => {
      const s = await studio(mode, true);
      try {
        expect(hostLaunched(s.root)).toBe(true);
        expect(await s.read()).toMatchObject({ hostLaunched: true });
      } finally {
        await s.close();
      }
      expect(hostLaunched(s.root)).toBe(false);
    });

    it.each([undefined, false])(
      'is off when the option is %s, and the studio says false',
      async (on) => {
        const s = await studio(mode, on);
        try {
          expect(hostLaunched(s.root)).toBe(false);
          expect(await s.read()).toMatchObject({ hostLaunched: false });
        } finally {
          await s.close();
        }
      },
    );

    it('says false with no runner folder, since no folder is in the mode', async () => {
      const s = await studio(mode, true, { cwd: false });
      try {
        expect(hostLaunched(s.root)).toBe(false);
        expect(await s.read()).toMatchObject({ hostLaunched: false });
      } finally {
        await s.close();
      }
    });

    it('follows the last server created for the folder', async () => {
      const first = await studio(mode, true);
      const second = await studio(mode, false, { root: first.root });
      try {
        expect(await first.read()).toMatchObject({ hostLaunched: false });
        expect(await second.read()).toMatchObject({ hostLaunched: false });
      } finally {
        await second.close();
        await first.close();
      }
    });
  },
);

describe('APE_HOST_LAUNCHED for a host that starts ape ui', () => {
  it('turns the mode on only for exactly 1', () => {
    expect(hostLaunchedEnv({ APE_HOST_LAUNCHED: '1' })).toBe(true);
    for (const value of [undefined, '', '0', 'true', 'yes', ' 1'])
      expect(hostLaunchedEnv({ APE_HOST_LAUNCHED: value })).toBe(false);
  });

  it('counts only from the environment ape ui starts with, never the product’s .env', () => {
    const root = mkdtempSync(join(tmpdir(), 'ape-host-env-'));
    try {
      writeFileSync(join(root, '.env'), 'APE_HOST_LAUNCHED=1\n');
      vi.stubEnv('APE_HOST_LAUNCHED', undefined);
      const loaded = uiEnvironment(root);
      // The product's .env was loaded, yet its value does not turn the mode on.
      expect(process.env.APE_HOST_LAUNCHED).toBe('1');
      expect(loaded.hostLaunched).toBe(false);
      expect(loaded.agentEnvironment.APE_HOST_LAUNCHED).toBeUndefined();
      vi.stubEnv('APE_HOST_LAUNCHED', '1');
      expect(uiEnvironment(root).hostLaunched).toBe(true);
    } finally {
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
