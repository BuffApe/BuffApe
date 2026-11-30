import './test/without-studio-lock.ts';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs/promises';
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { composePrompt } from './commands/ui/chat/prompt.ts';
import { stepContext } from './commands/ui/chat/step-context.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { Start } from './commands/ui/runner.ts';
import { promptText } from './test/prompt-text.ts';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>();
  return { ...actual, lstat: vi.fn(actual.lstat) };
});

const sandbox = resolve('.ape/fu31-step-context');
const engines: ChatEngine[] = [];
beforeAll(() => mkdir(sandbox, { recursive: true }));
afterEach(async () => {
  await Promise.all(engines.splice(0).map((engine) => engine.shutdown()));
  vi.unstubAllEnvs();
});
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});

async function fixture(page = 'brief') {
  const root = await mkdtemp(join(sandbox, 'product-'));
  await mkdir(join(root, 'plan'));
  const inputs: string[] = [];
  const prompts: string[] = [];
  const children: ChildProcess[] = [];
  const start = vi.fn<Start>(() => {
    prompts.push(composePrompt(engine.get(chat.id) as Chat, root));
    let input = '';
    const stdin = new PassThrough();
    stdin.on('data', (chunk) => {
      input += chunk;
    });
    stdin.on('finish', () => inputs.push(promptText(input)));
    const child = Object.assign(new EventEmitter(), {
      stdin,
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    }) as unknown as ChildProcess;
    children.push(child);
    return child;
  });
  const engine = new ChatEngine(root, {
    start,
    detect: async () => [{ id: 'claude', state: 'ready' }],
    stop: vi.fn(),
  });
  engines.push(engine);
  const chat = await engine.create({ work: 'loop', page });
  const send = async () => {
    const count = inputs.length;
    expect(await engine.send(chat.id, 'Continue')).toBe(true);
    await vi.waitFor(() => expect(inputs).toHaveLength(count + 1));
    children.at(-1)?.stdout?.emit('data', '{"type":"result","is_error":false,"result":"Done"}\n');
    children.at(-1)?.emit('close', 0);
    await vi.waitFor(() => expect(engine.get(chat.id)?.state).toBe('idle'));
    return inputs.at(-1) as string;
  };
  return { root, chat, engine, send, start, prompts };
}

function facts(input: string) {
  return JSON.parse(input.split('Step context: ')[1]?.split('\n')[0] ?? 'null');
}

it.each([
  ['brief', 'plan'],
  ['plan', 'brand'],
  ['brand', 'journeys'],
  ['journeys', 'structure'],
  ['structure', 'prototype'],
  ['prototype', 'build'],
  ['build', 'release'],
  ['release', 'live'],
  ['live', undefined],
])('%s fixture stdin names %s next and preserves the composed prompt', async (page, next) => {
  const { send, start, prompts } = await fixture(page);
  const input = await send();
  expect(facts(input)).toMatchObject({ current: page, ...(next ? { next } : {}) });
  if (!next) expect(facts(input)).not.toHaveProperty('next');
  expect(input).toContain('Continue the saved plan');
  expect(input.endsWith(prompts[0] as string)).toBe(true);
  expect(start).toHaveBeenCalledOnce();
});

it('keeps four named milestones and excludes comments, other viewers and arbitrary files', async () => {
  const { root, send, chat, engine } = await fixture('plan');
  await writeFile(
    join(root, 'plan/brief.md'),
    '# Brief\n## Idea\nA useful product.\n<!--\n## PRIVATE-BRIEF\ncomment -->',
  );
  await writeFile(
    join(root, 'plan/roadmap.md'),
    '# Roadmap\n' +
      ['Start', 'Learn', 'Grow', 'Last'].map((name) => `## ${name}\n- C-001\n`).join('') +
      '<!--\n## PRIVATE-MILESTONE\n-->',
  );
  await writeFile(
    join(root, 'plan/journeys.md'),
    '| Journey | Actor | Steps |\n|---|---|---|\n| Begin | Founder | Open |\n<!-- | PRIVATE-PATH | Other | Secret | -->',
  );
  await writeFile(join(root, 'plan/other.md'), 'PRIVATE-ARBITRARY');
  await writeFile(join(root, 'product.ts'), 'PRIVATE-CODE');
  chat.messages.push({
    from: 'you',
    text: 'PRIVATE-VIEWER',
    by: 'another-viewer',
    at: new Date().toISOString(),
  });
  engine.store.saveRetry(chat);
  const input = await send();
  expect(facts(input)).toMatchObject({
    brief: { state: 'saved', count: 1, sections: ['Idea'] },
    roadmap: { state: 'saved', count: 4, milestones: ['Start', 'Learn', 'Grow', 'Last'] },
    journeys: { state: 'saved', count: 1, names: ['Begin'] },
  });
  expect(input).not.toContain('PRIVATE-');
});

