import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readAutoChoices } from './commands/ui/autopilot-records.ts';
import type { HostSave } from './commands/ui/host-save.ts';
import {
  clearProducts,
  commit,
  fixtureEngine,
  git,
  product,
  put,
} from './test/autopilot-fixture.ts';
import { refusedStructures, starter, validStructures } from './test/structure-grammar.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });
const engines: ReturnType<typeof fixtureEngine>[] = [];
beforeEach(() => vi.stubEnv('LC_ALL', 'en'));
afterEach(async () => {
  for (const f of engines.splice(0)) await f.engine.shutdown();
  clearProducts();
  vi.unstubAllEnvs();
});

function fixture() {
  const root = product('auto');
  put(root, 'apps/app/src/app/index.tsx', 'export default function Home() {}');
  put(root, 'apps/app/src/app/settings.tsx', 'export default function Settings() {}');
  const base = commit(root);
  const f = fixtureEngine(root);
  engines.push(f);
  const save = vi.fn<HostSave>(async () => ({ status: 'saved', receipt: 'structure-saved' }));
  // The existing build right suffices; this sender has no approval rights.
  const viewer = {
    name: 'Builder',
    email: 'builder@example.test',
    role: 'builder',
    rights: ['build'] as ['build'],
  };
  const person = { identity: { viewer }, hosted: true, save };
  const turn = (text: string | null) =>
    f.turn(
      { work: 'planning', page: 'structure' },
      () => {
        if (text !== null) put(root, 'plan/structure.md', text);
      },
      person,
    );
  return { root, base, save, turn };
}

it.each([
  ...validStructures.map(([name, text]) => ['en', name, text] as const),
  ['es', 'starter', starter] as const,
])(
  'Autopilot saves a valid Structure turn with no approval or signature (%s / %s)',
  async (locale, _name, text) => {
    vi.stubEnv('LC_ALL', locale);
    const f = fixture();
    const chat = await f.turn(text);
    const head = git(f.root, 'rev-parse', 'HEAD');
    expect(head).not.toBe(f.base);
    expect(git(f.root, 'show', 'HEAD:plan/structure.md')).toBe(text.trim());
    expect(git(f.root, 'diff', '--name-only', f.base, head)).toBe('plan/structure.md');
    expect(git(f.root, 'log', '-1', '--format=%ae')).toBe('builder@example.test');
    const choices = readAutoChoices(f.root);
    expect(choices).toEqual([
      {
        step: 'structure',
        agent: 'claude',
        by: 'builder@example.test',
        commit: head,
        at: expect.any(String),
      },
    ]);
    expect(f.save).toHaveBeenCalledOnce();
    expect(f.save.mock.calls[0]?.[0]).toMatchObject({
      step: 'structure',
      files: [{ path: 'plan/structure.md' }],
    });
    expect(existsSync(join(f.root, 'design/approval.json'))).toBe(false);
    expect(existsSync(join(f.root, '.git/ape-release-approval.json'))).toBe(false);
    expect(
      chat?.messages.some((message) =>
        message.text.includes(
          locale === 'es' ? 'Autopilot guardó la Estructura.' : 'Autopilot saved the Structure.',
        ),
      ),
    ).toBe(true);
    expect(
      chat?.messages.some((message) =>
        message.text.includes(locale === 'es' ? 'necesita tu OK' : 'needs your OK'),
      ),
    ).toBe(false);
  },
);

it.each([
  ['fenced table with notes', `\x60\x60\x60md\n${starter}\n\x60\x60\x60`, 'before the table'],
  [
    'fenced table without notes',
    `\x60\x60\x60\n${starter.split('Sign-in:')[0]}\x60\x60\x60`,
    'before the table',
  ],
  ['fence-only notes', `${starter.split('Sign-in:')[0]}\x60\x60\x60\n\x60\x60\x60`, 'plain notes'],
  ['tilde fence', `~~~md\n${starter}\n~~~`, 'before the table'],
  ['indented fence', `    \x60\x60\x60\n${starter}`, 'before the table'],
  ['fence in notes', `${starter.trim()}\n~~~`, 'plain notes'],
  [
    'escaped header pipe',
    starter.replace('Section | First screen', 'Section\\|First screen'),
    'use "Section" for column 1',
  ],
  [
    'renamed header column',
    starter.replace('First screen', 'Screen'),
    'use "First screen" for column 2',
  ],
  [
    'orphan row without a leading pipe',
    starter.replace('Sign-in:', 'Archive | | members | app | no |\nSign-in:'),
    'Row 6',
  ],
  [
    'missing first screen',
    starter.replace('| Home | / |', '| Archive | |'),
    'Archive needs a first screen.',
  ],
  [
    'unknown first screen',
    starter.replace('| Home | / |', '| Archive | /archive |'),
    'Archive: the first screen /archive was not found',
  ],
  [
    'repeated name',
    starter.replace('| Settings | /settings |', '| Home | /settings |'),
    'Home: another section has this name',
  ],
  ['empty file', '', 'Use one structure table'],
  ['no table', '# App structure\nPhone: tabs; wider: rail.', 'before the table'],
  [
    'header only',
    '# App structure\n| Section | First screen | Who | Place | Main |\n|---|---|---|---|---|',
    'Name at least one section',
  ],
  ['no notes', starter.split('Sign-in:')[0]?.trim() ?? '', 'Add short notes'],
  ['no file', null, 'the step or its saved prototype version is unknown'],
] as const)('asks for help with the reader’s plain words for %s', async (_case, text, reason) => {
  const f = fixture();
  const chat = await f.turn(text);
  expect(
    chat?.messages.some(
      (message) =>
        message.from === 'system' &&
        message.text.includes('Autopilot needs your OK:') &&
        message.text.includes(reason),
    ),
  ).toBe(true);
  expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.base);
  expect(readAutoChoices(f.root)).toEqual([]);
  expect(f.save).not.toHaveBeenCalled();
  expect(existsSync(join(f.root, 'design/approval.json'))).toBe(false);
});

it('keeps the reader’s Spanish refusal and does not save an invalid draft', async () => {
  vi.stubEnv('LC_ALL', 'es');
  const f = fixture();
  const chat = await f.turn(starter.replace('| Home | / |', '| Archivo | |'));
  expect(
    chat?.messages.some((message) =>
      message.text.includes('Archivo necesita una primera pantalla'),
    ),
  ).toBe(true);
  expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.base);
  expect(f.save).not.toHaveBeenCalled();
});

it.each(refusedStructures)(
  'Autopilot refuses $name with a plain line reason',
  async ({ text, line, excerpt }) => {
    const f = fixture();
    const chat = await f.turn(text);
    expect(
      chat?.messages.some(
        (message) =>
          message.from === 'system' &&
          message.text.includes('Autopilot needs your OK:') &&
          message.text.includes(`Row ${line} ("${excerpt}")`),
      ),
    ).toBe(true);
    expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.base);
    expect(readAutoChoices(f.root)).toEqual([]);
    expect(f.save).not.toHaveBeenCalled();
  },
);

it('Autopilot keeps the Spanish grammar reason and refuses an indented file', async () => {
  vi.stubEnv('LC_ALL', 'es');
  const f = fixture();
  const chat = await f.turn(`    ${starter}`);
  expect(
    chat?.messages.some(
      (message) =>
        message.text.includes('Fila 1 ("# App structure")') &&
        message.text.includes('antes de la tabla'),
    ),
  ).toBe(true);
  expect(git(f.root, 'rev-parse', 'HEAD')).toBe(f.base);
  expect(readAutoChoices(f.root)).toEqual([]);
  expect(f.save).not.toHaveBeenCalled();
});
