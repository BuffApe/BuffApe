import { existsSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshot } from './commands/prototype/snapshot-command.ts';
import {
  EXTRA_PAGE_MEMORY,
  MAX_PAGES,
  MIN_FREE_MEMORY,
  pagesFlag,
  pagesFor,
  requireMemory,
} from './commands/prototype/snapshot-pace.ts';
import { worktreeLock } from './commands/prototype/snapshot-slots.ts';
import { type WorktreeFixture, worktreeFixture } from './test/snapshot-worktree-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const GIB = 1024 ** 3;
const world = vi.hoisted(() => ({ root: '', free: 64 * 1024 ** 3, loaded: 0 }));
vi.mock('node:os', async (original) => ({
  ...(await original<typeof import('node:os')>()),
  freemem: () => world.free,
}));
vi.mock('./project.ts', async (original) => {
  const actual = await original<typeof import('./project.ts')>();
  return {
    ...actual,
    findRoot: () => world.root,
    loadEnv: () => ({
      APE_ENV: 'development',
      APE_APP_URL: 'http://127.0.0.1:9',
      APE_ADMIN_URL: 'http://127.0.0.1:9',
      APE_API_URL: 'http://127.0.0.1:9',
    }),
    loadProduct: (...args: Parameters<typeof actual.loadProduct>) => {
      world.loaded++;
      return actual.loadProduct(...args);
    },
  };
});

describe('pagesFor', () => {
  it.each([
    // cores, free memory, asked for, pages
    [24, 128 * GIB, undefined, 4],
    [8, 6 * GIB, undefined, 4],
    [8, 6 * GIB - 1, undefined, 2],
    [7, 4 * GIB, undefined, 3],
    [6, 4 * GIB - 1, undefined, 2],
    [4, 16 * GIB, undefined, 2],
    [2, 16 * GIB, undefined, 1],
    [1, 16 * GIB, undefined, 1],
    [8, EXTRA_PAGE_MEMORY, undefined, 2],
    [8, EXTRA_PAGE_MEMORY - 1, undefined, 1],
    [8, 0, undefined, 1],
    [8, GIB / 2, undefined, 1],
    [8, 16 * GIB, 1, 1],
    [8, 16 * GIB, 3, 3],
    // An explicit number is used as given, even with little memory and few cores.
    [8, GIB, MAX_PAGES, 4],
    [1, 0, MAX_PAGES, 4],
  ])('%s cores, %s bytes free, asked for %s: %s pages', (cores, free, asked, pages) => {
    expect(pagesFor(cores, free, asked)).toBe(pages);
  });

  it.each([
    [24, 128 * GIB, undefined, 2],
    [24, EXTRA_PAGE_MEMORY, undefined, 2],
    [24, EXTRA_PAGE_MEMORY - 1, undefined, 1],
    [2, 128 * GIB, undefined, 1],
    [24, 128 * GIB, MAX_PAGES, 4],
  ])(
    'with admin scenes, %s cores, %s bytes free, asked for %s: %s pages',
    (cores, free, asked, pages) => {
      expect(pagesFor(cores, free, asked, true)).toBe(pages);
    },
  );
});

