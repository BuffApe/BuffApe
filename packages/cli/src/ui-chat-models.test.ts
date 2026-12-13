import { type ChildProcess, execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import type { AgentsFile, Chat, FoundAgent } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { agentName } from './commands/agent-names.ts';
import { writeAgentsFile } from './commands/agents-file.ts';
import { CODEX_TURN_SHELL } from './commands/ui/chat/codex-overrides.ts';
import { codexFilesystem, codexTrust } from './commands/ui/chat/codex-permissions.ts';
import { claudeAdapter } from './commands/ui/chat/parse-claude.ts';
import { codexAdapter } from './commands/ui/chat/parse-codex.ts';
import { claudeDenied, claudeLinked, claudeRules } from './commands/ui/chat/permissions.ts';
import { buildArgs } from './commands/ui/chat/prompt.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import { turnArgs } from './commands/ui/chat/turn-input.ts';
import { en } from './commands/ui/chat/turn-overrides.en.ts';
import { es } from './commands/ui/chat/turn-overrides.es.ts';
import { isOverrideArgument, turnOverrides } from './commands/ui/chat/turn-overrides.ts';
import type { Active } from './commands/ui/chat/turn-state.ts';
import type { Start } from './commands/ui/runner.ts';
import { whoResult } from './commands/who.ts';
import { initFixtureGit } from './test/fixture-git.ts';

const sandbox = resolve('.ape/m14a-chat-tests');
beforeAll(async () => {
  await mkdir(sandbox, { recursive: true });
  initFixtureGit(sandbox);
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});

const mainModel: AgentsFile = {
  default: 'claude',
  work: { design: 'codex' },
  level: 'guide',
  model: { design: 'gpt-6.1-sol' },
  effort: { design: 'high' },
};
const workingModel: AgentsFile = {
  default: 'claude',
  work: { design: 'claude' },
  level: 'guide',
  model: { design: 'branch-model' },
  effort: { design: 'low' },
};
const readyModels: FoundAgent[] = [
  { id: 'claude', state: 'ready' },
  { id: 'codex', state: 'ready' },
];
const modelCases = [
  {
    name: 'branch reassigns the work',
    main: mainModel,
    working: workingModel,
    found: readyModels,
    agent: 'claude',
    model: 'auto',
    owner: 'codex',
  },
  {
    name: 'main uses its default assignment',
    main: { ...mainModel, default: 'codex', work: {} },
    working: workingModel,
    found: readyModels,
    agent: 'claude',
    model: 'auto',
    owner: 'codex',
  },
  {
    name: 'main and working copy agree',
    main: mainModel,
    working: { ...workingModel, work: { design: 'codex' } },
    found: readyModels,
    agent: 'codex',
    model: 'gpt-6.1-sol',
    owner: undefined,
  },
  {
    name: 'asked agent is unavailable',
    main: mainModel,
    working: { ...workingModel, work: { design: 'codex' } },
    found: [
      { id: 'claude', state: 'ready' },
      { id: 'codex', state: 'missing' },
    ],
    agent: 'claude',
    model: 'auto',
    owner: 'codex',
  },
  {
    name: "takeover returns to main's agent",
    main: mainModel,
    working: { ...workingModel, default: 'codex' },
    found: [
      { id: 'claude', state: 'missing' },
      { id: 'codex', state: 'ready' },
    ],
    agent: 'codex',
    model: 'gpt-6.1-sol',
    owner: undefined,
  },
  {
    name: 'main file is missing',
    main: 'missing',
    working: workingModel,
    found: readyModels,
    agent: 'claude',
    model: 'auto',
    owner: 'unknown',
  },
  {
    name: 'main file is damaged',
    main: 'damaged',
    working: workingModel,
    found: readyModels,
    agent: 'claude',
    model: 'auto',
    owner: 'unknown',
  },
] satisfies Array<{
  name: string;
  main: AgentsFile | 'missing' | 'damaged';
  working: AgentsFile;
  found: FoundAgent[];
  agent: 'claude' | 'codex';
  model: string;
  owner: 'codex' | 'unknown' | undefined;
}>;

const noModelCases = modelCases
  .filter((scenario) =>
    [
      'branch reassigns the work',
      'asked agent is unavailable',
      'main file is missing',
      'main file is damaged',
    ].includes(scenario.name),
  )
  .flatMap((scenario) =>
    [undefined, 'auto'].map((value) => ({
      ...scenario,
      name: `no chosen model (${value ?? 'absent'}): ${scenario.name}`,
      main:
        typeof scenario.main === 'string'
          ? scenario.main
          : { ...scenario.main, model: value ? { design: value } : undefined },
      working: { ...scenario.working, model: value ? { design: value } : undefined },
      model: 'auto',
      owner: undefined,
    })),
  );

async function branchEngine(
  main: AgentsFile | 'missing' | 'damaged',
  working: AgentsFile,
  found: FoundAgent[],
) {
  const root = await mkdtemp(join(sandbox, 'model-owner-'));
  await mkdir(join(root, 'plan'));
  if (main === 'damaged')
    await writeFile(join(root, 'plan/agents.md'), '---\ndefault: claude\nlevel: damaged\n---\n');
  else if (main !== 'missing') await writeAgentsFile(root, main);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, stdio: 'pipe', windowsHide: true });
  for (const args of [
    ['init', '-qb', 'main'],
    ['config', 'user.email', 'person@example.test'],
    ['config', 'user.name', 'Person'],
    ['config', 'core.hooksPath', '.no-hooks'],
    ['add', '.'],
    ['commit', '--allow-empty', '-qm', 'main settings'],
    ['switch', '-qc', 'change/model-owner'],
  ])
    git(...args);
  await writeAgentsFile(root, working);
  git('add', '.');
  git('commit', '--allow-empty', '-qm', 'branch settings');
  const children: ChildProcess[] = [];
  const start = vi.fn<Start>(() => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      exitCode: null,
      kill: vi.fn(),
    }) as unknown as ChildProcess;
    children.push(child);
    return child;
  });
  return {
    root,
    children,
    start,
    engine: new ChatEngine(root, { start, detect: async () => found }),
  };
}

