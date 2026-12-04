import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import * as fs from 'node:fs/promises';
import { join } from 'node:path';
import { FRAME_SIZES, type Scene } from '@buffcore/config';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Run } from './commands/prototype/scene.ts';
import { SceneTimeoutError } from './commands/prototype/scene-render.ts';
import { snapshot } from './commands/prototype/snapshot-command.ts';
import { takeProgressSlot } from './commands/prototype/snapshot-storage.ts';
import { snapshotProgressDirectory } from './commands/prototype/validation.ts';
import { clearProducts, commit, git, product, put } from './test/change-environment-fixture.ts';

const fixture = vi.hoisted(() => ({
  root: '',
  rendered: [] as string[],
  warmed: [] as string[],
  fail: '',
  timedOut: '',
  browserVersion: '140.0.0.0',
  design: 'blue',
  theme: 'fixture',
  locales: ['en'],
  url: 'http://127.0.0.1:1',
  finding: true,
  photo: true,
  apiCalls: false,
  untrackedRequests: false,
}));

// The bindings the journal made, so a test can forge an entry with a valid checksum.
const bindings = vi.hoisted(() => new Map<string, string>());
vi.mock('./commands/prototype/snapshot-progress-entry.ts', async (original) => {
  const actual = await original<typeof import('./commands/prototype/snapshot-progress-entry.ts')>();
  return {
    ...actual,
    sceneBinding: (...args: Parameters<typeof actual.sceneBinding>) => {
      const binding = actual.sceneBinding(...args);
      bindings.set(args[2], binding);
      return binding;
    },
  };
});

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof fs>();
  return { ...actual, readFile: vi.fn(actual.readFile), writeFile: vi.fn(actual.writeFile) };
});
vi.mock('node:os', async (original) => ({
  ...(await original<typeof import('node:os')>()),
  availableParallelism: () => 2,
}));
vi.mock('./project.ts', () => ({
  findRoot: () => fixture.root,
  loadEnv: () => ({ APE_APP_URL: fixture.url }),
  developmentOnly: () => {},
  loadProduct: async () => ({ locales: fixture.locales }),
}));
vi.mock('./commands/design/state.ts', () => ({
  designState: async () => ({ hash: fixture.design, tokens: { blue: '123' } }),
}));
vi.mock('./commands/design/sources.ts', () => ({
  loadTheme: async () => ({ key: fixture.theme, color: {} }),
}));
vi.mock('@buffcore/tokens', async (original) => ({
  ...(await original<typeof import('@buffcore/tokens')>()),
  checkTheme: () => [],
}));
vi.mock('./commands/prototype/browser.ts', () => ({
  PageLoadError: class extends Error {},
  browserSession: () => ({
    get: async () => ({ version: () => fixture.browserVersion }),
    close: async () => {},
  }),
}));
vi.mock('./commands/prototype/scene.ts', () => ({
  warmSurface: async (_browser: unknown, { key }: Scene) => {
    fixture.warmed.push(key);
  },
  snapScene: async (_browser: unknown, { key }: Scene, run: Run) => {
    fixture.rendered.push(key);
    if (fixture.fail === key) throw new Error('Fixture stopped');
    if (fixture.timedOut === key) throw new SceneTimeoutError('Scene timed out');
    const file = `${key}.fixture.png`;
    if (fixture.photo) writeFileSync(join(run.out, file), Buffer.from([0x89, 0x50, key.length]));
    return {
      apiCalls: key === 'first' && fixture.apiCalls,
      untrackedRequests: key === 'first' && fixture.untrackedRequests,
      screenshots: fixture.photo ? { fixture: `${run.commit}/${file}` } : {},
      problems:
        key === (process.env.FIXTURE_MORE_SCENES ? 'fourth' : 'third') &&
        fixture.finding &&
        !run.photosOnly
          ? [{ check: 'contrast', scene: key, theme: 'fixture', detail: 'Faint text' }]
          : [],
      cut: key === 'first' && fixture.photo ? ['fixture'] : [],
      hints:
        key === 'first' && !run.photosOnly
          ? [{ scene: key, theme: 'fixture', mode: 'light', locale: 'en', detail: 'Fallback font' }]
          : [],
    };
  },
}));

