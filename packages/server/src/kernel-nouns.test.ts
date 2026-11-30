import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The kernel knows people, operators, accounts and roles, and no other noun (the kernel contract,
 * §1 and §8): `profile` and `device` belong to the packages that add them, so neither word appears
 * in `@buffcore/server` or in `@buffcore/contracts`' core, in code or in comments.
 */
const server = import.meta.dirname;
const contracts = join(import.meta.dirname, '../../contracts/src');

const kernelFiles = [
  ...readdirSync(server)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => join(server, name)),
  ...['common.ts', 'route.ts', 'ws.ts', 'index.ts'].map((name) => join(contracts, name)),
];

/** What may still say one, each with why. */
const ALLOWED: { file: string; text: string; why: string }[] = [
  {
    file: 'app.ts',
    text: 'req.headers["x-ape-device"]',
    why: "a package's secret header stays out of logs whether or not the package is composed",
  },
];

const NOUN = /profile|device/i;

/** Every line of the kernel's files that names a profile or a device and isn't allowed. */
function namings(): string[] {
  const found: string[] = [];
  for (const path of kernelFiles) {
    const name = path.split(/[\\/]/).pop() ?? path;
    readFileSync(path, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (!NOUN.test(line)) return;
        if (ALLOWED.some((a) => a.file === name && line.includes(a.text))) return;
        found.push(`${name}:${i + 1}: ${line.trim()}`);
      });
  }
  return found;
}

describe('the kernel', () => {
  it('reads every file of the server and the contracts core', () => {
    expect(kernelFiles.length).toBeGreaterThan(30);
    expect(kernelFiles.some((path) => path.endsWith('common.ts'))).toBe(true);
  });

  it('names no profile and no device', () => {
    expect(namings()).toEqual([]);
  });

  it('allows only what it says why for', () => {
    for (const allowed of ALLOWED) {
      const path = kernelFiles.find((p) => p.endsWith(allowed.file)) ?? '';
      expect(readFileSync(path, 'utf8')).toContain(allowed.text);
    }
  });
});