it('refreshes saved facts on resumed turns without replaying other viewers', async () => {
  const { root, send, chat, engine } = await fixture('plan');
  await writeFile(join(root, 'plan/roadmap.md'), '## Old milestone');
  expect(facts(await send()).roadmap.milestones).toEqual(['Old milestone']);
  chat.session = 'fixture-session';
  chat.messages.push({
    from: 'you',
    text: 'PRIVATE-VIEWER',
    by: 'other',
    at: new Date().toISOString(),
  });
  engine.store.saveRetry(chat);
  await writeFile(join(root, 'plan/roadmap.md'), '## Fresh milestone');
  const input = await send();
  expect(facts(input).roadmap.milestones).toEqual(['Fresh milestone']);
  expect(input).not.toContain('Old milestone');
  expect(input).not.toContain('PRIVATE-VIEWER');
});

const readBackHints = {
  'en_US.UTF-8': 'For the next plan, consider adding a “Read-back” section to plan/brief.md.',
  'es_ES.UTF-8': 'Para el próximo plan, puedes añadir una sección «Read-back» en plan/brief.md.',
};

it.each(
  Object.entries(readBackHints).flatMap(([locale, hint]) => [
    { locale, hint, scenario: 'missing section', body: '', showsHint: true },
    {
      locale,
      hint,
      scenario: 'prose mention',
      body: 'Use Read-back on a future plan.\n',
      showsHint: true,
    },
    {
      locale,
      hint,
      scenario: 'longer title',
      body: '\n## The Read-back procedure\n',
      showsHint: true,
    },
    { locale, hint, scenario: 'section present', body: '\n## Read-back\n', showsHint: false },
    { locale, hint, scenario: 'closing hashes', body: '\n## Read-back ##\n', showsHint: false },
    { locale, hint, scenario: 'uppercase title', body: '\n## READ-BACK\n', showsHint: false },
  ]),
)('counts read-back hints in $locale with $scenario', async ({ locale, hint, body, showsHint }) => {
  const { root } = await fixture();
  vi.stubEnv('LC_ALL', locale);
  await writeFile(join(root, 'plan/brief.md'), `## The idea\nAnswer calls.\n${body}`);
  const earlySteps = ['brief', 'plan', 'journeys'];
  const laterSteps = ['brand', 'structure', 'prototype', 'build', 'release', 'live', 'unknown'];
  const counts = await Promise.all(
    [...earlySteps, ...laterSteps].map(async (page) => {
      const input = await stepContext({ page }, root);
      return input.split(hint).length - 1;
    }),
  );
  expect(counts).toEqual([
    ...earlySteps.map(() => (showsHint ? 1 : 0)),
    ...laterSteps.map(() => 0),
  ]);
  const input = await stepContext({ page: 'journeys' }, root);
  expect(facts(input).brief).toEqual({ state: 'saved', count: 1, sections: ['The idea'] });
});

it.each([
  ['brief.md', 'brief', '## Idea\nA useful product.\n', '## PRIVATE-BRIEF\nPrivate answer'],
  ['roadmap.md', 'roadmap', '## Start\n', '## PRIVATE-MILESTONE\n'],
  [
    'journeys.md',
    'journeys',
    '| Journey | Actor | Steps |\n|---|---|---|\n| Begin | Founder | Open |\n',
    '| Journey | Actor | Steps |\n|---|---|---|\n| PRIVATE-PATH | Other | Secret |\n',
  ],
])('keeps unfinished comments in %s out of fixture stdin', async (file, key, saved, hidden) => {
  const { root, send } = await fixture('plan');
  for (const prefix of ['', `${saved}<!-- closed example -->\n`]) {
    await writeFile(join(root, 'plan', file), `${prefix}<!-- unfinished comment\n${hidden}`);
    const input = await send();
    expect(facts(input)[key as string]).toEqual({ state: 'unknown' });
    expect(input).not.toContain('PRIVATE-');
  }
  // A completed comment is still excluded, while real saved facts remain available.
  await writeFile(join(root, 'plan', file), `${saved}<!--\n${hidden}\n-->`);
  const input = await send();
  expect(facts(input)[key as string].state).toBe('saved');
  expect(input).not.toContain('PRIVATE-');
});