// Each test runs several snapshots; at this machine's load one can pass 5 s.
vi.setConfig({ testTimeout: 15_000 });

const sceneSource = (...keys: string[]) =>
  `export default ${JSON.stringify({
    scenes: keys.map((key) => ({ key, title: key, surface: 'app', frame: 'phone', props: {} })),
    flows: [],
  })};\n`;

beforeEach(() => {
  fixture.root = product().root;
  fixture.rendered = [];
  fixture.warmed = [];
  fixture.fail = 'second';
  fixture.timedOut = '';
  fixture.browserVersion = '140.0.0.0';
  fixture.finding = true;
  fixture.photo = true;
  fixture.apiCalls = false;
  fixture.untrackedRequests = false;
  fixture.design = 'blue';
  fixture.theme = 'fixture';
  fixture.locales = ['en'];
  fixture.url = 'http://127.0.0.1:1';
  put(fixture.root, 'prototype/scenes.ts', sceneSource('first', 'second', 'third'));
  put(fixture.root, 'prototype/data/examples.ts', 'export const examples = [{ id: "one" }];');
  put(fixture.root, 'design/theme.ts', 'export default {};');
  git(fixture.root, 'config', 'core.autocrlf', 'false');
  commit(fixture.root);
  vi.stubGlobal('fetch', async () => ({ status: 200 }));
  vi.stubEnv('LC_ALL', 'en');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(fs.readFile).mockReset();
  vi.mocked(fs.writeFile).mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  clearProducts();
});

async function run(flags: Parameters<typeof snapshot>[0] = {}) {
  process.exitCode = undefined;
  fixture.rendered = [];
  fixture.warmed = [];
  const errors: string[] = [];
  const out: string[] = [];
  const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    errors.push(String(chunk));
    return true;
  });
  const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    await snapshot({ json: true, ...flags });
    return {
      code: Number(process.exitCode ?? 0),
      drawn: [...fixture.rendered],
      warmed: [...fixture.warmed],
      continuation: errors
        .join('')
        .split('\n')
        .filter((line) => /^Continu/.test(line)),
      result: JSON.parse(out.join('')),
    };
  } finally {
    stderr.mockRestore();
    stdout.mockRestore();
    log.mockRestore();
  }
}

const progress = () => snapshotProgressDirectory(fixture.root, '');
const short = () => git(fixture.root, 'rev-parse', '--short', 'HEAD');
const published = () => join(fixture.root, 'prototype/snapshots', short());

async function interrupted() {
  expect(await run()).toMatchObject({ code: 2, drawn: ['first', 'second'], continuation: [] });
  expect(existsSync(join(published(), 'report.json'))).toBe(false);
  expect(readdirSync(progress()).sort()).toEqual(['0', '1', 'progress.json']);
  expect(readdirSync(join(progress(), '0')).sort()).toEqual(['first.fixture.png', 'result.json']);
  expect(existsSync(join(progress(), '1', 'result.json'))).toBe(false);
}

function replaceJournalPicture(field?: 'apiCalls' | 'untrackedRequests') {
  const identity = readFileSync(join(progress(), 'progress.json'), 'utf8');
  const dir = join(progress(), '0');
  const marker = join(dir, 'result.json');
  const { result } = JSON.parse(readFileSync(marker, 'utf8'));
  if (field) result[field] = true;
  const forged = Buffer.from([0x89, 0x50, 99]);
  writeFileSync(join(dir, 'first.fixture.png'), forged);
  const binding = bindings.get('first') ?? '';
  expect(JSON.parse(binding).slice(0, 3)).toEqual([identity, 0, 'first']);
  const checksum = createHash('sha256')
    .update(binding)
    .update(JSON.stringify(result))
    .update(createHash('sha256').update(forged).digest('hex'))
    .digest('hex');
  writeFileSync(marker, JSON.stringify({ checksum, result }));
}

