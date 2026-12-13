import { type ChildProcess, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { realpathSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { PassThrough } from 'node:stream';
import { type Chat, WORK } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { openCodeWildcard } from './commands/agents/patterns.ts';
import { writeAgentsFile } from './commands/agents-file.ts';
import { COMMAND_TOOLS } from './commands/mcp-commands.ts';
import { t as prototypeT } from './commands/prototype/messages.ts';
import { codexFilesystem } from './commands/ui/chat/codex-permissions.ts';
import { OPENCODE_LIMITS } from './commands/ui/chat/opencode-config.ts';
import { claudeDenied, holdFiles, SHIM_PERMISSION_ARGS } from './commands/ui/chat/permissions.ts';
import { buildArgs } from './commands/ui/chat/prompt.ts';
import { ChatEngine } from './commands/ui/chat/turn.ts';
import type { Start } from './commands/ui/runner.ts';
import { initFixtureGit } from './test/fixture-git.ts';
import { withoutGuard } from './test/guard-args.ts';

const sandbox = resolve('.ape/sw1b1-permissions');
const works: Chat['work'][] = [...WORK, 'loop'];
async function approveCoding(root: string) {
  const commit = 'a'.repeat(40);
  const at = '2026-11-03T12:00:00.000Z';
  const directory = join(root, 'prototype/versions');
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, 'C-007.json'),
    JSON.stringify({
      change: 'C-007',
      versions: [
        {
          version: 1,
          commit,
          at,
          why: 'Fixture',
          report: 'report',
          data: 'data',
          design: 'design',
        },
      ],
      approved: {
        version: 1,
        approval: {
          kind: 'prototype',
          signatures: [
            { by: 'fixture@example.test', at, commit, fingerprint: 'report:data:design' },
          ],
        },
      },
    }),
  );
}
const planning = ['pnpm ape change', 'pnpm ape change new:*'];
const design = [
  'pnpm ape design check:*',
  'pnpm ape i18n check:*',
  'pnpm ape design diff:*',
  'pnpm ape prototype snapshot:*',
  'pnpm ape prototype data:*',
  'pnpm ape prototype version:*',
  'pnpm ape prototype export:*',
  'pnpm format',
];
const validation = [
  'pnpm ape design check:*',
  'pnpm ape i18n check:*',
  'pnpm ape prototype data:*',
  'pnpm ape prototype snapshot:*',
];
const coding = [
  'pnpm ape manifest:*',
  'pnpm ape i18n check:*',
  'pnpm ape migrate',
  'pnpm ape migrate create:*',
  'pnpm ape migrate down:*',
  'pnpm ape change trailers:*',
  'pnpm check:*',
  'pnpm test:*',
  'pnpm typecheck:*',
  'pnpm lint:*',
  'pnpm verify:*',
  'pnpm coverage:*',
  'pnpm ape coverage',
  'pnpm ape prototype data:*',
  'git add:*',
  'git commit:*',
  'git merge main',
];
const expected = {
  planning,
  loop: planning,
  design,
  validation,
  coding,
  tests: coding,
  fixes: coding,
};
const codex = ['exec', '-c', 'approval_policy="never"', '-c', 'mcp_servers.ape.enabled=false'];
const chatDenied = 'Edit(//**/.ape/chats/**)';
const approvalDenied = 'Edit(//**/prototype/versions/**)';
const worktreesDenied = 'Edit(//**/.ape/worktrees/**)';
const denied = [
  'Edit(//**/package.json)',
  'Edit(//**/package.yaml)',
  'Edit(//**/package.json5)',
  'Edit(//**/.pnpmfile.cjs)',
  'Edit(//**/pnpm-workspace.yaml)',
  'Edit(//**/.npmrc)',
  'Edit(//**/buffcore.config.ts)',
  'Edit(//**/node_modules/**)',
  'Edit(//**/.claude/**)',
  'Edit(//**/.codex/**)',
  'Edit(//**/.githooks/**)',
  'Edit(//**/.github/**)',
  'Edit(//**/.mcp.json)',
];