it.each(
  [...modelCases, ...noModelCases].flatMap((scenario) =>
    ['en', 'es'].map((locale) => ({ ...scenario, locale })),
  ),
)(
  "$locale: $name binds fresh and resumed turns and who to main's model owner",
  async (scenario) => {
    vi.stubEnv('LC_ALL', scenario.locale);
    const f = await branchEngine(scenario.main, scenario.working, scenario.found);
    const note =
      scenario.owner === 'unknown'
        ? scenario.locale === 'en'
          ? `Saved model settings are unavailable, so ${agentName(scenario.agent)} used its own default model.`
          : `La configuración guardada del modelo no está disponible, por eso ${agentName(scenario.agent)} usó su propio modelo predeterminado.`
        : scenario.owner
          ? scenario.locale === 'en'
            ? `The model you chose belongs to Codex, so ${agentName(scenario.agent)} used its own default.`
            : `El modelo que elegiste corresponde a Codex, por eso ${agentName(scenario.agent)} usó su propio valor predeterminado.`
          : undefined;
    try {
      const chat = await f.engine.create({ work: 'design', page: 'brand' });
      const expected = {
        agent: scenario.agent,
        model: scenario.model,
        effort: typeof scenario.main === 'string' ? 'auto' : 'high',
      };
      for (const session of [undefined, 'session-1']) {
        const current = f.engine.get(chat.id) ?? chat;
        current.session = session;
        const before = current.messages.length;
        f.engine.store.saveRetry(current);
        await f.engine.send(chat.id, 'Continue');
        const args = f.start.mock.calls.at(-1)?.[0].args ?? [];
        expect(args.slice(0, 2)).toEqual(['exec', scenario.agent]);
        if (scenario.model === 'auto') {
          expect(args).not.toContain('--model');
          expect(args).not.toContain('-m');
          expect(args).not.toContain('gpt-6.1-sol');
        } else
          expect(args.slice(args.indexOf('-m'), args.indexOf('-m') + 2)).toEqual([
            '-m',
            'gpt-6.1-sol',
          ]);
        expect(args).not.toContain('branch-model');
        if (expected.effort === 'high')
          expect(args).toContain(
            scenario.agent === 'claude' ? 'high' : 'model_reasoning_effort="high"',
          );
        else {
          expect(args).not.toContain('--effort');
          expect(args.some((arg) => arg.startsWith('model_reasoning_effort='))).toBe(false);
        }
        if (session) expect(args).toContain(session);
        if (note) expect(f.engine.get(chat.id)?.messages.map((m) => m.text)).toContain(note);
        else {
          const asked = scenario.working.work.design ?? scenario.working.default;
          const system = f.engine
            .get(chat.id)
            ?.messages.slice(before)
            .filter((m) => m.from === 'system')
            .map((m) => m.text);
          expect(system).toEqual(
            asked === scenario.agent
              ? []
              : [
                  scenario.locale === 'en'
                    ? `${agentName(scenario.agent)} took over from ${agentName(asked)}.`
                    : `${agentName(scenario.agent)} reemplazó a ${agentName(asked)}.`,
                ],
          );
        }
        f.children.at(-1)?.emit('close', 1);
        await vi.waitFor(() => expect(f.engine.get(chat.id)?.state).toBe('failed'));
      }
      const choice = (await whoResult('design', f.root, async () => scenario.found)).choices.design;
      expect(choice).toMatchObject(expected);
      expect(choice?.notice).toBe(note);
    } finally {
      for (const child of f.children) child.emit('close', 1);
      await f.engine.shutdown();
    }
  },
  30_000,
);

