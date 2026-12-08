import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Chat, WORK } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { claudeRules, SHIM_PERMISSION_ARGS } from './commands/ui/chat/permissions.ts';
import { buildArgs, composePrompt } from './commands/ui/chat/prompt.ts';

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
const commands = {
  planning,
  loop: planning,
  design,
  validation,
  coding,
  tests: coding,
  fixes: coding,
};
const works = Object.keys(commands) as Chat['work'][];
const folder = mkdtempSync(join(tmpdir(), 'buffcore-chat-proof-'));
const tools = ['Bash', 'PowerShell'] as const;
const english =
  'You can run only `pnpm ape change` and `pnpm ape change new`; `pnpm ape change` reports each change file’s header problems. Read existing modules, screens and tables from the product’s files with your read tools.';
const spanish =
  'Solo puedes ejecutar `pnpm ape change` y `pnpm ape change new`; `pnpm ape change` informa de los problemas de cabecera de cada archivo de cambio. Lee los módulos, las pantallas y las tablas existentes en los archivos del producto con tus herramientas de lectura.';

afterEach(() => vi.unstubAllEnvs());
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe.each([...WORK, 'loop'] as const)('comments stay private in %s', (work) => {
  it.each([undefined, 'session-1'])('denies Claude reads and writes with session=%s', (session) => {
    const args = buildArgs('claude', { work, session });
    const denied = args.slice(args.indexOf('--disallowedTools') + 1);
    for (const rule of ['Read(//**/.ape/comments/**)', 'Edit(//**/.ape/comments/**)']) {
      expect(denied).toContain(rule);
      expect(SHIM_PERMISSION_ARGS.has(rule)).toBe(true);
    }
  });

  it.each([undefined, 'session-1'])('denies Codex access with session=%s', (session) => {
    const args = buildArgs('codex', { work, session, folder, contained: true });
    const overlays = args.filter((arg) => arg.startsWith('permissions.ape.filesystem='));
    expect(overlays).toHaveLength(1);
    expect(args[args.indexOf(overlays[0] as string) - 1]).toBe('-c');
    expect(overlays[0]).toContain(
      `${JSON.stringify(join(realpathSync.native(folder), '.ape/comments'))}="deny"`,
    );
    const rootRules = overlays[0]?.match(/":workspace_roots"=\{[^}]+\}/g) ?? [];
    expect(rootRules).toEqual(
      process.platform === 'win32'
        ? ['":workspace_roots"={"**/.env.*"="deny","**/*.example"="deny"}']
        : [],
    );
  });
});

/** Claude's :* matches the bare command or its prefix followed by a space. */
function matches(rule: string, tool: string, command: string): boolean {
  const prefix = `${tool}(`;
  if (!rule.startsWith(prefix) || !rule.endsWith(')')) return false;
  const pattern = rule.slice(prefix.length, -1);
  if (!pattern.endsWith(':*')) return command === pattern;
  const bare = pattern.slice(0, -2);
  return command === bare || command.startsWith(`${bare} `);
}

describe('studio command rules', () => {
  it.each(works)('bounds main merges to coding, tests and fixes: %s', (work) => {
    const rules = claudeRules(work);
    const allowed = ['coding', 'tests', 'fixes'].includes(work);
    expect(rules.filter((rule) => /^(Bash|PowerShell)\(git merge/.test(rule))).toEqual(
      allowed ? ['Bash(git merge main)', 'PowerShell(git merge main)'] : [],
    );
    for (const tool of tools) {
      expect(rules.some((rule) => matches(rule, tool, 'git merge main'))).toBe(allowed);
      if (allowed) expect(SHIM_PERMISSION_ARGS.has(`${tool}(git merge main)`)).toBe(true);
      for (const command of [
        'git merge other',
        'git merge --no-verify main',
        'git merge main --no-ff',
        'git merge main; git push',
        'git merge origin/main',
        'git push',
      ])
        expect(
          rules.some((rule) => matches(rule, tool, command)),
          `${tool}: ${command}`,
        ).toBe(false);
    }
  });

  it.each(works)(
    'gives %s exactly the existing commands in both tools, including the shim',
    (work) => {
      const rules = claudeRules(work);
      const expected = commands[work].flatMap((command) =>
        tools.map((tool) => `${tool}(${command})`),
      );
      if (work === 'planning' || work === 'loop') expected.push('Edit(plan/**)');
      expect(rules.toSorted()).toEqual(expected.toSorted());
      for (const rule of expected) expect(SHIM_PERMISSION_ARGS.has(rule)).toBe(true);
      const args = buildArgs('claude', { work });
      expect(
        args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--disallowedTools')),
      ).toEqual(rules);
    },
  );

  it.each(['planning', 'loop'] as const)('keeps %s commands bounded in either tool', (work) => {
    const rules = claudeRules(work);
    for (const tool of tools) {
      for (const command of [
        'pnpm ape change',
        'pnpm ape change new',
        'pnpm ape change new --help',
      ])
        expect(
          rules.some((rule) => matches(rule, tool, command)),
          `${tool}: ${command}`,
        ).toBe(true);
      for (const command of [
        'pnpm ape deploy',
        'pnpm ape server setup',
        'pnpm ape release',
        'pnpm ape prototype approve',
        'git push',
        'pnpm ape change C-001',
        'pnpm ape change C-001 --check',
        'pnpm ape manifest',
      ])
        expect(
          rules.some((rule) => matches(rule, tool, command)),
          `${tool}: ${command}`,
        ).toBe(false);
    }
  });
});

describe('planning command instructions', () => {
  it.each(works)('includes the sentence only for planning and loop: %s', (work) => {
    vi.stubEnv('LC_ALL', 'en_US.UTF-8');
    const chat: Chat = {
      id: 'proof',
      title: '',
      work,
      page: 'plan',
      agent: 'claude',
      state: 'idle',
      messages: [],
    };
    for (const session of [undefined, 'resumed']) {
      const prompt = composePrompt({ ...chat, session });
      expect(prompt.includes(english)).toBe(work === 'planning' || work === 'loop');
    }
  });

  it.each(['planning', 'loop'] as const)('translates the %s instructions', (work) => {
    vi.stubEnv('LC_ALL', 'es_ES.UTF-8');
    const chat: Chat = {
      id: 'proof',
      title: '',
      work,
      page: 'plan',
      agent: 'claude',
      state: 'idle',
      messages: [],
    };
    expect(composePrompt(chat)).toContain(spanish);
    expect(composePrompt(chat)).not.toContain(english);
  });
});