it.each(
  (['codex', 'opencode'] as const).flatMap((agent) =>
    (['planning', 'loop'] as const).map((work) => [agent, work] as const),
  ),
)('refuses %s %s before starting or resuming', async (agent, work) => {
  const root = await mkdtemp(join(sandbox, 'refused-'));
  await writeAgentsFile(root, { default: agent, work: {}, level: 'guide' });
  const start = vi.fn<Start>();
  const engine = new ChatEngine(root, {
    start,
    detect: async () => [{ id: agent, state: 'ready' }],
  });
  const chat = await engine.create({ work, page: 'plan' });
  for (const session of [undefined, 'old-session']) {
    if (session) {
      const saved = engine.store.get(chat.id) as Chat;
      saved.session = session;
      engine.store.saveRetry(saved);
    }
    expect(await engine.send(chat.id, 'Update the plan')).toBe(true);
    const saved = engine.get(chat.id);
    expect(saved?.state).toBe('failed');
    expect(saved?.messages.filter((message) => !message.end).at(-1)?.text).toBe(
      `${agent === 'codex' ? 'Codex' : 'OpenCode'} can't take planning turns here yet; Claude Code can.`,
    );
    expect(start).not.toHaveBeenCalled();
  }
});

it.each([
  [
    'C:\\Users\\Founder\\Product',
    'projects={"C:\\\\Users\\\\Founder\\\\Product"={trust_level="trusted"}}',
  ],
  ['/work/a "quoted" folder', 'projects={"/work/a \\"quoted\\" folder"={trust_level="trusted"}}'],
])('escapes the exact TOML project key for %s', (folder, expectedTrust) => {
  const canonical = vi.spyOn(realpathSync, 'native').mockReturnValue(folder);
  for (const session of [undefined, 'session-1']) {
    const args = buildArgs('codex', { folder, session, work: 'coding' });
    expect(args[3]).toBe(expectedTrust);
    expect(
      JSON.parse(args[3]?.slice('projects={'.length, -'={trust_level="trusted"}}'.length) ?? ''),
    ).toBe(folder);
  }
  expect(canonical).toHaveBeenCalledWith(folder);
});

beforeAll(async () => {
  await mkdir(sandbox, { recursive: true });
  initFixtureGit(sandbox);
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  if (!sandbox.startsWith(`${process.cwd()}${sep}`)) throw new Error('outside worktree');
  await rm(sandbox, { recursive: true, force: true });
});

// Documented Claude Bash(cmd:*) semantics: exact command or prefix followed by a space.
function matches(rule: string, command: string): boolean {
  const value = rule.slice(5, -1);
  const prefix = value.endsWith(':*') ? value.slice(0, -2) : null;
  return prefix === null
    ? value === command
    : command === prefix || command.startsWith(`${prefix} `);
}