describe('--pages', () => {
  it.each(['1', '2', '3', '4'])('accepts %s', (value) => {
    expect(pagesFlag(value)).toBe(Number(value));
  });

  it.each(['0', '5', '-1', 'abc', '', '1.5', '2e0', ' 2'])(
    'refuses %j with exit code 2',
    (value) => {
      let caught: unknown;
      try {
        pagesFlag(value);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(Error);
      expect((caught as { exitCode?: number }).exitCode).toBe(2);
      expect((caught as Error).message).toBe('--pages must be a whole number from 1 to 4.');
    },
  );

  it.each([
    ['en', '--pages must be a whole number from 1 to 4.'],
    ['es', '--pages debe ser un número entero de 1 a 4.'],
  ])('says it in %s', (language, sentence) => {
    vi.stubEnv('LC_ALL', language);
    expect(() => pagesFlag('9')).toThrow(sentence);
    vi.unstubAllEnvs();
  });
});

describe('the memory floor', () => {
  it('refuses just below it, in one sentence in whole megabytes, and allows it exactly', () => {
    expect(() => requireMemory(MIN_FREE_MEMORY, {})).not.toThrow();
    expect(() => requireMemory(MIN_FREE_MEMORY - 1, {})).toThrow(
      'This computer has 1535 MB of free memory and a snapshot needs at least 1536 MB. Close some programs and take the snapshot again, or set APE_SNAPSHOT_MIN_FREE_MB to change this.',
    );
    expect(MIN_FREE_MEMORY).toBe(1.5 * GIB);
  });

  it.each([
    // APE_SNAPSHOT_MIN_FREE_MB, free MB, refused
    ['0', 0, false],
    ['0', 1, false],
    ['2048', 2047, true],
    ['2048', 2048, false],
    ['100', 99, true],
    ['100', 100, false],
    // Not a whole number of megabytes: ignored, the default floor holds.
    ['abc', 1535, true],
    ['abc', 1536, false],
    ['-5', 1535, true],
    ['1.5', 1535, true],
    ['', 1535, true],
  ])('APE_SNAPSHOT_MIN_FREE_MB=%j with %s MB free: refused %s', (value, megabytes, refused) => {
    const act = () => requireMemory(megabytes * 1024 ** 2, { APE_SNAPSHOT_MIN_FREE_MB: value });
    if (refused) expect(act).toThrow(/free memory/);
    else expect(act).not.toThrow();
  });

  it('says the override in Spanish too', () => {
    vi.stubEnv('LC_ALL', 'es');
    expect(() => requireMemory(1024 ** 3, {})).toThrow(
      'Este equipo tiene 1024 MB de memoria libre y una captura necesita al menos 1536 MB. Cierra algunos programas y toma la captura de nuevo, o define APE_SNAPSHOT_MIN_FREE_MB para cambiarlo.',
    );
    vi.unstubAllEnvs();
  });

  describe('at the command', () => {
    let fixture: WorktreeFixture;
    beforeEach(() => {
      fixture = worktreeFixture({
        '.env.example': 'APE_ENV=development\n',
        'prototype/scenes.ts': 'export default { scenes: [], flows: [] };\n',
      });
      world.loaded = 0;
      vi.stubEnv('LC_ALL', 'en');
      // The test setup turns the floor off; these tests are about the default one.
      vi.stubEnv('APE_SNAPSHOT_MIN_FREE_MB', 'default');
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      process.exitCode = undefined;
      world.free = 64 * GIB;
      fixture.remove();
    });

    async function run(root: string) {
      world.root = root;
      const out: string[] = [];
      const log = vi.spyOn(console, 'log').mockImplementation((l) => void out.push(String(l)));
      const error = vi.spyOn(console, 'error').mockImplementation((l) => void out.push(String(l)));
      const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
        out.push(String(chunk));
        return true;
      });
      try {
        await snapshot({ json: true });
        return { code: Number(process.exitCode ?? 0), text: out.join('\n') };
      } finally {
        log.mockRestore();
        error.mockRestore();
        stdout.mockRestore();
        process.exitCode = undefined;
      }
    }

    it.each(['linked', 'main'] as const)(
      'refuses a %s run below the floor before anything starts',
      async (which) => {
        world.free = MIN_FREE_MEMORY - 1;
        const refused = await run(which === 'linked' ? fixture.linked : fixture.main);
        expect(refused.code).toBe(2);
        expect(refused.text).toContain('This computer has 1535 MB of free memory');
        expect(refused.text).toContain('at least 1536 MB');
        expect(refused.text).toContain('set APE_SNAPSHOT_MIN_FREE_MB to change this');
        // No lock taken, no product or scene loaded.
        expect(existsSync(worktreeLock(fixture.linked))).toBe(false);
        expect(world.loaded).toBe(0);
      },
    );

    it('says it in Spanish', async () => {
      vi.stubEnv('LC_ALL', 'es');
      world.free = GIB;
      const refused = await run(fixture.linked);
      expect(refused.code).toBe(2);
      expect(refused.text).toContain('Este equipo tiene 1024 MB de memoria libre');
      expect(refused.text).toContain('define APE_SNAPSHOT_MIN_FREE_MB');
    });

    it('starts below the default floor when the override turns it off', async () => {
      vi.stubEnv('APE_SNAPSHOT_MIN_FREE_MB', '0');
      world.free = 1;
      const started = await run(fixture.linked);
      expect(started.code).toBe(0);
      expect(world.loaded).toBe(1);
    });

    it('starts at the floor, and then does load the product', async () => {
      world.free = MIN_FREE_MEMORY;
      const started = await run(fixture.linked);
      expect(started.code).toBe(0);
      expect(world.loaded).toBe(1);
    });
  });
});
