import { mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { placesProblems } from './commands/check-places.ts';
import {
  approvePlaces,
  placesHeld,
  placesMissing,
  readPlaces,
} from './commands/extension/places-approval.ts';
import { cleanup, grant, product, put } from './test/places-fixture.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});
for (const kind of ['file', 'parent', 'dangling'] as const) {
  it(`refuses a linked places ${kind} before accepting or changing its target`, async (context) => {
    vi.stubEnv('LC_ALL', 'en');
    const root = product();
    const target = kind === 'parent' ? 'private-plan/places.json' : 'private-places.json';
    const forged = JSON.stringify({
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
    });
    if (kind !== 'dangling') put(root, target, forged);
    if (kind !== 'parent') mkdirSync(join(root, 'plan'), { recursive: true });
    try {
      if (kind === 'parent')
        symlinkSync(
          join(root, 'private-plan'),
          join(root, 'plan'),
          process.platform === 'win32' ? 'junction' : 'dir',
        );
      else symlinkSync(join(root, target), join(root, 'plan/places.json'), 'file');
    } catch (error) {
      if (
        ['EPERM', 'EACCES', 'ENOSYS', 'ENOTSUP'].includes(
          (error as NodeJS.ErrnoException).code ?? '',
        )
      ) {
        context.skip(`OS cannot create the ${kind} link: ${(error as NodeJS.ErrnoException).code}`);
        return;
      }
      throw error;
    }
    expect(() => readPlaces(root)).toThrow(/plan\/places.json.*link/);
    expect(() => placesMissing(root, { a: grant('x.example') })).toThrow(/link/);
    await expect(placesHeld(root)).rejects.toThrow(/link/);
    await expect(approvePlaces(root, 'person@example.test')).rejects.toThrow(/link/);
    expect((await placesProblems(root)).join(' ')).toMatch(/plan\/places.json.*link/);
    vi.stubEnv('LC_ALL', 'es');
    expect((await placesProblems(root)).join(' ')).toMatch(/plan\/places.json.*enlace/);
    if (kind !== 'dangling') expect(readFileSync(join(root, target), 'utf8')).toBe(forged);
  });
}