it('resumes a journal picture with a recomputed checksum in the terminal (the forge is valid)', async () => {
  await interrupted();
  replaceJournalPicture();
  fixture.fail = '';
  fixture.finding = false;
  expect(await run()).toMatchObject({ drawn: ['second', 'third'] });
});

it('redraws a journal picture with a recomputed checksum when Studio can issue proof', async () => {
  await interrupted();
  replaceJournalPicture();
  vi.stubEnv('APE_SNAPSHOT_RUN_ID', '99999999-9999-4999-8999-999999999999');
  fixture.fail = '';
  fixture.finding = false;
  expect(await run()).toMatchObject({
    code: 0,
    drawn: ['first', 'second', 'third'],
    continuation: [],
  });
  expect(readFileSync(join(published(), 'first.fixture.png'))).toEqual(
    Buffer.from([0x89, 0x50, 5]),
  );
});

it.each(['apiCalls', 'untrackedRequests'] as const)(
  'redraws a journaled %s scene from an older run',
  async (field) => {
    await interrupted();
    replaceJournalPicture(field);
    fixture.fail = '';
    expect(await run()).toMatchObject({ drawn: ['first', 'second', 'third'], continuation: [] });
  },
);

it.each(['apiCalls', 'untrackedRequests'] as const)(
  'never journals a scene with %s',
  async (field) => {
    fixture[field] = true;
    expect(await run()).toMatchObject({ code: 2, drawn: ['first', 'second'] });
    expect(existsSync(join(progress(), '0', 'result.json'))).toBe(false);
    fixture.fail = '';
    expect(await run()).toMatchObject({ drawn: ['first', 'second', 'third'], continuation: [] });
  },
);

