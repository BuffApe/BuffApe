import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUFFCORE_RELEASE } from './version.ts';

describe('the CLI version', () => {
  it("is the package's, so a release bump reaches --version, ape mcp and ape create", () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(BUFFCORE_RELEASE).toBe(pkg.version);
    expect(BUFFCORE_RELEASE).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