describe.each(works)('studio permissions for %s', (work) => {
  it.each([undefined, 'session-1'])('pins both CLIs with session=%s', (session) => {
    const tools = expected[work].flatMap((command) => [
      `Bash(${command})`,
      `PowerShell(${command})`,
    ]);
    const planningTurn = work === 'planning' || work === 'loop';
    expect(buildArgs('claude', { work, session })).toEqual([
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--strict-mcp-config',
      '--permission-mode',
      planningTurn ? 'dontAsk' : 'acceptEdits',
      ...(planningTurn ? ['--settings', '{"disableAllHooks":true}'] : []),
      ...(session ? ['--resume', session] : []),
      '--allowedTools',
      ...tools,
      ...(planningTurn ? ['Edit(plan/**)'] : []),
      '--disallowedTools',
      'Read(//**/.ape/comments/**)',
      'Edit(//**/.ape/comments/**)',
      'Edit(//**/ape-autopilot-merge-hold)',
      'Edit(//**/ape-autopilot-merge-hold.lock)',
      ...(planningTurn
        ? [
            'Edit(plan/agents.md)',
            'Edit(//**/plan/agents.md)',
            'Edit(plan/places.json)',
            'Edit(//**/plan/places.json)',
            approvalDenied,
            worktreesDenied,
            'Edit(plan/**/.claude/**)',
            'Edit(plan/**/node_modules/**)',
            'Edit(plan/**/biome.json*)',
          ]
        : [
            'Edit(plan/agents.md)',
            'Edit(//**/plan/agents.md)',
            'Edit(plan/places.json)',
            'Edit(//**/plan/places.json)',
            chatDenied,
            approvalDenied,
            ...(['coding', 'tests', 'fixes'].includes(work) ? [] : [worktreesDenied, ...denied]),
          ]),
      '--input-format',
      'stream-json',
    ]);
    if (planningTurn) {
      expect(() => buildArgs('codex', { work, session, folder: sandbox })).toThrow(
        "Codex can't take planning turns here yet; Claude Code can.",
      );
    } else
      expect(buildArgs('codex', { work, session, folder: sandbox })).toEqual([
        'exec',
        '--ignore-rules',
        '-c',
        `projects={${JSON.stringify(realpathSync.native(sandbox))}={trust_level="trusted"}}`,
        ...codexFilesystem(work, sandbox).flatMap((value) => ['-c', value]),
        ...(process.platform === 'win32'
          ? [
              '-c',
              'permissions.ape.filesystem.glob_scan_max_depth=16384',
              '-c',
              'allow_login_shell=false',
            ]
          : []),
        // The studio's agent-turn marker, after Codex filters the shell environment (C10).
        '-c',
        expect.stringMatching(/^shell_environment_policy\.set=\{.*APE_AGENT_TURN="1"\}$/),
        ...codex.slice(1),
        ...(session ? ['resume'] : []),
        '--json',
        ...(session ? [session] : []),
        '-',
      ]);
    expect(buildArgs('claude', { work, session })).not.toContain('--mcp-config');
  });

  it('allows only the named subcommands, with command boundaries', () => {
    const args = buildArgs('claude', { work });
    const rules = args.filter((arg) => arg.startsWith('Bash('));
    for (const command of [
      'pnpm ape deploy',
      'pnpm ape server setup',
      'pnpm ape release',
      'pnpm ape publish',
      'pnpm ape secrets list',
      'pnpm ape agents run',
      'pnpm ape agents held',
      'pnpm ape prototype approve',
      'pnpm ape extension approve-places',
      'curl -X POST http://127.0.0.1:4000/api/approve',
      'curl -X POST http://127.0.0.1:4000/api/run -d {"id":"deploy"}',
      'git push',
      'pnpm ape change-anything',
      'pnpm ape change approve',
      'pnpm ape change --check',
      'pnpm ape change --check C-002',
      'pnpm ape migrate-anything',
      'git status',
      'git diff --stat',
      'git log --output=outside.txt',
      'git diff --no-index /dev/null .env',
      'git show HEAD',
    ])
      expect(
        rules.some((rule) => matches(rule, command)),
        command,
      ).toBe(false);
    for (const command of ['git commit', 'git commit -m message', 'git add .'])
      expect(
        rules.some((rule) => matches(rule, command)),
        command,
      ).toBe(['coding', 'tests', 'fixes'].includes(work));
    for (const command of ['pnpm ape manifest'])
      expect(
        rules.some((rule) => matches(rule, command)),
        command,
      ).toBe(['coding', 'tests', 'fixes'].includes(work));
  });

  it('allows pnpm coverage and pnpm ape coverage in coding turns only, on a command boundary', () => {
    const rules = buildArgs('claude', { work }).filter((arg) => arg.startsWith('Bash('));
    const coding = ['coding', 'tests', 'fixes'].includes(work);
    expect(
      rules.some((rule) => matches(rule, 'pnpm coverage')),
      'pnpm coverage',
    ).toBe(coding);
    expect(rules.some((rule) => matches(rule, 'pnpm ape coverage'))).toBe(coding);
    for (const command of ['pnpm coverages', 'pnpm ape coverage-x'])
      expect(rules.some((rule) => matches(rule, command))).toBe(false);
    expect(SHIM_PERMISSION_ARGS.has('Bash(pnpm coverage:*)')).toBe(true);
  });

  it('lets a Build turn check the sample data, as design and validation turns do, on a command boundary', () => {
    const rules = buildArgs('claude', { work }).filter((arg) => arg.startsWith('Bash('));
    const data = ['design', 'validation', 'coding', 'tests', 'fixes'].includes(work);
    for (const command of [
      'pnpm ape prototype data',
      'pnpm ape prototype data --check --change C-007',
    ])
      expect(
        rules.some((rule) => matches(rule, command)),
        command,
      ).toBe(data);
    expect(rules.some((rule) => matches(rule, 'pnpm ape prototype datax'))).toBe(false);
  });

  it('lets design, validation and Build turns check the words (i18n check only), never planning or loop', () => {
    const rules = buildArgs('claude', { work }).filter((arg) => arg.startsWith('Bash('));
    const allowed = ['design', 'validation', 'coding', 'tests', 'fixes'].includes(work);
    for (const command of ['pnpm ape i18n check', 'pnpm ape i18n check --json'])
      expect(
        rules.some((rule) => matches(rule, command)),
        command,
      ).toBe(allowed);
    for (const command of ['pnpm ape i18n translate', 'pnpm ape i18n checks'])
      expect(
        rules.some((rule) => matches(rule, command)),
        command,
      ).toBe(false);
  });

  it('has no bypass or broad ape wildcard in any turn', () => {
    for (const agent of ['claude', 'codex', 'opencode'] as const)
      for (const session of [undefined, 'session-1']) {
        if (agent !== 'claude' && (work === 'planning' || work === 'loop')) {
          expect(() => buildArgs(agent, { work, session, folder: sandbox })).toThrow(
            `${agent === 'codex' ? 'Codex' : 'OpenCode'} can't take planning turns here yet; Claude Code can.`,
          );
          continue;
        }
        expect(buildArgs(agent, { work, session, folder: sandbox }).join(' ')).not.toMatch(
          /--sandbox|sandbox_mode|danger-full-access|--dangerously|bypassPermissions|--approve-for-me|pnpm ape (?:\*|:\*)/,
        );
      }
  });

  it('never offers an approval or deploy API in any turn allow list', () => {
    const args = buildArgs('claude', { work });
    const allowed = args.slice(
      args.indexOf('--allowedTools') + 1,
      args.indexOf('--disallowedTools'),
    );
    expect(allowed.join(' ')).not.toMatch(/\/api\/approve|deploy|server_deploy|mcp__/);
    expect(COMMAND_TOOLS.server_deploy).toMatchObject({ readOnly: false, destructive: true });
    expect(COMMAND_TOOLS.server_deploy?.description).toContain('only when the person asked');
  });

  it.each(
    (['claude', 'codex', 'opencode'] as const).flatMap((agent) =>
      [false, true].flatMap((hosted) =>
        [false, true].flatMap((contained) =>
          (agent === 'opencode' ? [undefined, 'session-1'] : [undefined]).map(
            (session) => [agent, hosted, contained, session] as const,
          ),
        ),
      ),
    ),
  )(
    'dispatches %s hosted=%s contained=%s session=%s with its permissions',
    async (agent, hosted, contained, session) => {
      const root = await mkdtemp(join(sandbox, 'product-'));
      if (agent === 'codex') initFixtureGit(root);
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
        worktree: async (base, change) => {
          const path = join(base, '.ape', 'worktrees', change);
          await mkdir(path, { recursive: true });
          return path;
        },
      });
      const chat = await engine.create({ work, change: 'C-007', page: 'plan' });
      if (session) {
        chat.session = session;
        engine.store.save(chat);
      }
      if (['coding', 'tests', 'fixes'].includes(work)) await approveCoding(root);
      await engine.send(chat.id, 'Update the plan.', [], contained, {
        hosted,
        identity: { viewer: { name: 'Fixture', role: 'owner', rights: 'all', own: true } },
      });
      if (agent !== 'claude' && !contained && ['planning', 'loop'].includes(work)) {
        expect(start).not.toHaveBeenCalled();
        expect(engine.get(chat.id)?.state).toBe('failed');
        await engine.shutdown();
        return;
      }
      expect(start).toHaveBeenCalledOnce();
      const spec = start.mock.calls[0]?.[0];
      if (agent === 'opencode')
        expect(spec?.env?.OPENCODE_CONFIG_CONTENT).toBe(
          JSON.stringify({
            ...(contained ? { mcp: { ape: { enabled: false } } } : {}),
            permission: {
              bash: OPENCODE_LIMITS.bash,
              read: { [openCodeWildcard('.ape/comments/')]: 'deny', ...OPENCODE_LIMITS.files },
              edit: {
                [openCodeWildcard('.ape/comments/')]: 'deny',
                [openCodeWildcard('plan/agents.md')]: 'deny',
                [openCodeWildcard('plan/places.json')]: 'deny',
                ...Object.fromEntries(holdFiles.map((path) => [openCodeWildcard(path), 'deny'])),
                [openCodeWildcard('prototype/versions/')]: 'deny',
                ...(['coding', 'tests', 'fixes'].includes(work)
                  ? {}
                  : { [openCodeWildcard('.ape/worktrees/')]: 'deny' }),
                ...OPENCODE_LIMITS.files,
              },
              webfetch: 'deny',
              ape_report_draft: 'deny',
              ape_report_send: 'deny',
            },
          }),
        );
      else if (agent === 'claude' && ['coding', 'tests', 'fixes'].includes(work)) {
        expect(spec?.env).toEqual({ CLAUDE_CODE_TMPDIR: expect.any(String) });
        expect(dirname(realpathSync.native(spec?.env?.CLAUDE_CODE_TMPDIR as string))).toBe(
          realpathSync.native(tmpdir()),
        );
      } else expect(spec).not.toHaveProperty('env');
      expect(withoutGuard(start.mock.calls[0]?.[0].args ?? [])).toEqual([
        'exec',
        agent,
        ...buildArgs(agent, { work, session, folder: start.mock.calls[0]?.[1], root, contained }),
      ]);
      expect(start.mock.calls[0]?.[1]).toBe(
        ['coding', 'tests', 'fixes'].includes(work) ? join(root, '.ape/worktrees/C-007') : root,
      );
      if (agent === 'codex') {
        expect(start.mock.calls[0]?.[0].args[5]).toBe(
          `projects={${JSON.stringify(realpathSync.native(start.mock.calls[0]?.[1] as string))}={trust_level="trusted"}}`,
        );
        const args = start.mock.calls[0]?.[0].args ?? [];
        const overlay = args.find((arg) => arg.startsWith('permissions.ape.filesystem='));
        for (const base of [root, start.mock.calls[0]?.[1] as string])
          expect(overlay).toContain(
            `${JSON.stringify(join(realpathSync.native(base), '.ape/comments'))}="deny"`,
          );
        for (const path of holdFiles)
          expect(overlay).toContain(
            `${JSON.stringify(join(realpathSync.native(root), '.git', path))}="deny"`,
          );
      }
      child.emit('close', 1);
      await engine.shutdown();
    },
  );
});

