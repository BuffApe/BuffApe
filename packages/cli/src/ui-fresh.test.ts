import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FreshLooks } from './commands/ui/chat/fresh.ts';
import { freshArgs } from './commands/ui/chat/fresh-launch.ts';
import { parseFindings } from './commands/ui/chat/fresh-prompts.ts';
import { freshRoutes } from './commands/ui/chat/fresh-routes.ts';
import { recordTurnEnd } from './commands/ui/chat/recorded-turn.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { answer, CRITIQUE, fakeAgent, planningChat } from './test/fresh-fixture.ts';
import { promptText } from './test/prompt-text.ts';

const nine = JSON.stringify({ findings: Array.from({ length: 9 }, (_, i) => `Finding ${i}.`) });
let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'fresh-'));
  // The person's home is the test's own folder: no real settings are read.
  vi.stubEnv('HOME', root);
  vi.stubEnv('USERPROFILE', root);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe('the review before Save', () => {
  it('runs read-only, in a new session, with the step’s agent and model', () => {
    const args = freshArgs({ folder: root, prompt: 'p', model: 'opus', home: root }, '{}');
    expect(args).not.toContain('--resume');
    expect(
      args.slice(args.indexOf('--permission-mode'), args.indexOf('--permission-mode') + 2),
    ).toEqual(['--permission-mode', 'dontAsk']);
    const allowed = args.slice(
      args.indexOf('--allowedTools') + 1,
      args.indexOf('--disallowedTools'),
    );
    expect(allowed).toEqual(['Read', 'Glob', 'Grep']);
    const denied = args.slice(args.indexOf('--disallowedTools') + 1);
    for (const tool of ['Edit', 'Write', 'NotebookEdit', 'Bash', 'PowerShell', 'WebFetch'])
      expect(denied).toContain(tool);
    expect(args).toEqual(expect.arrayContaining(['--model', 'opus']));
  });

  it('starts after a planning turn that wrote the step’s files, and keeps at most seven findings', async () => {
    const { start, launches } = fakeAgent();
    const fresh = new FreshLooks(root, start, vi.fn());
    fresh.afterTurn(planningChat(), 1);
    expect(launches).toHaveLength(1);
    const [launch] = launches;
    expect(launch?.cwd).toBe(root);
    expect(launch?.args).not.toContain('--resume');
    expect(launch?.args).not.toContain('the-steps-own-session');
    expect(promptText(launch?.input ?? '')).toContain('plan/journeys.md');
    expect(promptText(launch?.input ?? '')).toContain('plan/brief.md');
    // The earlier steps' files are read by section, headings first, never whole.
    expect(promptText(launch?.input ?? '')).toContain(
      'read only the sections this step depends on',
    );
    expect(fresh.read('journeys').review?.state).toBe('running');
    await answer(launch, `Here you are:\n\`\`\`json\n${nine}\n\`\`\``);
    const review = fresh.read('journeys').review;
    expect(review?.state).toBe('done');
    expect(review?.findings.map((f) => f.text)).toEqual(
      Array.from({ length: 7 }, (_, i) => `Finding ${i}.`),
    );
  });

  it('does not start for a turn that wrote no step file, or a coding chat', () => {
    const { start } = fakeAgent();
    const fresh = new FreshLooks(root, start, vi.fn());
    fresh.afterTurn(planningChat('journeys', ['src/app.ts']), 1);
    fresh.afterTurn(planningChat('journeys', []), 1);
    fresh.afterTurn({ ...planningChat(), work: 'coding', change: 'C-001' }, 1);
    expect(start).not.toHaveBeenCalled();
  });

  it('is off when the setting says so', async () => {
    await mkdir(join(root, 'plan'));
    await writeFile(join(root, 'plan/agents.md'), '---\ndefault: claude\nreview: false\n---\n');
    const { start } = fakeAgent();
    new FreshLooks(root, start, vi.fn()).afterTurn(planningChat(), 1);
    expect(start).not.toHaveBeenCalled();
  });

  it('ignores a malformed answer quietly', async () => {
    const { start, launches } = fakeAgent();
    const fresh = new FreshLooks(root, start, vi.fn());
    fresh.afterTurn(planningChat('brief', ['plan/brief.md']), 1);
    await answer(launches[0], 'The brief looks fine to me.');
    expect(fresh.read('brief').review).toMatchObject({ state: 'failed', findings: [] });
    expect(parseFindings('{"findings": "one"}')).toBeUndefined();
    expect(parseFindings('{"findings": [1, "", "Ok."]}')).toEqual(['Ok.']);
  });

  it('reads once more when the step changes while its review runs, never twice at once', async () => {
    const { start, launches } = fakeAgent();
    const fresh = new FreshLooks(root, start, vi.fn());
    fresh.afterTurn(planningChat(), 1);
    fresh.afterTurn(planningChat(), 1);
    expect(launches).toHaveLength(1);
    await answer(launches[0], nine);
    expect(launches).toHaveLength(2);
  });

  it('starts from the end of a finished turn only', () => {
    const afterTurn = vi.fn();
    const run = (stopped: boolean) =>
      ({
        chat: planningChat(),
        launched: true,
        startedAt: Date.now(),
        firstMessage: 1,
        stopped,
        fresh: { afterTurn },
      }) as unknown as Active;
    recordTurnEnd(run(false), true);
    recordTurnEnd(run(true), false);
    expect(afterTurn).not.toHaveBeenCalled();
    recordTurnEnd(run(false), false);
    expect(afterTurn).toHaveBeenCalledTimes(1);
  });
});

