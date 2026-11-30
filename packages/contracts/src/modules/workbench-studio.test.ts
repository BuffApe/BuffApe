import { expect, it } from 'vitest';
import { safeDiagnosticsSchema } from './workbench-diagnostics.ts';
import { prototypeScenesReplySchema } from './workbench-prototype.ts';
import { commandRunSchema, studioStateSchema } from './workbench-studio.ts';

const state = {
  product: { name: 'Fixture', branch: 'main' },
  agents: { file: null, found: [] },
  stack: { state: 'stopped', app: '', admin: '', api: '' },
  runs: {},
  seeds: [],
};

it.each(['snapshot', 'compare:C-001:1:2'])('retains optional structured findings for %s', (id) => {
  const run = {
    state: 'failed',
    problems: [{ path: 'src/view.tsx', line: 12, message: 'Fix the label' }],
    problemCount: 23,
  };
  expect(studioStateSchema.parse({ ...state, runs: { [id]: run } }).runs[id]).toEqual(run);
});

it('accepts older runs without findings and empty findings without inventing a count', () => {
  expect(commandRunSchema.parse({ state: 'failed' })).toEqual({ state: 'failed' });
  expect(commandRunSchema.parse({ state: 'failed', problems: [], problemCount: 0 })).toEqual({
    state: 'failed',
    problems: [],
    problemCount: 0,
  });
  expect(commandRunSchema.parse({ state: 'failed', problems: [] })).not.toHaveProperty(
    'problemCount',
  );
});

it.each([
  { problemCount: -1 },
  { problemCount: 1.5 },
  { problemCount: '2' },
  { problems: [{ path: 'src/view.tsx', line: 0, message: 'Fix' }] },
  { problems: [{ path: 'src/view.tsx', line: 1.5, message: 'Fix' }] },
  { problems: [{ path: 'src/view.tsx', line: 1 }] },
  { problems: 'raw output' },
])('rejects malformed finding data (%j)', (fields) => {
  expect(commandRunSchema.safeParse({ state: 'failed', ...fields }).success).toBe(false);
});

it('retains an optional display refusal without changing old version rows', () => {
  const old = { change: 'C-001', versions: [] };
  const pending = {
    change: 'C-002',
    versions: [],
    approvalRefusal: 'milestone versions arrive with AP1.2',
  };
  expect(studioStateSchema.parse({ ...state, versions: [old, pending] }).versions).toEqual([
    old,
    pending,
  ]);
  expect(
    studioStateSchema.safeParse({ ...state, versions: [{ ...pending, approvalRefusal: 42 }] })
      .success,
  ).toBe(false);
  expect(studioStateSchema.parse(state).versions).toBeUndefined();
});

it('retains the optional host level place and commit, without changing older states', () => {
  const level = { source: 'host', where: 'Project console' };
  const levelCommit = 'a'.repeat(40);
  expect(studioStateSchema.parse({ ...state, level, levelCommit })).toMatchObject({
    level,
    levelCommit,
  });
  expect(studioStateSchema.parse(state)).not.toHaveProperty('level');
  expect(studioStateSchema.parse(state)).not.toHaveProperty('levelCommit');
  for (const invalid of [{ source: 'local', where: 'Console' }, { source: 'host' }])
    expect(studioStateSchema.safeParse({ ...state, level: invalid }).success).toBe(false);
  expect(studioStateSchema.safeParse({ ...state, levelCommit: 'not a commit' }).success).toBe(
    false,
  );
});

it.each([false, true])('retains the server containment fact %s', (contained) => {
  expect(studioStateSchema.parse({ ...state, contained }).contained).toBe(contained);
});

it('accepts older studio producers without a containment fact', () => {
  expect(studioStateSchema.parse(state).contained).toBeUndefined();
});

it('rejects a string claiming containment', () => {
  expect(studioStateSchema.safeParse({ ...state, contained: 'true' }).success).toBe(false);
});

it('retains only valid scene metadata and accepts older producers without it', () => {
  const prototypeScenes = [{ key: 'console', title: 'Console', surface: 'admin' }];
  expect(prototypeScenesReplySchema.parse({ ok: true, scenes: prototypeScenes })).toEqual({
    ok: true,
    scenes: prototypeScenes,
  });
  expect(studioStateSchema.parse({ ...state, prototypeScenes })).not.toHaveProperty(
    'prototypeScenes',
  );
  expect(
    prototypeScenesReplySchema.safeParse({
      ok: true,
      scenes: [{ ...prototypeScenes[0], surface: 'console' }],
    }).success,
  ).toBe(false);
});

it('carries the optional release fact and accepts older servers without it', () => {
  const release = { commit: 'a'.repeat(40), required: true, state: 'passed' };
  expect(studioStateSchema.parse({ ...state, release }).release).toEqual(release);
  expect(studioStateSchema.parse(state).release).toBeUndefined();
  for (const bad of [
    { ...release, state: 'ready' },
    { ...release, required: 'yes' },
    { required: true, state: 'passed' },
  ])
    expect(studioStateSchema.safeParse({ ...state, release: bad }).success).toBe(false);
});

it('carries the optional committed and effective levels and accepts older servers without them', () => {
  expect(studioStateSchema.parse(state).committedLevel).toBeUndefined();
  expect(studioStateSchema.parse(state).effectiveLevel).toBeUndefined();
  for (const committed of ['auto', 'guide', 'review', 'lead'])
    for (const effective of ['auto', 'guide', 'review', 'lead']) {
      const parsed = studioStateSchema.parse({
        ...state,
        committedLevel: committed,
        effectiveLevel: effective,
      });
      expect([parsed.committedLevel, parsed.effectiveLevel]).toEqual([committed, effective]);
    }
  for (const bad of ['autopilot', '', 3, null])
    for (const field of ['committedLevel', 'effectiveLevel'])
      expect(studioStateSchema.safeParse({ ...state, [field]: bad }).success).toBe(false);
});

it('accepts only the closed diagnostic vocabulary, with no raw text slot', () => {
  const safe = {
    findings: [{ path: 'src/view.tsx', line: 12, message: 'Fix the label' }],
    total: 23,
    sentence: 'ui.snapshot.failed.problems',
  };
  expect(safeDiagnosticsSchema.parse(safe)).toEqual(safe);
  for (const field of ['output', 'stderr', 'stdout', 'detail', 'error'])
    expect(safeDiagnosticsSchema.safeParse({ ...safe, [field]: 'private' }).success).toBe(false);
  expect(safeDiagnosticsSchema.safeParse({ ...safe, sentence: 'private exception' }).success).toBe(
    false,
  );
});