it.each(['en', 'es'])('%s names unsupported overrides, separately and together', (locale) => {
  vi.stubEnv('LC_ALL', locale);
  const catalog = locale === 'en' ? en : es;
  for (const agent of ['opencode', 'antigravity', 'vibe', 'muse', 'grok'] as const) {
    expect(turnOverrides(agent, { model: 'model-1' })).toEqual({
      args: [],
      notice: catalog['overrides.model'],
    });
    expect(turnOverrides(agent, { effort: 'high' })).toEqual({
      args: [],
      notice: catalog['overrides.effort'],
    });
    expect(turnOverrides(agent, { model: 'model-1', effort: 'high' })).toEqual({
      args: [],
      notice: catalog['overrides.both'],
    });
    expect(turnOverrides(agent, { model: 'auto', effort: 'auto' })).toEqual({
      args: [],
      notice: '',
    });
  }
  expect(Object.keys(en)).toEqual(Object.keys(es));
});

it.each([
  ['codex', 'claude-sonnet-5-5', 'auto'],
  ['codex', 'opusplan', 'auto'],
  ['claude', 'opusplan', 'opusplan'],
  ['claude', 'gpt-6.1-sol', 'auto'],
  ['opencode', 'custom-model', 'auto'],
  ['codex', 'gpt-6.1-sol', 'gpt-6.1-sol'],
] as const)(
  'who and studio launch resolve %s with a committed model of %s to %s',
  async (agent, model, expected) => {
    const settings: AgentsFile = {
      ...mainModel,
      work: { design: agent },
      model: { design: model },
    };
    const found: FoundAgent[] = [{ id: agent, state: 'ready', version: '2.2.0' }];
    const f = await branchEngine(settings, settings, found);
    try {
      const chat = await f.engine.create({ work: 'design', page: 'brand' });
      await f.engine.send(chat.id, 'Continue');
      const args = f.start.mock.calls.at(-1)?.[0].args ?? [];
      expect(args.slice(0, 2)).toEqual(['exec', agent]);
      const flag = args.findIndex((arg) => arg === '-m' || arg === '--model');
      const passed = flag === -1 ? 'auto' : args[flag + 1];
      const who = await whoResult('design', f.root, async () => found);
      expect(who.choices.design).toMatchObject({ agent, model: passed });
      expect(passed).toBe(expected);
      if (expected === 'auto') {
        expect(who.choices.design?.notice).toBeTruthy();
        expect(f.engine.get(chat.id)?.messages).toContainEqual(
          expect.objectContaining({ from: 'system', text: who.choices.design?.notice }),
        );
      }
    } finally {
      for (const child of f.children) child.emit('close', 1);
      await f.engine.shutdown();
    }
  },
  120_000,
);