it('reports missing, malformed and oversized artifacts as unknown', async () => {
  const { root, send } = await fixture();
  expect(facts(await send())).toMatchObject({
    brief: { state: 'unknown' },
    roadmap: { state: 'unknown' },
    journeys: { state: 'unknown' },
  });
  await writeFile(join(root, 'plan/brief.md'), 'not a brief');
  await writeFile(join(root, 'plan/roadmap.md'), 'not a roadmap');
  await writeFile(join(root, 'plan/journeys.md'), '| missing | columns |');
  expect(facts(await send())).toMatchObject({
    brief: { state: 'unknown' },
    roadmap: { state: 'unknown' },
    journeys: { state: 'unknown' },
  });
  await writeFile(join(root, 'plan/roadmap.md'), `## ${'x'.repeat(70_000)}`);
  expect(facts(await send()).roadmap).toEqual({ state: 'unknown' });
});

it('bounds summaries while retaining the actual milestone count', async () => {
  const { root, send } = await fixture('plan');
  await writeFile(
    join(root, 'plan/roadmap.md'),
    Array.from({ length: 30 }, (_, i) => `## ${i} ${'x'.repeat(500)}\n`).join(''),
  );
  const input = await send();
  expect(facts(input).roadmap).toMatchObject({ count: 30 });
  expect(facts(input).roadmap.milestones).toHaveLength(12);
  expect(JSON.stringify(facts(input)).length).toBeLessThan(6000);
  expect(facts(input).roadmap.milestones.every((name: string) => name.length <= 64)).toBe(true);
});

it('counts non-empty brief sections beyond the bounded summary', async () => {
  const { root, send } = await fixture();
  await writeFile(
    join(root, 'plan/brief.md'),
    Array.from({ length: 30 }, (_, i) => `## ${i} ${'x'.repeat(100)}\nAnswer\n`).join('') +
      '## Empty\n<!-- unanswered -->',
  );
  const brief = facts(await send()).brief;
  expect(brief).toMatchObject({ state: 'saved', count: 30 });
  expect(brief.sections).toHaveLength(12);
  expect(brief.sections.every((heading: string) => heading.length <= 64)).toBe(true);
});

it('does not follow a linked plan directory', async () => {
  const { root, send } = await fixture();
  const target = await mkdtemp(join(sandbox, 'linked-'));
  await writeFile(join(target, 'roadmap.md'), '## PRIVATE-LINK');
  await rm(join(root, 'plan'), { recursive: true });
  await symlink(target, join(root, 'plan'), 'junction');
  const input = await send();
  expect(facts(input).roadmap).toEqual({ state: 'unknown' });
  expect(input).not.toContain('PRIVATE-LINK');
});

it('does not follow a linked plan file', async (context) => {
  const { root, send } = await fixture();
  const outside = join(await mkdtemp(join(sandbox, 'outside-')), 'roadmap.md');
  await writeFile(outside, '## PRIVATE');
  try {
    await symlink(outside, join(root, 'plan/roadmap.md'), 'file');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EPERM') return context.skip();
    throw error;
  }
  const input = await send();
  expect(facts(input).roadmap).toEqual({ state: 'unknown' });
  expect(input).not.toContain('PRIVATE');
});

it.each([
  ['non-file', false, false],
  ['symbolic-link', true, true],
])('refuses %s metadata before reading plan facts', async (_kind, isFile, isSymbolicLink) => {
  const { root } = await fixture();
  const file = join(root, 'plan/roadmap.md');
  await writeFile(file, '## PRIVATE');
  const entry = await fs.lstat(file);
  const { lstat } = await vi.importActual<typeof fs>('node:fs/promises');
  const stat = vi.mocked(fs.lstat).mockImplementation(async (...args) => {
    if (args[0] === file)
      return Object.assign(Object.create(entry), {
        isFile: () => isFile,
        isSymbolicLink: () => isSymbolicLink,
      });
    return lstat(...args);
  });
  try {
    const input = await stepContext({ page: 'plan' }, root);
    expect(facts(input).roadmap).toEqual({ state: 'unknown' });
    expect(input).not.toContain('PRIVATE');
  } finally {
    stat.mockRestore();
  }
});

it('refuses a hard-linked plan file', async (context) => {
  const { root, send } = await fixture();
  const outside = join(await mkdtemp(join(sandbox, 'outside-')), 'roadmap.md');
  await writeFile(outside, '## PRIVATE');
  try {
    await link(outside, join(root, 'plan/roadmap.md'));
  } catch {
    return context.skip();
  }
  const input = await send();
  expect(facts(input).roadmap).toEqual({ state: 'unknown' });
  expect(input).not.toContain('PRIVATE');
});

