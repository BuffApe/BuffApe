import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import type { Chat } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { writeAgentsFile } from './commands/agents-file.ts';
import { OPENCODE_LIMITS } from './commands/ui/chat/opencode-config.ts';
import { claudeRules, shimPermissionArgs } from './commands/ui/chat/permissions.ts';
import { buildArgs, buildEnv, composePrompt } from './commands/ui/chat/prompt.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import { productVerification } from './commands/ui/chat/verification.ts';
import type { Start } from './commands/ui/runner.ts';
import { initFixtureGit } from './test/fixture-git.ts';

vi.mock('./commands/agents-file.ts', async (original) => ({
  ...(await original<typeof import('./commands/agents-file.ts')>()),
  effectiveLevel: () => 'guide',
}));

const sandbox = resolve('.ape/sp1-verification');
beforeAll(async () => {
  await mkdir(sandbox, { recursive: true });
  initFixtureGit(sandbox);
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});
async function product(scripts: Record<string, string> = {}) {
  const root = await mkdtemp(join(sandbox, 'product-'));
  await writeFile(join(root, 'package.json'), JSON.stringify({ scripts }));
  return root;
}
const chat = (page: Chat['page'], work: Chat['work'] = 'design') =>
  ({ page, work, messages: [], agent: 'claude' }) as unknown as Chat;
const allowed = (args: string[]) =>
  args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--disallowedTools'));

it.each(['brand', 'prototype'] as const)(
  '%s grants exact declared scripts on start and resume',
  async (page) => {
    const root = await product({
      test: 'vitest run',
      typecheck: 'tsc',
      lint: 'biome check .',
      ape: 'ape',
      undeclared: 'echo no',
    });
    const shim = shimPermissionArgs(root, root);
    for (const session of [undefined, 'session-1']) {
      const args = buildArgs('claude', { folder: root, work: 'design', page, session });
      const rules = allowed(args);
      expect(rules).toEqual([
        ...claudeRules('design', root),
        'Bash(pnpm test)',
        'PowerShell(pnpm test)',
        'Bash(pnpm typecheck)',
        'PowerShell(pnpm typecheck)',
        'Bash(pnpm lint)',
        'PowerShell(pnpm lint)',
        'Bash(pnpm ape size)',
        'PowerShell(pnpm ape size)',
      ]);
      const overlay = JSON.parse(
        buildEnv('opencode', { folder: root, work: 'design', page })?.OPENCODE_CONFIG_CONTENT ??
          '{}',
      );
      expect(overlay.permission.bash['*']).toBe('deny');
      for (const command of ['pnpm test', 'pnpm typecheck', 'pnpm lint', 'pnpm ape size']) {
        expect(overlay.permission.bash[command]).toBe('allow');
        for (const tool of ['Bash', 'PowerShell'])
          expect(shim.has(`${tool}(${command})`)).toBe(true);
      }
      for (const command of [
        'pnpm test --watch',
        'pnpm undeclared',
        'pnpm typecheck; whoami',
        'pnpm lint --fix',
        'pnpm ape size --json',
        'pnpm exec ape size',
        'pnpm run ape size',
        'pnpm ape',
        'pnpm lint && whoami',
        'pnpm ape size; whoami',
        'pnpm lint *',
        'pnpm ape size *',
      ]) {
        for (const tool of ['Bash', 'PowerShell']) {
          expect(rules).not.toContain(`${tool}(${command})`);
          expect(shim.has(`${tool}(${command})`)).toBe(false);
        }
        expect(overlay.permission.bash[command]).not.toBe('allow');
      }
    }
  },
);

const FORCE = [
  'pnpm run test --force',
  'pnpm run typecheck --force',
  'pnpm run check --force',
  'pnpm check --force',
  'pnpm test --force',
  'turbo run test --force',
];
function grants(root: string, page: Chat['page']) {
  const rules = allowed(buildArgs('claude', { folder: root, work: 'design', page }));
  const overlay = JSON.parse(
    buildEnv('opencode', { folder: root, work: 'design', page })?.OPENCODE_CONFIG_CONTENT ?? '{}',
  );
  return { rules, bash: overlay.permission.bash as Record<string, string> };
}