describe('Take and Leave, and the setting', () => {
  const request = (params: Record<string, string>, body: unknown = {}) =>
    ({ params, body: async () => body }) as unknown as UiRequest;

  it('records a taken and a left finding, and turns the review off in plan/agents.md', async () => {
    const { start, launches } = fakeAgent();
    const fresh = new FreshLooks(root, start, vi.fn());
    fresh.afterTurn(planningChat(), 1);
    await answer(launches[0], '{"findings": ["Add a failure path.", "Name the owner."]}');
    const [read, take, setting] = freshRoutes(fresh, root);
    const reply = (await read?.handle(request({ step: 'journeys' }))) as {
      body: { review: { findings: { id: string }[] } };
    };
    const [first, second] = reply.body.review.findings;
    for (const [id, choice] of [
      [first?.id, 'take'],
      [second?.id, 'leave'],
    ])
      expect(
        await take?.handle(request({ step: 'journeys' }, { id, answer: choice })),
      ).toMatchObject({
        status: 200,
      });
    expect(fresh.read('journeys').review?.findings.map((f) => f.answer)).toEqual(['taken', 'left']);
    expect((await read?.handle(request({ step: 'nope' })))?.status).toBe(400);
    await setting?.handle(request({}, { on: false }));
    expect(await readFile(join(root, 'plan/agents.md'), 'utf8')).toContain('review: false');
    await setting?.handle(request({}, { on: true }));
    expect(await readFile(join(root, 'plan/agents.md'), 'utf8')).not.toContain('review');
  });
});