function files(dir: string) {
  return readdirSync(dir)
    .sort()
    .map((name) => {
      const bytes = readFileSync(join(dir, name));
      return [
        name,
        name === 'report.json'
          ? Buffer.from(bytes.toString().replace(/"createdAt": "[^"]+"/, '"createdAt": "time"'))
          : bytes,
      ];
    });
}

it('keeps one finished scene outside the report and Git, then publishes the same files and findings', async () => {
  await interrupted();
  expect(git(fixture.root, 'status', '--porcelain', '--untracked-files=all')).toBe('');
  put(progress(), '1/result.json.tmp', '{');
  fixture.fail = '';
  expect(await run()).toMatchObject({
    code: 1,
    drawn: ['second', 'third'],
    warmed: [],
    continuation: ['Continuing from scene 2 of 3: 1 scene was already finished.'],
    result: { screenshots: 3, scene: null, cut: ['first'], problemCount: 1 },
  });
  expect(existsSync(progress())).toBe(false);
  const resumed = files(published());
  expect(resumed.map(([name]) => name)).toEqual([
    'data.json',
    'design.json',
    'first.fixture.png',
    'report.json',
    'second.fixture.png',
    'third.fixture.png',
  ]);
  rmSync(published(), { recursive: true, force: true });
  expect(await run()).toMatchObject({
    code: 1,
    drawn: ['first', 'second', 'third'],
    continuation: [],
  });
  expect(files(published())).toEqual(resumed);
});

it('resumes on other ports: the servers addresses are not part of the identity', async () => {
  await interrupted();
  fixture.url = 'http://127.0.0.1:2';
  fixture.fail = '';
  expect(await run()).toMatchObject({
    drawn: ['second', 'third'],
    continuation: ['Continuing from scene 2 of 3: 1 scene was already finished.'],
  });
});

it('prints the continuation line in Spanish', async () => {
  vi.stubEnv('LC_ALL', 'es');
  await interrupted();
  fixture.fail = '';
  expect(await run()).toMatchObject({
    drawn: ['second', 'third'],
    continuation: ['Continuando desde la escena 2 de 3: ya se completó 1 escena.'],
  });
});

it.each([
  ['dirty source', () => put(fixture.root, 'src/app.ts', 'export default "changed";')],
  ['branch', () => git(fixture.root, 'switch', '-qc', 'different')],
  [
    'design hash',
    () => {
      fixture.design = 'yellow';
    },
  ],
  [
    'theme',
    () => {
      fixture.theme = 'yellow';
    },
  ],
  [
    'locales',
    () => {
      fixture.locales = ['en', 'es'];
    },
  ],
  [
    'Chromium',
    () => {
      fixture.browserVersion = '141.0.0.0';
    },
  ],
  ['corrupt index', () => put(progress(), 'progress.json', '{')],
  ['corrupt result', () => put(progress(), '0/result.json', '{}')],
  ['corrupt screenshot', () => put(progress(), '0/first.fixture.png', 'PNG')],
  [
    'misplaced result',
    () => cpSync(join(progress(), '0'), join(progress(), '1'), { recursive: true }),
  ],
] as const)('restarts from the first scene after changing %s', async (_name, change) => {
  await interrupted();
  put(progress(), 'old', 'previous run');
  change();
  fixture.fail = 'first';
  expect(await run()).toMatchObject({ code: 2, drawn: ['first'], continuation: [] });
  expect(existsSync(join(progress(), 'old'))).toBe(false);
  expect(existsSync(join(progress(), '0', 'result.json'))).toBe(false);
});

it.each(['scene-check', 'scene-look'])(
  'starts over when the drawing code changes (%s, from the in-place looks)',
  async (name) => {
    await interrupted();
    const read = vi.mocked(fs.readFile).getMockImplementation();
    const changed = async (...args: Parameters<typeof fs.readFile>) => {
      const text = await (read as typeof fs.readFile)(...args);
      return String(args[0]).endsWith(`${name}.ts`)
        ? Buffer.from(`${String(text)}\n// changed`)
        : text;
    };
    vi.mocked(fs.readFile).mockImplementation(changed as typeof fs.readFile);
    fixture.fail = '';
    expect(await run()).toMatchObject({ drawn: ['first', 'second', 'third'], continuation: [] });
  },
);

it.each(['VITE_FIXTURE', 'EXPO_PUBLIC_FIXTURE'])(
  'starts over when a public value (%s) changes, even for a scene with no fingerprint',
  async (name) => {
    vi.stubEnv(name, 'one');
    await interrupted();
    vi.stubEnv(name, 'two');
    fixture.fail = '';
    expect(await run()).toMatchObject({ drawn: ['first', 'second', 'third'], continuation: [] });
  },
);

it('starts over when only the commit changes', async () => {
  fixture.photo = false;
  expect(await run()).toMatchObject({ code: 2, drawn: ['first', 'second'] });
  expect(existsSync(join(progress(), '0', 'result.json'))).toBe(true);
  put(progress(), 'old', 'previous run');
  git(fixture.root, 'commit', '--allow-empty', '-qm', 'new HEAD');
  fixture.fail = 'first';
  expect(await run()).toMatchObject({ code: 2, drawn: ['first'], continuation: [] });
  expect(existsSync(join(progress(), 'old'))).toBe(false);
});

it('starts over when the loaded scene list changes with the same source bytes', async () => {
  put(
    fixture.root,
    'prototype/scenes.ts',
    [
      'const scene = (key) => ({ key, title: key, surface: "app", frame: "phone", props: {} });',
      'export default { get scenes() { return ["first", "second", "third",',
      '...(process.env.FIXTURE_MORE_SCENES ? ["fourth"] : [])].map(scene); }, flows: [] };',
    ].join('\n'),
  );
  commit(fixture.root);
  await interrupted();
  vi.stubEnv('FIXTURE_MORE_SCENES', '1');
  fixture.fail = '';
  expect(await run()).toMatchObject({
    drawn: ['first', 'second', 'third', 'fourth'],
    continuation: [],
  });
  expect(existsSync(progress())).toBe(false);
});

it.each(['--assume-unchanged', '--skip-worktree'])(
  'starts over after a tracked source edit hidden by %s',
  async (flag) => {
    git(fixture.root, 'update-index', flag, 'src/app.ts');
    await interrupted();
    put(fixture.root, 'src/app.ts', 'export default "changed";');
    expect(git(fixture.root, 'status', '--porcelain')).toBe('');
    fixture.fail = 'first';
    expect(await run()).toMatchObject({ code: 2, drawn: ['first'], continuation: [] });
  },
);

it('starts over after a comment changes in the scene file even if ignored by Git', async () => {
  git(fixture.root, 'rm', '--cached', 'prototype/scenes.ts');
  put(fixture.root, '.gitignore', '.ape/\n.env\nprototype/scenes.ts\n');
  commit(fixture.root);
  await interrupted();
  put(fixture.root, 'prototype/scenes.ts', `// edit\n${sceneSource('first', 'second', 'third')}`);
  expect(git(fixture.root, 'status', '--porcelain')).toBe('');
  fixture.fail = 'first';
  expect(await run()).toMatchObject({ code: 2, drawn: ['first'], continuation: [] });
});

it('compares the contents of a dirty file on the same commit', async () => {
  put(fixture.root, 'src/app.ts', 'export default "edit 1";');
  await interrupted();
  put(fixture.root, 'src/app.ts', 'export default "edit 2";');
  fixture.fail = 'first';
  expect(await run()).toMatchObject({ code: 2, drawn: ['first'], continuation: [] });
});

function seedReport() {
  put(
    fixture.root,
    'prototype/snapshots/seed/report.json',
    JSON.stringify({
      createdAt: '2026-01-01T00:00:00.000Z',
      commit: 'seed',
      scenes: [{ key: 'first' }],
    }),
  );
  commit(fixture.root);
  // The scene drawn alone is the one with the finding, which would make the run fail.
  fixture.finding = false;
}

it('leaves full-run progress alone for --remake', async () => {
  seedReport();
  await interrupted();
  const before = files(join(progress(), '0'));
  const identity = readFileSync(join(progress(), 'progress.json'));
  vi.mocked(fs.readFile).mockClear();
  expect(await run({ remake: true })).toMatchObject({
    code: 0,
    drawn: ['first'],
    continuation: [],
  });
  expect(
    vi.mocked(fs.readFile).mock.calls.filter(([path]) => String(path).startsWith(progress())),
  ).toEqual([]);
  expect(files(join(progress(), '0'))).toEqual(before);
  expect(readFileSync(join(progress(), 'progress.json'))).toEqual(identity);
});

it('--scene over a subset keeps the other scenes entries and resumes its own', async () => {
  seedReport();
  await interrupted();
  const before = files(join(progress(), '0'));
  const identity = readFileSync(join(progress(), 'progress.json'));
  // A subset that includes the finished scene draws only the rest of the subset.
  fixture.fail = 'third';
  expect(await run({ scene: 'first,third' })).toMatchObject({ code: 2, drawn: ['third'] });
  fixture.fail = '';
  expect(await run({ scene: 'third' })).toMatchObject({ code: 0, drawn: ['third'] });
  expect(files(join(progress(), '0'))).toEqual(before);
  expect(readFileSync(join(progress(), 'progress.json'))).toEqual(identity);
  expect(existsSync(join(progress(), '2'))).toBe(false);
  // The full run still finds the first scene; the subset's published scene is drawn again.
  expect(await run()).toMatchObject({
    code: 0,
    drawn: ['second', 'third'],
    continuation: ['Continuing from scene 2 of 3: 1 scene was already finished.'],
  });
  expect(existsSync(progress())).toBe(false);
});

it('starts fresh with cyclic props and bigint on the same dirty checkout', async () => {
  const source = sceneSource('first', 'second', 'third').replace(
    'export default ',
    'const definition = ',
  );
  put(
    fixture.root,
    'prototype/scenes.ts',
    `${source}\nconst props = { size: 5n }; props.self = props;\ndefinition.scenes[0].props = props;\nexport default definition;`,
  );
  expect(await run()).toMatchObject({ code: 2, drawn: ['first', 'second'] });
  expect(existsSync(progress())).toBe(false);
  fixture.fail = '';
  expect(await run()).toMatchObject({ drawn: ['first', 'second', 'third'], continuation: [] });
  expect(JSON.parse(readFileSync(join(published(), 'report.json'), 'utf8')).dirty).toBe(true);
});

it.each([
  [
    'handlers, by their source text',
    '{ step: "one", onPress: () => {}, list: [function tap() {}] }',
    ['second', 'third'],
  ],
  ['a bound handler, never', '{ onPress: (() => {}).bind(null) }', ['first', 'second', 'third']],
] as const)('resumes scenes whose props hold %s', async (_name, props, drawn) => {
  const source = sceneSource('first', 'second', 'third').replace(
    'export default ',
    'const definition = ',
  );
  put(
    fixture.root,
    'prototype/scenes.ts',
    `${source}\ndefinition.scenes[0].props = ${props};\nexport default definition;`,
  );
  commit(fixture.root);
  expect(await run()).toMatchObject({ code: 2, drawn: ['first', 'second'] });
  fixture.fail = '';
  expect(await run()).toMatchObject({ drawn });
});

it('keeps the finished scenes of a run whose scene failed both tries; the next draws only that one', async () => {
  fixture.timedOut = 'first';
  fixture.fail = '';
  expect(await run()).toMatchObject({ code: 1, drawn: ['first', 'first', 'second', 'third'] });
  expect(existsSync(join(progress(), '0', 'result.json'))).toBe(false);
  expect(existsSync(join(progress(), '1', 'result.json'))).toBe(true);
  fixture.timedOut = '';
  expect(await run()).toMatchObject({
    code: 1,
    drawn: ['first'],
    continuation: ['Continuing from scene 1 of 3: 2 scenes were already finished.'],
  });
  // Every scene drawn (the finding is a check's, not a failure to draw): the journal is done.
  expect(existsSync(progress())).toBe(false);
  const report = JSON.parse(readFileSync(join(published(), 'report.json'), 'utf8'));
  expect(report.scenes.map((scene: { key: string }) => scene.key)).toEqual([
    'first',
    'second',
    'third',
  ]);
  expect(report.problems.map((problem: { check: string }) => problem.check)).toEqual(['contrast']);
});

it.each([
  ['a class instance', 'new (class Example { value = process.env.FIXTURE_PROP; })()'],
  ['a regular expression', 'new RegExp(process.env.FIXTURE_PROP)'],
] as const)(
  'starts fresh with %s even when source bytes are unchanged',
  async (_name, expression) => {
    const source = sceneSource('first', 'second', 'third').replace(
      'export default ',
      'const definition = ',
    );
    put(
      fixture.root,
      'prototype/scenes.ts',
      `${source}\nObject.defineProperty(definition.scenes[0], 'props', { get: () => ${expression} });\nexport default definition;`,
    );
    vi.stubEnv('FIXTURE_PROP', 'first');
    expect(await run()).toMatchObject({ code: 2, drawn: ['first', 'second'] });
    expect(existsSync(progress())).toBe(false);
    vi.stubEnv('FIXTURE_PROP', 'second');
    fixture.fail = '';
    expect(await run()).toMatchObject({ drawn: ['first', 'second', 'third'], continuation: [] });
  },
);

it('starts over when a plain scene prop changes without a source edit', async () => {
  const source = sceneSource('first', 'second', 'third').replace(
    'export default ',
    'const definition = ',
  );
  put(
    fixture.root,
    'prototype/scenes.ts',
    `${source}\nObject.defineProperty(definition.scenes[0], 'props', { get: () => ({ label: process.env.FIXTURE_PROP }) });\nexport default definition;`,
  );
  commit(fixture.root);
  vi.stubEnv('FIXTURE_PROP', 'first');
  await interrupted();
  vi.stubEnv('FIXTURE_PROP', 'second');
  fixture.fail = '';
  expect(await run()).toMatchObject({ drawn: ['first', 'second', 'third'], continuation: [] });
});

it('starts over when the linked phone width changes from 390 to 391', async () => {
  expect(FRAME_SIZES.phone.width).toBe(390);
  await interrupted();
  FRAME_SIZES.phone.width = 391;
  try {
    fixture.fail = '';
    expect(await run()).toMatchObject({ drawn: ['first', 'second', 'third'], continuation: [] });
  } finally {
    FRAME_SIZES.phone.width = 390;
  }
});

it('clears progress before drawing when a staged gitlink prevents hashing', async () => {
  await interrupted();
  const head = git(fixture.root, 'rev-parse', 'HEAD');
  mkdirSync(join(fixture.root, 'linked-source'));
  git(fixture.root, 'update-index', '--add', '--cacheinfo', `160000,${head},linked-source`);
  fixture.fail = 'first';
  expect(await run()).toMatchObject({ code: 2, drawn: ['first'], continuation: [] });
  expect(existsSync(progress())).toBe(false);
});

it('leaves only a temporary marker when interrupted during a progress write', async () => {
  const actual = await vi.importActual<typeof fs>('node:fs/promises');
  fixture.fail = '';
  const marker = join(progress(), '1', 'result.json');
  vi.mocked(fs.writeFile).mockImplementation(async (path, data, options) => {
    if (!String(path).startsWith(marker)) return actual.writeFile(path, data, options);
    await actual.writeFile(path, String(data).slice(0, 20));
    throw new Error('Interrupted progress write');
  });
  expect(await run()).toMatchObject({ code: 2, drawn: ['first', 'second'] });
  expect(existsSync(marker)).toBe(false);
  expect(existsSync(`${marker}.tmp`)).toBe(true);
  expect(existsSync(join(published(), 'report.json'))).toBe(false);
  vi.mocked(fs.writeFile).mockReset();
  expect(await run()).toMatchObject({ drawn: ['second', 'third'] });
});

it('refuses to publish a continued report when the tree changes after its last artifact', async () => {
  await interrupted();
  const actual = await vi.importActual<typeof fs>('node:fs/promises');
  fixture.fail = '';
  vi.mocked(fs.writeFile).mockImplementation(async (path, data, options) => {
    await actual.writeFile(path, data, options);
    if (String(path).endsWith('design.json')) put(fixture.root, 'src/app.ts', 'export default {};');
  });
  expect(await run()).toMatchObject({ code: 2, drawn: ['second', 'third'] });
  expect(existsSync(join(published(), 'report.json'))).toBe(false);
  expect(existsSync(progress())).toBe(false);
});

it('still takes a full snapshot when runtime props cannot be serialized', async () => {
  const source = sceneSource('first', 'second', 'third').replace(
    'export default ',
    'const definition = ',
  );
  put(
    fixture.root,
    'prototype/scenes.ts',
    `${source}\ndefinition.scenes[0].props = { action: () => {} };\nexport default definition;`,
  );
  fixture.fail = '';
  expect(await run()).toMatchObject({ code: 1, drawn: ['first', 'second', 'third'] });
  expect(existsSync(join(published(), 'report.json'))).toBe(true);
});

it('runs independently while another writer owns the progress slot', async () => {
  await interrupted();
  const release = await takeProgressSlot(progress());
  expect(release).toBeDefined();
  try {
    fixture.fail = '';
    expect(await run()).toMatchObject({ drawn: ['first', 'second', 'third'], continuation: [] });
    expect(existsSync(join(progress(), '0', 'result.json'))).toBe(true);
    expect(existsSync(join(progress(), '1', 'result.json'))).toBe(false);
  } finally {
    release?.();
  }
});