it.each(['brand', 'prototype'] as const)(
  '%s runs pnpm check, and the change’s own scripts, when the product declares one',
  async (page) => {
    const root = await product({
      check: 'turbo run typecheck test --affected',
      test: 'turbo run test',
      typecheck: 'turbo run typecheck',
      lint: 'biome check .',
      'check:views': 'node scripts/check.mjs',
      ape: 'ape',
    });
    await mkdir(join(root, 'plan/changes'), { recursive: true });
    await writeFile(
      join(root, 'plan/changes/C-001-first.md'),
      '---\nid: C-001\ntitle: First\nmilestone: First\ntype: design\ntouches: {}\ndoneWhen:\n  - pnpm check\n  - pnpm run check:views\n---\nFirst.',
    );
    expect(productVerification(root, chat(page)).commands).toEqual(['pnpm check']);
    const current = { ...chat(page), change: 'C-001' };
    expect(productVerification(root, current).commands).toEqual([
      'pnpm check',
      'pnpm run check:views',
    ]);
    const { rules, bash } = grants(root, page);
    const shim = shimPermissionArgs(root, root);
    for (const tool of ['Bash', 'PowerShell']) {
      expect(rules).toContain(`${tool}(pnpm check)`);
      expect(shim.has(`${tool}(pnpm check)`)).toBe(true);
    }
    expect(bash['pnpm check']).toBe('allow');
    for (const command of FORCE) {
      for (const tool of ['Bash', 'PowerShell']) {
        expect(rules).not.toContain(`${tool}(${command})`);
        expect(shim.has(`${tool}(${command})`)).toBe(false);
      }
      expect(bash[command]).not.toBe('allow');
    }
    for (const prompt of [composePrompt(chat(page), root), composePrompt(current, root)]) {
      expect(prompt).toContain('pnpm check');
      expect(prompt).toContain('A cached result is the saved result for the same files; it counts');
      expect(prompt).not.toContain('--force');
    }
    vi.stubEnv('LC_ALL', 'es');
    const es = composePrompt(chat(page), root);
    expect(es).toContain('Un resultado de la caché es el resultado guardado');
    expect(es).not.toContain('--force');
  },
);

it('runs the four checks without a check script, never a --force form, Turbo or not', async () => {
  for (const scripts of [
    { test: 'turbo run test', typecheck: 'turbo run typecheck', lint: 'turbo run lint' },
    { test: 'turbo run test --concurrency=2', typecheck: 'tsc', lint: 'biome check .' },
    { test: 'vitest run', typecheck: 'tsc', lint: 'biome check .' },
  ]) {
    const root = await product({ ...scripts, ape: 'ape' });
    expect(productVerification(root, chat('brand')).commands).toEqual([
      'pnpm test',
      'pnpm typecheck',
      'pnpm lint',
      'pnpm ape size',
    ]);
    const { rules, bash } = grants(root, 'brand');
    const shim = shimPermissionArgs(root, root);
    for (const command of FORCE) {
      expect(rules).not.toContain(`Bash(${command})`);
      expect(shim.has(`Bash(${command})`)).toBe(false);
      expect(bash[command]).not.toBe('allow');
    }
    expect(rules.join(' ')).not.toContain('pnpm check');
    const prompt = composePrompt(chat('brand'), root);
    expect(prompt).toContain('pnpm test, pnpm typecheck, pnpm lint, pnpm ape size');
    expect(prompt).not.toContain('--force');
  }
  const root = await product({ test: 'turbo run test --concurrency=2' });
  expect(productVerification(root, chat('plan', 'planning')).commands).toEqual([]);
  expect(productVerification(root, chat('brand')).commands).toEqual(['pnpm test']);
});

it.each(['brand', 'prototype'] as const)(
  '%s also grants size for an installed CLI',
  async (page) => {
    const root = await product();
    const bin = join(root, 'node_modules/@buffcore/cli/bin');
    await mkdir(bin, { recursive: true });
    await writeFile(join(bin, 'ape.mjs'), '// installed CLI fixture');
    expect(productVerification(root, chat(page)).commands).toEqual(['pnpm ape size']);
    const rules = allowed(buildArgs('claude', { folder: root, work: 'design', page }));
    const shim = shimPermissionArgs(root, root);
    for (const tool of ['Bash', 'PowerShell']) {
      expect(rules).toContain(`${tool}(pnpm ape size)`);
      expect(shim.has(`${tool}(pnpm ape size)`)).toBe(true);
    }
    expect(composePrompt(chat(page), root)).toContain('pnpm ape size');
    const config = JSON.parse(
      buildEnv('opencode', { folder: root, work: 'design', page })?.OPENCODE_CONFIG_CONTENT ?? '{}',
    );
    expect(config.permission.bash).toMatchObject({ '*': 'deny', 'pnpm ape size': 'allow' });
  },
);