it.each(['claude', 'codex'] as const)('%s passes overrides on new and resumed turns', (agent) => {
  for (const session of [undefined, 'session-1']) {
    const options = {
      work: 'design' as const,
      folder: sandbox,
      session,
      model: 'model-1',
      effort: 'high' as const,
    };
    const args = buildArgs(agent, options);
    const modelFlag = agent === 'claude' ? '--model' : '-m';
    expect(args.slice(args.indexOf(modelFlag), args.indexOf(modelFlag) + 2)).toEqual([
      modelFlag,
      'model-1',
    ]);
    const effort =
      agent === 'claude' ? ['--effort', 'high'] : ['-c', 'model_reasoning_effort="high"'];
    expect(args.join('\n')).toContain(effort.join('\n'));
    if (session) expect(args).toContain(session);
  }
});

it.each(['claude', 'codex'] as const)(
  '%s Auto leaves the exact start and resume arguments unchanged',
  (agent) => {
    for (const session of [undefined, 'session-1']) {
      const linked = claudeLinked(sandbox);
      const expected =
        agent === 'claude'
          ? [
              '-p',
              '--output-format',
              'stream-json',
              '--verbose',
              '--strict-mcp-config',
              '--permission-mode',
              'acceptEdits',
              ...(session ? ['--resume', session] : []),
              '--allowedTools',
              ...claudeRules('design', sandbox),
              ...linked.allowed,
              '--disallowedTools',
              ...claudeDenied('design'),
              ...linked.denied,
              '--input-format',
              'stream-json',
            ]
          : [
              'exec',
              '--ignore-rules',
              '-c',
              codexTrust(sandbox),
              ...codexFilesystem('design', sandbox).flatMap((value) => ['-c', value]),
              ...(process.platform === 'win32'
                ? [
                    '-c',
                    'permissions.ape.filesystem.glob_scan_max_depth=16384',
                    '-c',
                    'allow_login_shell=false',
                  ]
                : []),
              '-c',
              CODEX_TURN_SHELL,
              '-c',
              'approval_policy="never"',
              '-c',
              'mcp_servers.ape.enabled=false',
              ...(session ? ['resume'] : []),
              '--json',
              ...(session ? [session] : []),
              '-',
            ];
      expect(
        buildArgs(agent, {
          work: 'design',
          folder: sandbox,
          session,
          model: 'auto',
          effort: 'auto',
        }),
      ).toEqual(expected);
    }
  },
);

function modelRun(agent: 'claude' | 'codex', ready: boolean, model = 'gpt-6.1-sol'): Active {
  return {
    chat: { work: 'design', agent, messages: [] } as unknown as Chat,
    tree: sandbox,
    contained: false,
    stopped: false,
    fallback: agent === 'claude' && ready,
    images: [],
    settings: {
      default: 'claude',
      work: { design: 'codex' },
      level: 'guide',
      model: { design: model },
      effort: { design: 'high' },
      modelAgent: { design: 'codex' },
    },
    found: [
      { id: 'claude', state: 'ready' },
      { id: 'codex', state: ready ? 'ready' : 'missing' },
    ],
  };
}

