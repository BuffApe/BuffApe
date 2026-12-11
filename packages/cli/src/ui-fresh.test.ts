import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FreshLooks } from './commands/ui/chat/fresh.ts';
import { freshArgs } from './commands/ui/chat/fresh-launch.ts';
import { parseFindings, reviewPrompt } from './commands/ui/chat/fresh-prompts.ts';
import { freshRoutes } from './commands/ui/chat/fresh-routes.ts';
import { recordTurnEnd } from './commands/ui/chat/recorded-turn.ts';
import { chatRoutes } from './commands/ui/chat/routes.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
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

  it.each([
    [
      'en',
      'what is wrong and the fix',
      'Leave out anything only the person can do',
      'confirm, approve, decide, or answer an open question',
    ],
    [
      'es',
      'qué está mal y cómo arreglarlo',
      'Deja fuera lo que solo la persona puede hacer',
      'confirmar, aprobar, decidir o responder una pregunta abierta',
    ],
  ])(
    '%s: asks for one sentence to the person, leaving out what only the person can do',
    (locale, fix, leave, only) => {
      vi.stubEnv('LC_ALL', locale);
      const prompt = reviewPrompt('brief');
      for (const rule of [fix, leave, only]) expect(prompt).toContain(rule);
    },
  );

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

describe('a turn that carries a taken finding (SFX)', () => {
  const finished = (fresh: Pick<FreshLooks, 'afterTurn'>, fromFresh?: boolean) =>
    ({
      chat: planningChat(),
      launched: true,
      startedAt: Date.now(),
      firstMessage: 1,
      stopped: false,
      fresh,
      ...(fromFresh === undefined ? {} : { fromFresh }),
    }) as unknown as Active;

  it('starts no new review, so the findings not yet answered stay; a later turn reviews', async () => {
    const { start, launches } = fakeAgent();
    const fresh = new FreshLooks(root, start, vi.fn());
    fresh.afterTurn(planningChat(), 1);
    await answer(launches[0], '{"findings": ["Add a failure path.", "Name the owner."]}');
    const [first] = fresh.read('journeys').review?.findings ?? [];
    expect(fresh.answer('journeys', first?.id ?? '', 'take')).toBe(true);
    recordTurnEnd(finished(fresh, true), false);
    expect(launches).toHaveLength(1);
    expect(fresh.read('journeys').review?.findings.map((f) => f.answer)).toEqual([
      'taken',
      undefined,
    ]);
    recordTurnEnd(finished(fresh), false);
    expect(launches).toHaveLength(2);
  });

  it('keeps the send’s `fromFresh` on the running turn only', async () => {
    const { start, launches } = fakeAgent();
    const engine = new ChatEngine(root, {
      start,
      detect: async () => [{ id: 'claude', state: 'ready' }],
    });
    try {
      const chat = await engine.create({ work: 'planning', page: 'journeys' });
      const running = () => [...engine.active.values()].find((run) => run.chat.id === chat.id);
      await engine.send(chat.id, 'Fix it.', [], false, { fromFresh: true });
      expect(running()?.fromFresh).toBe(true);
      launches.at(-1)?.child.emit('close', 1);
      await vi.waitFor(() => expect(running()).toBeUndefined());
      await engine.send(chat.id, 'And this.', [], false, { fromFresh: false });
      expect(running()?.fromFresh).toBe(false);
    } finally {
      for (const launch of launches) launch.child.emit('close', 1);
      await engine.shutdown();
    }
  });

  it('carries the send body’s `fresh` to the running turn, and refuses one that is not a boolean', async () => {
    const send = vi.fn(async () => true);
    const routes = chatRoutes({ send } as unknown as ChatEngine);
    const route = routes.find((entry) => entry.path === '/api/chats/:id/send');
    const post = (body: unknown) =>
      route?.handle({
        params: { id: 'chat-1' },
        req: {},
        body: async () => body,
      } as unknown as UiRequest);
    expect(await post({ text: 'Fix it.', fresh: true })).toMatchObject({ status: 202 });
    expect(send).toHaveBeenLastCalledWith(
      'chat-1',
      'Fix it.',
      undefined,
      false,
      expect.objectContaining({ fromFresh: true }),
    );
    expect(await post({ text: 'Fix it.' })).toMatchObject({ status: 202 });
    expect((send.mock.lastCall as unknown[] | undefined)?.[4]).not.toHaveProperty(
      'fromFresh',
      true,
    );
    expect(await post({ text: 'Fix it.', fresh: 'yes' })).toMatchObject({ status: 400 });
    expect(send).toHaveBeenCalledTimes(2);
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

describe('Fix several at once, and Look again (S1T)', () => {
  const request = (params: Record<string, string>, body: unknown = {}) =>
    ({ params, body: async () => body }) as unknown as UiRequest;
  const studioChats = (chats: Chat[], held: string[] = []) => ({
    all: () => chats,
    active: new Map(held.map((id) => [id, { chat: { id } }])),
  });
  const route = (fresh: FreshLooks, path: string, chats = studioChats([planningChat()])) =>
    freshRoutes(fresh, root, chats).find((entry) => entry.path === path);
  const reviewed = async (findings: string[]) => {
    const { start, launches } = fakeAgent();
    const fresh = new FreshLooks(root, start, vi.fn());
    fresh.afterTurn(planningChat(), 1);
    await answer(launches[0], JSON.stringify({ findings }));
    const ids = fresh.read('journeys').review?.findings.map((f) => f.id) ?? [];
    return { fresh, launches, ids };
  };
  const answers = () => fresh.read('journeys').review?.findings.map((f) => f.answer);
  let fresh: FreshLooks;

  it('takes or leaves several findings in one request, as a builder from the page', async () => {
    const found = await reviewed(['Add a failure path.', 'Name the owner.', 'Say the hours.']);
    fresh = found.fresh;
    const post = route(fresh, '/api/fresh/:step/answers');
    expect(post).toMatchObject({ method: 'POST', right: 'build', origin: true });
    const [a, b, c] = found.ids;
    expect(
      await post?.handle(request({ step: 'journeys' }, { ids: [a, b], answer: 'take' })),
    ).toEqual({ status: 200, body: { ok: true } });
    expect(answers()).toEqual(['taken', 'taken', undefined]);
    expect(
      await post?.handle(request({ step: 'journeys' }, { ids: [c], answer: 'leave' })),
    ).toMatchObject({ status: 200 });
    expect(answers()).toEqual(['taken', 'taken', 'left']);
  });

  it('answers none when one id is unknown, and refuses too many, none or another step', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const found = await reviewed(['Add a failure path.', 'Name the owner.']);
    fresh = found.fresh;
    const post = route(fresh, '/api/fresh/:step/answers');
    const [a, b] = found.ids;
    const send = (step: string, body: unknown) => post?.handle(request({ step }, body));
    // A queued Fix that lands after a newer review replaced the list says so, not "Chat not found".
    const replaced = {
      status: 404,
      body: { error: 'These suggestions were replaced by a newer look at this step.' },
    };
    expect(await send('journeys', { ids: [a, 'not-a-finding'], answer: 'take' })).toEqual(replaced);
    expect(
      await route(fresh, '/api/fresh/:step/answer')?.handle(
        request({ step: 'journeys' }, { id: 'not-a-finding', answer: 'take' }),
      ),
    ).toEqual(replaced);
    vi.stubEnv('LC_ALL', 'es');
    expect(await send('journeys', { ids: ['not-a-finding'], answer: 'leave' })).toEqual({
      status: 404,
      body: { error: 'Una revisión más reciente de este paso reemplazó estas sugerencias.' },
    });
    vi.stubEnv('LC_ALL', 'en');
    expect(await send('brief', { ids: [a], answer: 'take' })).toMatchObject({ status: 404 });
    const eight = Array.from({ length: 8 }, (_, i) => `f${i}`);
    expect(await send('journeys', { ids: eight, answer: 'take' })).toMatchObject({ status: 400 });
    expect(await send('journeys', { ids: [], answer: 'take' })).toMatchObject({ status: 400 });
    expect(await send('journeys', { ids: [a], answer: 'fix' })).toMatchObject({ status: 400 });
    expect(await send('prototype', { ids: [a], answer: 'take' })).toMatchObject({ status: 400 });
    expect(answers()).toEqual([undefined, undefined]);
    // The single-finding route stays as it was.
    const one = route(fresh, '/api/fresh/:step/answer');
    expect(
      await one?.handle(request({ step: 'journeys' }, { id: b, answer: 'leave' })),
    ).toMatchObject({ status: 200 });
    expect(answers()).toEqual([undefined, 'left']);
  });

  it('looks again on demand with the step’s model, and queues behind a review that runs', async () => {
    const { start, launches } = fakeAgent();
    fresh = new FreshLooks(root, start, vi.fn());
    const again = route(fresh, '/api/fresh/:step/again');
    expect(again).toMatchObject({ method: 'POST', right: 'build', origin: true });
    expect(await again?.handle(request({ step: 'journeys' }))).toEqual({
      status: 202,
      body: { ok: true },
    });
    expect(launches).toHaveLength(1);
    expect(launches[0]?.args).toEqual(expect.arrayContaining(['--model', 'opus']));
    expect(fresh.read('journeys').review?.state).toBe('running');
    expect(await again?.handle(request({ step: 'journeys' }))).toMatchObject({ status: 202 });
    expect(launches).toHaveLength(1);
    await answer(launches[0], '{"findings": ["Name the owner."]}');
    expect(launches).toHaveLength(2);
    await answer(launches[1], '{"findings": []}');
  });

  it('starts no review of a step whose chat a finished turn would not review, or while closing', async () => {
    vi.stubEnv('LC_ALL', 'en');
    const { start, launches } = fakeAgent();
    fresh = new FreshLooks(root, start, vi.fn());
    const later = new Date(Date.now() + 60_000).toISOString();
    const codex: Chat = {
      ...planningChat(),
      id: 'chat-2',
      agent: 'codex',
      messages: [{ from: 'you', text: 'Go on.', at: later }],
    };
    for (const chats of [
      studioChats([]),
      studioChats([planningChat(), codex]),
      studioChats([{ ...planningChat(), title: 'Notes' }]),
    ]) {
      const refused = await route(fresh, '/api/fresh/:step/again', chats)?.handle(
        request({ step: 'journeys' }),
      );
      expect(refused).toMatchObject({ status: 409 });
    }
    expect(launches).toHaveLength(0);
    fresh.close();
    expect(
      await route(fresh, '/api/fresh/:step/again')?.handle(request({ step: 'journeys' })),
    ).toEqual({ status: 409, body: { error: 'The studio is closing.' } });
    expect(launches).toHaveLength(0);
  });

  it('is refused while the step’s chat runs, when the review is off, and for the prototype', async () => {
    const { start, launches } = fakeAgent();
    fresh = new FreshLooks(root, start, vi.fn());
    const running = { ...planningChat(), state: 'running' as const };
    for (const chats of [studioChats([running]), studioChats([planningChat()], ['chat-1'])])
      expect(
        await route(fresh, '/api/fresh/:step/again', chats)?.handle(request({ step: 'journeys' })),
      ).toMatchObject({ status: 409 });
    // Another step's running chat is not this step's.
    const plan = { ...running, id: 'chat-2', page: 'plan', title: 'plan' };
    const again = route(fresh, '/api/fresh/:step/again', studioChats([plan, planningChat()]));
    expect(await again?.handle(request({ step: 'prototype' }))).toMatchObject({ status: 400 });
    expect(launches).toHaveLength(0);
    await mkdir(join(root, 'plan'));
    await writeFile(join(root, 'plan/agents.md'), '---\ndefault: claude\nreview: false\n---\n');
    expect(await again?.handle(request({ step: 'journeys' }))).toMatchObject({ status: 409 });
    expect(launches).toHaveLength(0);
    await writeFile(join(root, 'plan/agents.md'), '---\ndefault: claude\n---\n');
    expect(await again?.handle(request({ step: 'journeys' }))).toMatchObject({ status: 202 });
    expect(launches).toHaveLength(1);
    await answer(launches[0], '{"findings": []}');
    // Without the studio's chats there is no Look again route.
    expect(freshRoutes(fresh, root).some((entry) => entry.path.endsWith('/again'))).toBe(false);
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
