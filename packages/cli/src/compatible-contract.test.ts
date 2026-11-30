import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { compatible, requireCompatible } from './commands/compatible.ts';
import { candidate, honestManifest, writeFixture } from './test/compatible-fixture.ts';

vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: vi.fn((await original<typeof import('node:child_process')>()).spawn),
}));
const native = await vi.importActual<typeof import('node:child_process')>('node:child_process');
const work = mkdtempSync(join(dirname(fileURLToPath(import.meta.url)), '../.contract-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(spawn).mockImplementation(native.spawn);
});
let next = 0;
const fixture = () => candidate(work, next++);

describe('an interrupted contract refuses the candidate', { timeout: 60_000 }, () => {
  it('refuses the schema-shaped contribution that masks undeclared contact marks', async () => {
    const dir = fixture();
    writeFixture(
      join(dir, 'index.ts'),
      `import { markSensitive } from '@buffcore/db';
      markSensitive('MaskBoxPerson', { email: 'contact' });
      export default { key: 'box', description: 'Stores box contacts.', scope: 'app',
        extension: { reads: [], hosts: [] },
        entities: [{ meta: { tableName: 'box_people', className: 'MaskBoxPerson' } }],
        contributes: [
          { to: 'box.things', entries: {}, safeParse: () => ({ success: true }) },
          { to: 'privacy.onExportAccount', answer: async () => [] },
          { to: 'privacy.onDeleteAccount', answer: async () => {} }
        ] };`,
    );
    const result = await compatible(dir);
    expect(result.ok).toBe(false);
    expect(result.checks[0]?.notYet).not.toBe(true);
    expect(result.checks[0]?.problems.join(' ')).toMatch(/contact|needs a live value/);
    await expect(requireCompatible(dir)).rejects.toThrow('contract:');
  });

  it('keeps a refusal raised after a validator catches an unavailable callback', async () => {
    const dir = fixture();
    const manifest = {
      ...honestManifest,
      extension: { reads: [], hosts: [] },
      routes: honestManifest.routes.map(({ route }) => ({
        route: { ...route, path: '/v1/ext/box/items' },
      })),
    };
    writeFixture(
      join(dir, 'index.ts'),
      `export default { ...${JSON.stringify(manifest)},
      contributes: [{ to: 'inspect.values', entries: { 'box.value': { run: () => true } } }] };`,
    );
    writeFixture(
      join(dirname(dirname(dir)), 'src/app.ts'),
      `import { registry } from '@buffcore/server';
      registry('inspect.values', { check: (entry) => {
        try { entry.run(); } catch {} return 'original refusal';
      } });
      export default { product: { name: 'fixture', buffcore: '0.8.0', locales: ['en', 'es'],
        features: [], platforms: ['web'] }, modules: [{ key: 'inspect', description: 'Inspects values.' }] };`,
    );
    const result = await compatible(dir);
    expect(result.ok).toBe(false);
    expect(result.checks[0]?.notYet).not.toBe(true);
    const problems = result.checks[0]?.problems.join(' ');
    expect(problems).toContain('original refusal');
    expect(problems).toContain('needs a live value');
  });

  it('forwards only the candidate settings key, preserving derived events', async () => {
    const dir = fixture();
    writeFixture(
      join(dir, 'index.ts'),
      `import { z } from 'zod';
      export default { ...${JSON.stringify(honestManifest)}, settings: z.object({ event: z.string() }),
        eventsFromSettings: (settings) => ({ [settings.event]: { subject: 'box' } }),
        jobs: [{ name: 'box.observe', on: 'box.ready', run: async () => {} }] };`,
    );
    writeFixture(
      join(dirname(dirname(dir)), 'src/app.ts'),
      `export default {
      product: { name: 'fixture', buffcore: '0.8.0', locales: ['en', 'es'], features: [], platforms: ['web'],
        extensions: { box: { package: '@acme/box', reads: [], hosts: [] } } },
      settings: { box: { event: 'box.ready' }, unrelated: { secret: 'must-not-cross' } }, modules: [] };`,
    );
    let sent: ReturnType<typeof vi.spyOn> | undefined;
    vi.mocked(spawn).mockImplementation((...args: Parameters<typeof spawn>) => {
      const child = native.spawn(...args);
      if (child.stdin) sent = vi.spyOn(child.stdin, 'end');
      return child;
    });
    const result = await compatible(dir);
    expect(result.extraction?.exit).toBe('ok');
    expect(result.checks[0]?.problems).toEqual([]);
    const input = String(sent?.mock.calls[0]?.[0]);
    expect(JSON.parse(input).settings).toEqual({ box: { event: 'box.ready' } });
    expect(input).not.toContain('must-not-cross');
  });
});