it('reuses only selected doneWhen verification scripts without shell expansion or privileged commands', async () => {
  const root = await product({
    test: 'vitest run',
    'check:views': 'node scripts/check.mjs',
    'verify:ui': 'tsc',
    deploy: 'ape deploy',
    ape: 'ape',
  });
  await mkdir(join(root, 'plan/changes'), { recursive: true });
  await writeFile(
    join(root, 'plan/changes/C-001-first.md'),
    '---\nid: C-001\ntitle: First\nmilestone: First\ntype: design\ntouches: {}\ndoneWhen:\n  - pnpm run check:views\n  - pnpm verify:ui\n  - pnpm ape size\n  - pnpm lint --fix\n  - pnpm ape size --json\n  - pnpm exec ape size\n  - pnpm run ape size\n  - pnpm ape\n  - pnpm run ape\n  - node scripts/check.mjs\n  - pnpm test && whoami\n  - pnpm test:*\n  - git push\n  - pnpm ape agents run\n  - pnpm run deploy\n  - pnpm test @args\n  - pnpm run check:missing\n  - pnpm test --watch\n---\nFirst.',
  );
  const current = { ...chat('prototype'), change: 'C-001' };
  const prompt = composePrompt(current, root);
  const rules = allowed(buildArgs('claude', { ...current, folder: root }));
  const overlay = JSON.parse(
    buildEnv('opencode', { ...current, folder: root })?.OPENCODE_CONFIG_CONTENT ?? '{}',
  );
  const shim = shimPermissionArgs(root, root);
  for (const command of ['pnpm run check:views', 'pnpm verify:ui', 'pnpm ape size']) {
    expect(rules).toContain(`Bash(${command})`);
    expect(prompt).toContain(command);
    expect(shim.has(`Bash(${command})`)).toBe(true);
    expect(overlay.permission.bash[command]).toBe('allow');
    expect(overlay.permission.bash[`${command} *`]).toBeUndefined();
  }
  expect(prompt).not.toContain('whoami');
  expect(prompt).not.toContain('pnpm test:*');
  for (const command of [
    'git push',
    'pnpm ape agents run',
    'pnpm run deploy',
    'pnpm test @args',
    'node scripts/check.mjs',
    'pnpm run check:missing',
    'pnpm test --watch',
    'pnpm lint --fix',
    'pnpm ape size --json',
    'pnpm exec ape size',
    'pnpm run ape size',
    'pnpm ape',
    'pnpm run ape',
  ]) {
    expect(rules).not.toContain(`Bash(${command})`);
    expect(rules).not.toContain(`PowerShell(${command})`);
    expect(overlay.permission.bash[command]).not.toBe('allow');
    expect(shim.has(`Bash(${command})`)).toBe(false);
  }
  expect(prompt).toContain('Some declared checks are not supported here');
  expect(
    allowed(buildArgs('claude', { folder: root, work: 'design', page: 'brand' })),
  ).not.toContain('Bash(pnpm run check:views)');
});

it.each(['brand', 'prototype'] as const)(
  '%s honestly explains absent or invalid scripts',
  async (page) => {
    for (const scripts of [{}, { test: '', typecheck: 123, lint: '', ape: 123 }]) {
      const root = await product(scripts as Record<string, string>);
      const shim = shimPermissionArgs(root, root);
      const prompt = composePrompt(chat(page), root);
      expect(prompt).toContain('No product verification commands are declared');
      expect(prompt).toContain('not run');
      const rules = allowed(buildArgs('claude', { folder: root, work: 'design', page }));
      const overlay = JSON.parse(
        buildEnv('opencode', { folder: root, work: 'design', page })?.OPENCODE_CONFIG_CONTENT ??
          '{}',
      );
      for (const command of ['pnpm test', 'pnpm typecheck', 'pnpm lint', 'pnpm ape size']) {
        expect(prompt).not.toContain(command);
        for (const tool of ['Bash', 'PowerShell']) {
          expect(rules).not.toContain(`${tool}(${command})`);
          expect(shim.has(`${tool}(${command})`)).toBe(false);
        }
        expect(overlay.permission.bash[command]).not.toBe('allow');
      }
    }
  },
);