it.each(['en', 'es'])(
  'refuses max on older Codex before new and resumed turns (%s)',
  async (locale) => {
    const settings = { ...mainModel, effort: { design: 'max' as const } };
    const f = await branchEngine(settings, workingModel, [
      { id: 'codex', state: 'ready', version: '0.166.0' },
    ]);
    vi.stubEnv('LC_ALL', locale);
    try {
      // Keep a branch-only assignment from changing which adapter this test exercises.
      await writeAgentsFile(f.root, settings);
      const chat = await f.engine.create({ work: 'design', page: 'brand' });
      for (const session of [undefined, 'session-1']) {
        const current = f.engine.get(chat.id) as Chat;
        current.session = session;
        f.engine.store.saveRetry(current);
        await f.engine.send(chat.id, 'Continue');
        expect(f.start).not.toHaveBeenCalled();
        expect(f.engine.get(chat.id)?.state).toBe('failed');
        expect(f.engine.get(chat.id)?.messages.at(-1)?.text).toBe(
          locale === 'en'
            ? 'This Codex is older than 0.167 and may refuse effort max: update Codex or choose another effort'
            : 'Este Codex es anterior a 0.167 y puede rechazar el esfuerzo max: actualiza Codex o elige otro esfuerzo',
        );
      }
    } finally {
      for (const child of f.children) child.emit('close', 1);
      await f.engine.shutdown();
    }
  },
);

it('does not refuse other efforts, other agents, or Codex versions outside the reported range', () => {
  for (const effort of [undefined, 'auto', 'low', 'medium', 'high', 'xhigh', 'max'] as const) {
    for (const version of ['0.166.0', '0.167.0', '0.168.0', '1.0.0', undefined]) {
      for (const agent of ['codex', 'claude'] as const) {
        if (effort === 'max' && version === '0.166.0' && agent === 'codex') continue;
        if (effort === 'max' && version === undefined && agent === 'codex') continue;
        const run = modelRun(agent, true);
        if (run.settings) run.settings.effort = effort ? { design: effort } : undefined;
        run.found = [{ id: agent, state: 'ready', version }];
        const args = turnArgs(run, sandbox, agent === 'codex' ? codexAdapter() : claudeAdapter());
        if (effort && effort !== 'auto')
          expect(args).toContain(agent === 'codex' ? `model_reasoning_effort="${effort}"` : effort);
        else expect(args.join(' ')).not.toContain('model_reasoning_effort');
        expect(run.chat.messages.map((m) => m.text).join(' ')).not.toContain('older than 0.167');
      }
    }
  }
});

it.each(['en', 'es'])('%s explains both unavailable and signed-out model takeovers', (locale) => {
  vi.stubEnv('LC_ALL', locale);
  for (const ready of [false, true]) {
    const run = modelRun('claude', ready);
    const args = turnArgs(run, sandbox, claudeAdapter());
    expect(args).not.toContain('--model');
    expect(args).not.toContain('gpt-6.1-sol');
    expect(args.slice(args.indexOf('--effort'), args.indexOf('--effort') + 2)).toEqual([
      '--effort',
      'high',
    ]);
    expect(run.chat.messages.map((m) => m.text)).toEqual([
      locale === 'en'
        ? 'The model you chose belongs to Codex, so Claude Code used its own default.'
        : 'El modelo que elegiste corresponde a Codex, por eso Claude Code usó su propio valor predeterminado.',
    ]);
    for (const session of [undefined, 'session-1']) {
      const automatic = modelRun('claude', ready, 'auto');
      automatic.chat.session = session;
      turnArgs(automatic, sandbox, claudeAdapter());
      expect(automatic.chat.messages).toEqual([]);
    }
  }
});

it('passes a fixed model when the asked agent still runs the turn', () => {
  const run = modelRun('codex', true);
  const args = turnArgs(run, sandbox, codexAdapter());
  expect(args.slice(args.indexOf('-m'), args.indexOf('-m') + 2)).toEqual(['-m', 'gpt-6.1-sol']);
  expect(args).toContain('model_reasoning_effort="high"');
  expect(run.chat.messages).toEqual([]);
});