it.skipIf(process.platform !== 'win32')(
  'expands a short folder name in the inline trust table',
  async () => {
    const folder = await mkdtemp(join(sandbox, 'long product folder-'));
    const cmd = join(process.env.SystemRoot as string, 'System32', 'cmd.exe');
    const result = spawnSync(cmd, ['/d', '/c', `for %I in ("${folder}") do @echo %~sI`], {
      encoding: 'utf8',
      windowsVerbatimArguments: true,
    });
    expect(result.status).toBe(0);
    const short = result.stdout.trim();
    expect(short.toLowerCase()).not.toBe(folder.toLowerCase());
    expect(buildArgs('codex', { folder: short, work: 'design' })[3]).toBe(
      `projects={${JSON.stringify(realpathSync.native(folder))}={trust_level="trusted"}}`,
    );
  },
);

it.each(['coding', 'tests', 'fixes'] as const)(
  'refuses %s without a change before granting git writes on the product branch',
  async (work) => {
    const root = await mkdtemp(join(sandbox, 'no-change-'));
    const start = vi.fn<Start>();
    const engine = new ChatEngine(root, {
      start,
      detect: async () => [{ id: 'claude', state: 'ready' }],
    });
    const chat = await engine.create({ work, page: 'work' });
    await engine.send(chat.id, 'Commit the change.');
    expect(engine.get(chat.id)?.state).toBe('failed');
    expect(start).not.toHaveBeenCalled();
  },
);

