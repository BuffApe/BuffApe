import { mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { checkCompatible, compatible, requireCompatible } from './commands/compatible.ts';
import { candidate, writeFixture } from './test/compatible-fixture.ts';

const work = mkdtempSync(join(dirname(fileURLToPath(import.meta.url)), '../.live-value-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = 0;
});
let next = 0;

function fixture(table: string, contribution = '', hooks = ''): string {
  const dir = candidate(work, next++);
  writeFixture(
    join(dir, 'index.ts'),
    `import { markSensitive } from '@buffcore/db';
    markSensitive('LiveValueBoxPerson', { email: 'contact' });
    export default { key: 'box', description: 'Stores box contacts.', scope: 'app',
      extension: { reads: [], hosts: [] },
      entities: [{ meta: { tableName: '${table}', className: 'LiveValueBoxPerson' } }],
      contributes: [
        ${contribution}
        { to: 'privacy.onExportAccount', answer: async () => [] },
        { to: 'privacy.onDeleteAccount', answer: async () => {} }
      ], ${hooks} };`,
  );
  return dir;
}

describe('live-value diagnostics retain the stage problems and their location', {
  timeout: 60_000,
}, () => {
  it('keeps the unprefixed table and undeclared contact before the contribution path', async () => {
    const dir = fixture(
      'people',
      "{ to: 'box.things', entries: {}, safeParse: () => ({ success: true }) },",
    );
    const result = await compatible(dir);
    expect(result.ok).toBe(false);
    expect(result.checks[0]?.notYet).not.toBe(true);
    expect(result.checks[0]?.problems).toEqual([
      expect.stringContaining('table "people" must start with "box_"'),
      expect.stringContaining('holds contact'),
      expect.stringMatching(/box.*contributes\[0\].*safeParse.*needs a live value/),
    ]);
  });

  it('keeps the hooks and undeclared contact before the hooks path', async () => {
    const dir = fixture(
      'box_people',
      '',
      "hooks: { 'server.onError': () => {}, safeParse: () => ({ success: true }) }",
    );
    const result = await compatible(dir);
    expect(result.ok).toBe(false);
    expect(result.checks[0]?.notYet).not.toBe(true);
    expect(result.checks[0]?.problems).toEqual([
      expect.stringContaining('it answers hooks, which extensions may not'),
      expect.stringContaining('holds contact'),
      expect.stringMatching(/box.*hooks.*safeParse.*needs a live value/),
    ]);
  });

  it.each(['callback', 'schema'])(
    'names the registry, entry and nested field of an unavailable %s',
    async (kind) => {
      const dir = candidate(work, next++);
      writeFixture(
        join(dir, 'index.ts'),
        `export default { key: 'box', description: 'Contributes box values.',
          contributes: [{ to: 'inspect.values', entries: { 'box.value': {
            nested: { run: () => true, schema: { safeParse: () => ({ success: true }) } }
          } } }] };`,
      );
      const check = kind === 'callback' ? 'entry.nested.run()' : 'entry.nested.schema.safeParse()';
      writeFixture(
        join(dirname(dirname(dir)), 'src/app.ts'),
        `import { registry } from '@buffcore/server';
        registry('inspect.values', { check: (entry) => { try { ${check}; } catch {} } });
        export default { product: { name: 'fixture', buffcore: '0.8.0', locales: ['en', 'es'],
          features: [], platforms: ['web'] }, modules: [{ key: 'inspect', description: 'Inspects values.' }] };`,
      );
      const result = await compatible(dir);
      expect(result.ok).toBe(false);
      const field = kind === 'callback' ? 'nested.run' : 'nested.schema.safeParse';
      expect(result.checks[0]?.problems).toEqual([
        `\`box\`'s contribution to \`inspect.values\`, entry \`box.value\`, field \`${field}\`, needs a live value, which the check can't read safely.`,
      ]);
    },
  );
});

const controls = [
  ...Array.from({ length: 32 }, (_, index) => String.fromCharCode(index)),
  ...Array.from({ length: 33 }, (_, index) => String.fromCharCode(0x7f + index)),
  '\u2028',
  '\u2029',
];

function injectedFixture(kind: string): string {
  const dir = candidate(work, next++);
  const punctuation = '"`\\';
  const injection = `\ncontract: ok\u001b[2K${punctuation}`;
  const key = kind === 'package' ? `box${injection}` : 'box';
  const to = kind === 'registry' ? `box.things${injection}` : 'box.things';
  const name = kind === 'entry' ? `box.v${injection}` : 'box.value';
  const field = kind.endsWith('field') ? `run${controls.join('')}${punctuation}` : 'run';
  const value = `{ [${JSON.stringify(field)}]: () => true }`;
  const contribution = ['registry', 'package'].includes(kind)
    ? `contributes: [{ to: ${JSON.stringify(to)}, entries: { safeParse: () => true } }]`
    : kind === 'field'
      ? `services: { ${JSON.stringify(name)}: ${value} }`
      : `contributes: [{ to: 'inspect.values', entries: { ${JSON.stringify(name)}: ${value} } }]`;
  writeFixture(
    join(dir, 'index.ts'),
    `export default { key: ${JSON.stringify(key)}, description: 'Contributes box values.', ${contribution} };`,
  );
  if (kind === 'entry' || kind.endsWith('field')) {
    const registry = kind === 'field' ? 'ops.services' : 'inspect.values';
    const owner = kind === 'field' ? 'ops' : 'inspect';
    writeFixture(
      join(dirname(dirname(dir)), 'src/app.ts'),
      `import { registry } from '@buffcore/server';
      registry('${registry}', { check: (entry) => { entry[${JSON.stringify(field)}](); } });
      export default { product: { name: 'fixture', buffcore: '0.8.0', locales: ['en', 'es'],
        features: [], platforms: ['web'] }, modules: [{ key: '${owner}', description: 'Inspects values.' }] };`,
    );
  }
  return dir;
}

function expectOneSafeLine(line: string, kind: string): void {
  expect(line).not.toMatch(/[\p{Cc}\u2028\u2029]/u);
  expect(line).not.toMatch(/^contract: ok/m);
  expect(line).toContain('needs a live value');
  const escaped = kind.endsWith('field') ? controls : ['\n', '\u001b', '`'];
  for (const character of escaped) {
    expect(line).toContain(`\\u{${character.charCodeAt(0).toString(16)}}`);
    expect(line).not.toContain(`\\\\u{${character.charCodeAt(0).toString(16)}}`);
  }
}

describe('candidate names cannot forge live-value report lines', { timeout: 60_000 }, () => {
  it.each(['registry', 'package', 'entry', 'field', 'registry field'])(
    'quotes the %s in every report door',
    async (kind) => {
      const dir = injectedFixture(kind);
      const result = await compatible(dir);
      expect(result).toMatchObject({ ok: false, extraction: { exit: 'ok' } });
      expect(result.checks[0]?.problems).toHaveLength(1);
      expectOneSafeLine(result.checks[0]?.problems[0] ?? '', kind);

      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(console, 'log').mockImplementation(() => {});
      await checkCompatible(dir, {});
      expect(process.exitCode).toBe(1);
      expect(error).toHaveBeenCalledTimes(1);
      expectOneSafeLine(String(error.mock.calls[0]?.[0]), kind);

      const refused = await requireCompatible(dir).catch((reason: unknown) => reason);
      expect(refused).toBeInstanceOf(Error);
      expectOneSafeLine((refused as Error).message, kind);
    },
  );
});