it.each(['en', 'es'])(
  'short %s instructions appear only for the two design steps',
  async (locale) => {
    vi.stubEnv('LC_ALL', locale);
    const root = await product({ test: 'vitest run', lint: 'biome check .', ape: 'ape' });
    const expected = locale === 'en' ? 'Before finishing, run' : 'Antes de terminar, ejecuta';
    for (const page of ['brand', 'prototype'] as const) {
      const prompt = composePrompt(chat(page), root);
      const line = prompt.split('\n').find((line) => line.includes(expected));
      expect(line).toBeDefined();
      expect(line?.length).toBeLessThan(400);
      expect(line).toContain('pnpm test');
      expect(line).toContain('pnpm lint');
      expect(line).toContain('pnpm ape size');
    }
    for (const other of [chat('plan'), chat('prototype', 'planning'), chat('brand', 'validation')])
      expect(composePrompt(other, root)).not.toContain(expected);
  },
);

it.each(
  (['claude', 'codex', 'opencode'] as const).flatMap((agent) =>
    (['brand', 'prototype'] as const).map((page) => [agent, page] as const),
  ),
)('%s receives verification on the actual %s turn', async (agent, page) => {
  const root = await product({
    test: 'vitest run',
    typecheck: 'tsc',
    lint: 'biome check .',
    ape: 'ape',
  });
  await writeAgentsFile(root, { default: agent, work: {}, level: 'guide' });
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  const start = vi.fn<Start>(() => child);
  const engine = new ChatEngine(root, {
    start,
    detect: async () => [{ id: agent, state: 'ready' }],
  });
  try {
    const created = await engine.create({ work: 'design', page });
    await engine.send(created.id, 'Build the prototype');
    expect(start).toHaveBeenCalledOnce();
    const prompt = (child.stdin as PassThrough).read()?.toString();
    expect(prompt).toContain('Before finishing, run');
    expect(prompt).toContain('pnpm test');
    expect(prompt).toContain('pnpm typecheck');
    expect(prompt).toContain('pnpm lint');
    expect(prompt).toContain('pnpm ape size');
    if (agent === 'claude')
      expect(allowed(start.mock.calls[0]?.[0].args ?? [])).toContain('Bash(pnpm test)');
    if (agent === 'codex')
      expect(start.mock.calls[0]?.[0].args.slice(2)).toEqual(
        buildArgs('codex', { folder: root, root, work: 'design' }),
      );
    if (agent === 'opencode') {
      const config = JSON.parse(start.mock.calls[0]?.[0].env?.OPENCODE_CONFIG_CONTENT ?? '{}');
      expect(config.permission.bash).toMatchObject({
        '*': 'deny',
        'pnpm test': 'allow',
        'pnpm typecheck': 'allow',
        'pnpm lint': 'allow',
        'pnpm ape size': 'allow',
      });
      expect(config.permission.bash['pnpm test *']).toBeUndefined();
      // A level that asks the person: on Autopilot or with Skip planning makes no commit, denied too.
      const other = buildEnv('opencode', {
        folder: root,
        page: 'plan',
        work: 'planning',
        contained: true,
        level: 'guide',
      });
      expect(JSON.parse(other?.OPENCODE_CONFIG_CONTENT ?? '{}').permission.bash).toEqual(
        OPENCODE_LIMITS.bash,
      );
    }
    child.stdout?.emit(
      'data',
      agent === 'claude'
        ? '{"type":"assistant","message":{"content":[{"type":"text","text":"Checks: pnpm test passed; pnpm typecheck passed."}]}}\n'
        : agent === 'codex'
          ? '{"type":"item.completed","item":{"type":"agent_message","text":"Checks: pnpm test passed; pnpm typecheck passed."}}\n'
          : '{"type":"text","part":{"text":"Checks: pnpm test passed; pnpm typecheck passed."}}\n',
    );
    expect(
      engine
        .get(created.id)
        ?.messages.some(({ text }) => text.includes('Checks: pnpm test passed')),
    ).toBe(true);
  } finally {
    child.emit('close', 0);
    await engine.shutdown();
  }
});