it.each(['claude', 'codex'] as const)('%s accepts every confirmed fixed effort', (agent) => {
  for (const effort of ['low', 'medium', 'high', 'xhigh', 'max'] as const) {
    const args = buildArgs(agent, { work: 'design', folder: sandbox, effort });
    expect(args).toContain(agent === 'claude' ? effort : `model_reasoning_effort="${effort}"`);
  }
});

it('limits Windows shim override values to the same schemas', () => {
  expect(isOverrideArgument('--model', 'vendor/model-1.2:fast')).toBe(true);
  expect(isOverrideArgument('-m', 'vendor/model-1.2:fast')).toBe(true);
  expect(isOverrideArgument('-c', 'model_reasoning_effort="high"')).toBe(true);
  for (const value of [
    'model_reasoning_effort="auto"',
    'model_reasoning_effort="unknown"',
    'model_reasoning_effort="high"&pwd',
    'other="high"',
  ])
    expect(isOverrideArgument('-c', value)).toBe(false);
  expect(isOverrideArgument('--model', 'bad&command')).toBe(false);
  expect(isOverrideArgument(undefined, 'vendor/model')).toBe(false);
});

it.each(['two words', '--resume', 'a;pwd', 'a'.repeat(81)])(
  'rejects an unvalidated model %j',
  (model) => {
    expect(() => buildArgs('claude', { work: 'design', model })).toThrow();
    expect(() => buildArgs('codex', { work: 'design', folder: sandbox, model })).toThrow();
  },
);

it.each(['claude', 'codex', 'opencode'] as const)(
  '%s reads work overrides at each turn, including a resume',
  async (agent) => {
    const root = await mkdtemp(join(sandbox, 'product-'));
    await writeAgentsFile(root, {
      default: agent,
      work: {},
      level: 'guide',
      model: { design: 'model-1' },
      effort: { design: 'high' },
    });
    for (const args of [
      ['init', '-qb', 'main'],
      ['config', 'user.email', 'person@example.test'],
      ['config', 'user.name', 'Person'],
      ['config', 'core.hooksPath', '.no-hooks'],
      ['add', 'plan/agents.md'],
      ['commit', '-qm', 'person chooses overrides'],
    ])
      execFileSync('git', args, { cwd: root, stdio: 'pipe', windowsHide: true });
    const children: ChildProcess[] = [];
    const start = vi.fn<Start>(() => {
      const child = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(),
        stdout: new PassThrough(),
        stderr: new PassThrough(),
        exitCode: null,
        kill: vi.fn(),
      }) as unknown as ChildProcess;
      children.push(child);
      return child;
    });
    const engine = new ChatEngine(root, {
      start,
      detect: async () => [{ id: agent, state: 'ready' }],
    });
    vi.stubEnv('LC_ALL', 'en');
    try {
      const chat = await engine.create({ work: 'design', page: 'brand' });
      for (const session of [undefined, 'session-1']) {
        const current = engine.get(chat.id) ?? chat;
        current.session = session;
        engine.store.saveRetry(current);
        await engine.send(chat.id, 'Continue');
        const args = start.mock.calls.at(-1)?.[0].args ?? [];
        if (agent === 'opencode') {
          expect(args).not.toContain('model-1');
          expect(
            engine
              .get(chat.id)
              ?.messages.some(
                (m) =>
                  m.text ===
                  'Model and effort are not supported by this agent; its defaults apply.',
              ),
          ).toBe(true);
        } else {
          expect(args).toContain('model-1');
          expect(args).toContain(agent === 'claude' ? 'high' : 'model_reasoning_effort="high"');
        }
        if (session) expect(args).toContain(session);
        children.at(-1)?.emit('close', 1);
        await vi.waitFor(() => expect(engine.get(chat.id)?.state).toBe('failed'));
      }
      expect(start).toHaveBeenCalledTimes(2);
    } finally {
      for (const child of children) child.emit('close', 1);
      await engine.shutdown();
    }
  },
  30_000,
);