describe('the critique as its own turn', () => {
  const source = () => ({ change: 'C-001', checkout: root });

  it('runs once at a time and writes design/critique.md from its answer', async () => {
    const { start, launches } = fakeAgent();
    const fresh = new FreshLooks(root, start, vi.fn());
    expect(fresh.afterSnapshot(source(), 'prototype/snapshots/abc1234')).toBe(true);
    expect(fresh.afterSnapshot(source(), 'prototype/snapshots/abc1234')).toBe(false);
    expect(launches).toHaveLength(1);
    expect(launches[0]?.args).toContain('dontAsk');
    expect(launches[0]?.args).not.toContain('--resume');
    expect(promptText(launches[0]?.input ?? '')).toContain('ape-critique');
    expect(fresh.read('prototype').critique).toMatchObject({ state: 'running', change: 'C-001' });
    await answer(launches[0], `\`\`\`markdown\n${CRITIQUE}\n\`\`\``);
    expect(await readFile(join(root, 'design/critique.md'), 'utf8')).toBe(`${CRITIQUE}\n`);
    expect(fresh.read('prototype').critique).toMatchObject({
      state: 'done',
      file: 'design/critique.md',
    });
  });

  const prototypeChat = (): Chat => ({
    ...planningChat('prototype', []),
    work: 'design',
  });
  async function report(commit: string, extra: Record<string, unknown> = {}) {
    await mkdir(join(root, 'prototype/snapshots', commit), { recursive: true });
    await writeFile(
      join(root, 'prototype/snapshots', commit, 'report.json'),
      JSON.stringify({
        commit,
        createdAt: new Date().toISOString(),
        themes: [],
        locales: [],
        scenes: [],
        problems: [],
        ...extra,
      }),
    );
  }
  const settle = () => new Promise((done) => setTimeout(done, 30));

  it('starts once after a Prototype turn whose own full snapshot passed, never twice for it', async () => {
    const { start, launches } = fakeAgent();
    const fresh = new FreshLooks(root, start, vi.fn());
    await report('abc1234');
    fresh.afterTurn(prototypeChat(), 1, Date.now() - 60_000);
    await settle();
    expect(launches).toHaveLength(1);
    expect(promptText(launches[0]?.input ?? '')).toContain('prototype/snapshots/abc1234');
    await answer(launches[0], CRITIQUE);
    expect(fresh.read('prototype').critique).toMatchObject({
      state: 'done',
      report: 'prototype/snapshots/abc1234',
    });
    fresh.afterTurn(prototypeChat(), 1, Date.now() - 60_000);
    await settle();
    expect(fresh.afterSnapshot({ checkout: root }, 'prototype/snapshots/abc1234')).toBe(false);
    expect(launches).toHaveLength(1);
  });

  it.each([
    ['one scene', { scene: 'home' }],
    ['failing', { problems: [{ scene: 'home', check: 'contrast' }] }],
  ])('starts none after a Prototype turn whose newest report is %s', async (_name, extra) => {
    const { start } = fakeAgent();
    const fresh = new FreshLooks(root, start, vi.fn());
    await report('def5678', extra);
    fresh.afterTurn(prototypeChat(), 1, Date.now() - 60_000);
    fresh.afterTurn(planningChat('journeys', []), 1);
    await settle();
    expect(start).not.toHaveBeenCalled();
  });

  it('runs the critique as Codex’s own read-only turn when Codex is set for validation', async () => {
    await mkdir(join(root, 'plan'));
    await writeFile(
      join(root, 'plan/agents.md'),
      '---\ndefault: claude\nwork:\n  validation: codex\n---\n',
    );
    const { start, launches } = fakeAgent();
    const fresh = new FreshLooks(root, start, vi.fn());
    expect(fresh.afterSnapshot(source(), 'prototype/snapshots/abc1234')).toBe(true);
    expect(launches[0]?.args.slice(0, 3)).toEqual(['exec', 'codex', 'exec']);
    expect(launches[0]?.args).toEqual(
      expect.arrayContaining(['--ephemeral', '--ignore-user-config']),
    );
    expect(launches[0]?.args).not.toContain('resume');
    expect(launches[0]?.input).toContain('ape-critique');
    await answer(launches[0], CRITIQUE);
    expect(await readFile(join(root, 'design/critique.md'), 'utf8')).toBe(`${CRITIQUE}\n`);
    expect(fresh.read('prototype').critique).toMatchObject({ state: 'done', agent: 'codex' });
  });

  it('leaves it to a person when validation is an agent with no read-only turn', async () => {
    await mkdir(join(root, 'plan'));
    await writeFile(
      join(root, 'plan/agents.md'),
      '---\ndefault: claude\nwork:\n  validation: opencode\n---\n',
    );
    const { start } = fakeAgent();
    expect(new FreshLooks(root, start, vi.fn()).afterSnapshot(source())).toBe(false);
    expect(start).not.toHaveBeenCalled();
  });

  it('stops its turns when the studio closes', () => {
    const { start } = fakeAgent();
    const stop = vi.fn();
    const fresh = new FreshLooks(root, start, stop);
    fresh.afterSnapshot(source());
    fresh.close();
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
