import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { candidate, writeFixture } from './test/compatible-fixture.ts';

const here = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const work = mkdtempSync(join(here, 'packages/cli/.parity-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));
let next = 0;
const header = `import { pathToFileURL } from 'node:url';
  import { createRequire } from 'node:module';
  const lib = ${JSON.stringify(here)};
  const load = (path) => import(pathToFileURL(lib + path).href);`;
const host = `${header}
  await load('/packages/modules/src/notifications/kinds.ts');
  const modules = [{ key: 'notifications', description: 'Notification registry.' },
    { key: 'privacy', description: 'Privacy hook points.' }];
  const product = { name: 'fixture', buffcore: '0.8.0', locales: ['en', 'es'], features: [], platforms: ['web'] };`;

function fixture(body: string, composed = false) {
  let dir = candidate(work, next++);
  const root = dirname(dirname(dir));
  if (composed) {
    const source = join(root, 'src/box');
    cpSync(dir, source, { recursive: true });
    dir = source;
  }
  writeFixture(
    join(dir, 'index.ts'),
    `${header}
    const { z } = await import(pathToFileURL(createRequire(pathToFileURL(lib + '/packages/cli/package.json')).resolve('zod')).href);
    const { defineEmail } = await load('/packages/emails/src/index.ts');
    const { markSensitive } = await load('/packages/db/src/index.ts');
    const defineModule = (m) => m;
    ${body}`,
  );
  writeFixture(
    join(root, 'src/app.ts'),
    `${host}
    ${composed ? "modules.push((await import('./box/index.ts')).default);" : ''}
    export default { product, modules, settings: ${composed ? "{ box: { event: 'box.from_settings' } }" : '{}'} };`,
  );
  return { root, dir };
}

function report(dir: string) {
  const child = spawnSync(
    process.execPath,
    [join(here, 'packages/cli/bin/ape.mjs'), 'check', 'compatible', dir, '--json'],
    {
      cwd: here,
      encoding: 'utf8',
      timeout: 60_000,
    },
  );
  expect(child.stderr).toBe('');
  const result = JSON.parse(child.stdout);
  expect(result, JSON.stringify(result)).toHaveProperty('checks');
  expect(result.checks).toHaveLength(6);
  return result;
}
const statuses = (result: { checks: { id: string; ok: boolean; notYet?: boolean }[] }) =>
  result.checks.map(({ id, ok, notYet }) => ({ id, ok, ...(notYet ? { notYet } : {}) }));

// Recorded from main: each fixture checks every flag, including the intentionally unrun data check.
const expected = (contract: boolean) => [
  { id: 'contract', ok: contract },
  { id: 'doors', ok: true },
  { id: 'boundaries', ok: true },
  { id: 'data', ok: false, notYet: true },
  { id: 'strings', ok: true },
  { id: 'tests', ok: true },
];

describe('compatibility preserves the recorded main verdicts for live-shaped declarations', {
  timeout: 60_000,
}, () => {
  it.each([true, false])('checks notification templates and text (valid: %s)', (valid) => {
    const { dir } =
      fixture(`export default defineModule({ key: 'box', description: 'Notifies about boxes.',
        scope: 'app', purposes: [{ key: 'box.unused', class: 'authoring', kind: 'call',
          output: z.object({ value: z.string() }) }], contributes: [{ to: 'notifications.kinds', entries: { 'box.ready': {
          to: ['account'], channels: ['email', 'push', 'in-app'],
          email: ${valid ? "defineEmail({ key: 'box.ready', subject: () => 'Ready', Body: () => null })" : "{ key: 'box.ready' }"},
          text: { push: () => ({ title: 'Ready', body: 'Ready' }), inApp: () => ({ title: 'Ready', body: 'Ready' }) }
        } } }] });`);
    const after = report(dir);
    expect(statuses(after)).toEqual(expected(valid));
    expect(after.checks[0].ok).toBe(valid);
    if (!valid) expect(after.checks[0].problems.join(' ')).toContain('defineEmail');
  });

  it('retains events derived from the host settings for subscriptions', () => {
    const { dir } = fixture(
      `export default defineModule({ key: 'box', description: 'Derives box events from settings.',
        scope: 'app', settings: z.object({ event: z.string() }),
        eventsFromSettings: (settings) => ({ [settings.event]: { subject: 'box' } }),
        jobs: [{ name: 'box.observe', on: 'box.from_settings', run: async () => {} }] });`,
      true,
    );
    const after = report(dir);
    expect(statuses(after)).toEqual(expected(true));
    expect(after.checks[0]).toMatchObject({ ok: true, problems: [] });
  });

  it.each([true, false])(
    'checks entity marks declared only by the candidate (reads granted: %s)',
    (granted) => {
      const { dir } = fixture(`markSensitive('ParityBoxPerson', { email: 'contact' });
        export default defineModule({ key: 'box', description: 'Stores box contacts.', scope: 'app',
          extension: { reads: ${granted ? "['contact']" : '[]'}, hosts: [] },
          entities: [{ meta: { tableName: 'box_people', className: 'ParityBoxPerson' } }],
          contributes: [{ to: 'privacy.onExportAccount', answer: async () => [] },
            { to: 'privacy.onDeleteAccount', answer: async () => {} }] });`);
      const after = report(dir);
      expect(statuses(after)).toEqual(expected(granted));
      expect(after.checks[0].ok).toBe(granted);
      if (!granted) expect(after.checks[0].problems.join(' ')).toContain('holds contact');
    },
  );
});