it('refuses coding dispatch without C-007 approval before any permission-bearing launch', async () => {
  const root = await mkdtemp(join(sandbox, 'unapproved-coding-'));
  const start = vi.fn<Start>();
  const engine = new ChatEngine(root, {
    start,
    detect: async () => [{ id: 'claude', state: 'ready' }],
    worktree: async (base, change) => {
      const path = join(base, '.ape/worktrees', change);
      await mkdir(path, { recursive: true });
      return path;
    },
  });
  try {
    const chat = await engine.create({ work: 'coding', change: 'C-007', page: 'work' });
    await expect(engine.send(chat.id, 'Build it')).rejects.toThrow(
      prototypeT('prototype.noApproval', { change: 'C-007' }),
    );
    expect(start).not.toHaveBeenCalled();
  } finally {
    await engine.shutdown();
  }
});

describe.each(works)('the approval record and change trees for %s', (work) => {
  const inTree = ['coding', 'tests', 'fixes'].includes(work);
  const denials = (args: string[]) => args.slice(args.indexOf('--disallowedTools') + 1);

  it('the Windows shim admits every deny rule of the turn', () => {
    for (const rule of claudeDenied(work)) expect(SHIM_PERMISSION_ARGS.has(rule), rule).toBe(true);
  });

  it('Claude denies the approval record, and a change tree except in its own turns', () => {
    const args = buildArgs('claude', { work });
    expect(denials(args)).toContain(approvalDenied);
    expect(denials(args).includes(worktreesDenied)).toBe(!inTree);
    // No allow rule re-admits either path: only commands, and plan/** in planning turns.
    const allowed = args.slice(
      args.indexOf('--allowedTools') + 1,
      args.indexOf('--disallowedTools'),
    );
    expect(
      allowed.filter((rule) => /^(?:Edit|Write)\(/.test(rule) && rule !== 'Edit(plan/**)'),
    ).toEqual([]);
    expect(allowed.filter((rule) => /versions|worktrees/.test(rule))).toEqual([]);
  });

  it.skipIf(work === 'planning' || work === 'loop')(
    'Codex reads the product record, and a change tree only in design and validation turns',
    async () => {
      const product = realpathSync.native(await mkdtemp(join(sandbox, 'codex-guard-')));
      initFixtureGit(product);
      const tree = join(product, '.ape/worktrees/C-007');
      await mkdir(tree, { recursive: true });
      const value = codexFilesystem(work, inTree ? tree : product, product)[0] ?? '';
      const versions = join(product, 'prototype/versions');
      const worktrees = join(product, '.ape/worktrees');
      expect(value).toContain(`${JSON.stringify(versions)}="read"`);
      expect(value.includes(`${JSON.stringify(worktrees)}="read"`)).toBe(
        work === 'design' || work === 'validation',
      );
      // A change tree keeps its own record, which `git merge main` writes.
      expect(value.includes(`${JSON.stringify(join(tree, 'prototype/versions'))}="read"`)).toBe(
        false,
      );
    },
  );
});
