// The kernel's packages know people, operators, accounts and roles (the kernel contract §1, §8):
// none imports a package a product turns on, so a product without profiles, devices or safety
// never loads their code. They cooperate through hook points and registries those packages
// answer (`privacySubjects`, `previewSubject`, `inboxKinds`, `callerDevice`).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const KERNEL = ['identity', 'audit', 'errors', 'ops', 'privacy', 'events', 'inbox', 'rules'];
const OPTIONAL = [
  'profiles',
  'devices',
  'consent',
  'realtime',
  'safety',
  'push',
  'uploads',
  'ai',
  'generation',
  'automation',
  'analytics',
  'connect',
  'gateway',
  'host',
];

const src = import.meta.dirname;

/** A kernel package's non-test files, with each line that imports an optional package. */
function reachesOut(pkg: string): string[] {
  const files = readdirSync(join(src, pkg), { recursive: true, encoding: 'utf8' }).filter(
    (f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.split(/[\\/]/).includes('test'),
  );
  const found: string[] = [];
  for (const file of files) {
    for (const line of readFileSync(join(src, pkg, file), 'utf8').split('\n')) {
      const from = /from '\.\.\/([a-z-]+)\//.exec(line)?.[1];
      if (from && OPTIONAL.includes(from)) found.push(`${pkg}/${file}: ${line.trim()}`);
    }
  }
  return found;
}

describe("the kernel's packages", () => {
  it('import no package a product turns on', () => {
    expect(KERNEL.flatMap(reachesOut)).toEqual([]);
  });

  it('are read whole: each has files to check', () => {
    for (const pkg of KERNEL) expect(readdirSync(join(src, pkg)).length).toBeGreaterThan(2);
  });
});
