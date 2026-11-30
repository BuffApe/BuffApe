import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { agentsHeld } from './commands/agents/index.ts';
import { autoProtection, literalProtection } from './commands/ui/autopilot-protection.ts';
import { cleanup, commit, git, product, put } from './test/places-fixture.ts';

const previousExit = process.exitCode;
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  process.exitCode = previousExit;
});
const template = new URL('../templates/product/buffcore.config.ts', import.meta.url);

it.each([template, new URL('../../../apps/playground/buffcore.config.ts', import.meta.url)])(
  'protects the places record in %s',
  (file) => {
    expect(literalProtection(readFileSync(file, 'utf8'))).toContain('/plan/places.json');
  },
);

it.each(['plan/places.json', 'product/plan/places.json', 'apps/one/product/plan/places.json'])(
  'unconditionally holds %s even without a readable product policy',
  async (file) => {
    const read = vi.fn(async () => {
      throw new Error('no policy');
    });
    await expect(autoProtection(product(), [file], read)).rejects.toThrow(/protected paths/);
    expect(read).not.toHaveBeenCalled();
  },
);

it.each(['plan/places.json', 'plan/Places.json', 'apps/playground/plan/places.json'])(
  'ape agents held holds the forged record at %s',
  async (file) => {
    const root = product();
    const policy = file.startsWith('apps/')
      ? new URL('../../../apps/playground/buffcore.config.ts', import.meta.url)
      : template;
    const protectedPaths = literalProtection(readFileSync(policy, 'utf8'));
    put(root, 'package.json', '{"type":"module","packageManager":"pnpm@9.15.4"}');
    put(root, 'pnpm-lock.yaml', 'lockfileVersion: 9\n');
    put(
      root,
      'buffcore.config.ts',
      `export default ${JSON.stringify({
        agents: {
          protected: protectedPaths,
          hidden: [],
          owners: [],
        },
      })};`,
    );
    commit(root);
    git(root, 'branch', 'main');
    put(
      root,
      file,
      JSON.stringify({
        approvals: [
          {
            kind: 'places',
            signatures: [
              {
                by: 'invented@example.test',
                at: '2026-11-14T12:00:00Z',
                commit: 'a'.repeat(40),
                fingerprint: 'a@x.example',
              },
            ],
          },
        ],
      }),
    );
    commit(root);
    const output = vi.spyOn(console, 'log').mockImplementation(() => {});
    process.exitCode = 0;
    await agentsHeld('main', root);
    expect(process.exitCode).toBe(1);
    expect(output.mock.calls.flat().join('\n')).toContain('Held for a person');
    expect(output.mock.calls.flat().join('\n')).toContain(file);
  },
);