it.each(['dev', 'ino'])('refuses a handle whose %s changed since lstat', async (field) => {
  const { root } = await fixture();
  const file = join(root, 'plan/roadmap.md');
  await writeFile(file, '## PRIVATE');
  const entry = await fs.lstat(file);
  const { lstat } = await vi.importActual<typeof fs>('node:fs/promises');
  const stat = vi.mocked(fs.lstat).mockImplementation(async (...args) => {
    if (args[0] === file) return Object.assign(Object.create(entry), { [field]: -1 });
    return lstat(...args);
  });
  try {
    const input = await stepContext({ page: 'plan' }, root);
    expect(facts(input).roadmap).toEqual({ state: 'unknown' });
    expect(input).not.toContain('PRIVATE');
  } finally {
    stat.mockRestore();
  }
});

it.each(['en_US.UTF-8', 'es_ES.UTF-8'])(
  'omits next-step guidance at the end or an unknown stage in %s',
  async (locale) => {
    const { root } = await fixture();
    vi.stubEnv('LC_ALL', locale);
    for (const page of ['live', 'instructions']) {
      const input = await stepContext({ page }, root);
      expect(facts(input)).not.toHaveProperty('next');
      expect(input).not.toContain('next rail step');
      expect(input).not.toContain('Siguiente paso');
    }
  },
);

it('leaves an unrecognized step unknown and translates the guidance', async () => {
  const { root } = await fixture();
  vi.stubEnv('LC_ALL', 'es_ES.UTF-8');
  expect(await stepContext({ page: 'brief' }, root)).toContain('Siguiente paso real: Plan');
  const input = await stepContext({ page: 'instructions' }, root);
  expect(input).toContain('Paso actual: Desconocido');
  expect(facts(input)).toMatchObject({ current: 'unknown' });
  expect(facts(input)).not.toHaveProperty('next');
});

it('quotes the saved not-this lines, bounded, and tells the agent to ask on a conflict', async () => {
  const { root, send } = await fixture('plan');
  await writeFile(
    join(root, 'plan/not-this.md'),
    `# Not this project\n<!-- - PRIVATE-EXAMPLE -->\n- No advertising\n${Array.from({ length: 30 }, (_, i) => `* Line ${i} ${'x'.repeat(300)}`).join('\n')}\n`,
  );
  const input = await send();
  const { notThis } = facts(input);
  expect(notThis).toMatchObject({ state: 'saved', count: 31 });
  expect(notThis.lines).toHaveLength(20);
  expect(notThis.lines[0]).toBe('No advertising');
  expect(notThis.lines.every((line: string) => line.length <= 120)).toBe(true);
  expect(input).toContain('quote that line and ask before going on');
  expect(input).not.toContain('PRIVATE-EXAMPLE');
  await writeFile(join(root, 'plan/not-this.md'), '## Not this project\n- No public profiles\n');
  expect(facts(await send()).notThis).toEqual({
    state: 'saved',
    count: 1,
    lines: ['No public profiles'],
  });
  vi.stubEnv('LC_ALL', 'es_ES.UTF-8');
  expect(await stepContext({ page: 'plan' }, root)).toContain('cita esa línea y pregunta');
});

it('reports not-this as unknown without the file, with no bullets or an unfinished comment', async () => {
  const { root } = await fixture('plan');
  const send = () => stepContext({ page: 'plan' }, root);
  const file = join(root, 'plan/not-this.md');
  expect(facts(await send()).notThis).toEqual({ state: 'unknown' });
  await writeFile(file, '# Not this project\n<!-- - No advertising -->\n');
  expect(facts(await send()).notThis).toEqual({ state: 'unknown' });
  await writeFile(file, '- No advertising\n<!-- unfinished\n- PRIVATE-LINE');
  const input = await send();
  expect(facts(input).notThis).toEqual({ state: 'unknown' });
  expect(input).not.toContain('PRIVATE-LINE');
});

it('does not follow a linked not-this file', async (context) => {
  const { root } = await fixture('plan');
  const send = () => stepContext({ page: 'plan' }, root);
  const outside = join(await mkdtemp(join(sandbox, 'outside-')), 'not-this.md');
  await writeFile(outside, '- PRIVATE-LINE');
  try {
    await symlink(outside, join(root, 'plan/not-this.md'), 'file');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EPERM') return context.skip();
    throw error;
  }
  const input = await send();
  expect(facts(input).notThis).toEqual({ state: 'unknown' });
  expect(input).not.toContain('PRIVATE-LINE');
});
