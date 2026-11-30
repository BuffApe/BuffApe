import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { boundedTail } from './commands/change-merge-failure.ts';
import { commandEnvironment } from './commands/ui/command-environment.ts';
import { snapshotTextRedactor } from './commands/ui/snapshot-redaction.ts';
import { clearProducts, git, roots } from './test/change-environment-fixture.ts';
import { redactionCases } from './test/command-redaction-fixture.ts';

let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'ape-command-redaction-'));
  roots.push(root);
  git(root, 'init', '-qb', 'main');
});
afterAll(clearProducts);

it.each(redactionCases)(
  '$name: whole-string redaction in both orders',
  ({ values, text, expected }) => {
    for (const ordered of [values, [...values].reverse()]) {
      const source = Object.fromEntries(ordered.map((value, index) => [`PRIVATE_${index}`, value]));
      const scope = commandEnvironment(root, source);
      const hidden = [...scope.hidden];
      expect(scope.redact(text)).toBe(expected);
      expect(scope.hidden).toEqual(hidden);
    }
  },
);

it('keeps the longest-first hidden list stable for its callers', () => {
  const scope = commandEnvironment(root, { SHORT: 'abcdef', LONG: 'abcdefghij' });
  expect(scope.hidden).toEqual(['abcdefghij', 'abcdef']);
  expect(scope.redact('<abcdefghij/abcdef>')).toBe('<[redacted]/[redacted]>');
  expect(scope.hidden).toEqual(['abcdefghij', 'abcdef']);
});

const MISSING = "Cannot find package '@scope/modules' imported from /a/apps/api/src/app.mjs";

it('does not hide what a script’s package manager exports from the committed package.json', () => {
  // pnpm run exports `npm_package_type=module`: a public word, never a setting.
  const scope = commandEnvironment(root, {
    npm_package_type: 'module',
    NPM_PACKAGE_NAME: 'a-package-name',
    npm_lifecycle_event: 'test-the-thing',
    npm_node_execpath: '/usr/bin/node-binary',
    npm_execpath: '/usr/lib/pnpm/bin/pnpm.cjs',
  });
  expect(scope.hidden).toEqual([]);
  expect(boundedTail(MISSING, snapshotTextRedactor(scope.hidden))).toBe(MISSING);
});

it('still hides an npm_config value, which can hold a registry token', () => {
  const scope = commandEnvironment(root, {
    npm_config__authToken: 'npm-token-value-1',
    npm_config__auth: 'dXNlcjpwYXNz',
    npm_config_registry: 'https://registry.example.test/private-token',
  });
  expect(scope.hidden).toEqual(expect.arrayContaining(['npm-token-value-1', 'dXNlcjpwYXNz']));
  expect(scope.redact('x npm-token-value-1 y dXNlcjpwYXNz')).toBe('x [redacted] y [redacted]');
});

it('hides a short .env value in every spelling it could leak in', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-command-redaction-env-'));
  roots.push(dir);
  git(dir, 'init', '-qb', 'main');
  writeFileSync(join(dir, '.env'), 'APP_PASSWORD=sunshine\n');
  const redact = snapshotTextRedactor(commandEnvironment(dir, {}).hidden);
  for (const leak of [
    'postgres%3A%2F%2Fapp%3Asunshine%40db',
    'k%3Dsunshine',
    'pass%20sunshine',
    '{"msg":"x\nsunshine"}',
    '\tsunshine',
    '\u001b[31msunshine',
    '[31msunshine[39m',
    'sunshine123',
    '123sunshine',
    'prefix_sunshine',
    'sunshine_x',
    'expected "sunshine1"',
    'sun shine',
    'sun\nshine',
  ])
    expect(boundedTail(leak, redact), leak).not.toMatch(/sun\s*shine/);
  // Nothing hides `module` any more, so the package name in an error is whole.
  expect(boundedTail(MISSING, redact)).toBe(MISSING);
});

it('hides npm_package_config_*, which can come from an .npmrc line or the environment', () => {
  const scope = commandEnvironment(root, {
    npm_package_config_secretkey: 'npmrc-secret-value-1',
    npm_package_type: 'module',
  });
  expect(scope.hidden).toEqual(['npmrc-secret-value-1']);
  expect(scope.redact('x npmrc-secret-value-1 y')).toBe('x [redacted] y');
});
