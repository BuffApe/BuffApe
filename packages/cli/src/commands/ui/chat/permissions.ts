import { AsyncLocalStorage } from 'node:async_hooks';
import { globSync, readdirSync, realpathSync } from 'node:fs';
import { join, matchesGlob, resolve } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { branchChange } from '../../change-trailers.ts';
import { mergeHoldName, mergeHoldPath } from '../merge-hold.ts';
import { windowsExampleDenials } from './codex-examples.ts';
import { LINKED_SECRETS, linkedPackages } from './linked.ts';
import { verificationShimRules } from './verification.ts';

const PLANNING = ['pnpm ape change', 'pnpm ape change new:*'];
const DESIGN = [
  'pnpm ape design check:*',
  'pnpm ape i18n check:*',
  'pnpm ape design diff:*',
  'pnpm ape prototype snapshot:*',
  'pnpm ape prototype data:*',
  'pnpm ape prototype version:*',
  'pnpm ape prototype export:*',
];
const VALIDATION = [
  'pnpm ape design check:*',
  'pnpm ape i18n check:*',
  'pnpm ape prototype data:*',
  'pnpm ape prototype snapshot:*',
];
const CODING = [
  'pnpm ape manifest:*',
  'pnpm ape i18n check:*',
  'pnpm ape migrate',
  'pnpm ape migrate create:*',
  'pnpm ape migrate down:*',
  'pnpm ape change trailers:*',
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
const COMMANDS = {
  planning: PLANNING,
  loop: PLANNING,
  design: DESIGN,
  validation: VALIDATION,
  coding: CODING,
  tests: CODING,
  fixes: CODING,
};

/** A coding turn's own change only, exactly: shown, or checked in either order. */
const changeCommands = (change: string) => [
  `pnpm ape change ${change}`,
  `pnpm ape change ${change} --check`,
  `pnpm ape change --check ${change}`,
];

/** What a Claude coding turn's instructions name: the same list as its rules, without `:*`. */
export const codingCommands = (change: string): string[] =>
  [...CODING, ...changeCommands(change).slice(0, 2)].map((command) => command.replace(/:\*$/, ''));

/** Claude's :* suffix matches a whole command prefix, including its bare form. */
export function claudeRules(work: Chat['work'] = 'loop', folder?: string): string[] {
  const change = folder && inTree(work) && checkChange(folder);
  const commands = [...COMMANDS[work], ...(change ? changeCommands(change) : [])];
  return [
    ...commands.flatMap((command) => [`Bash(${command})`, `PowerShell(${command})`]),
    ...(isPlanning(work) ? ['Edit(plan/**)'] : []),
  ];
}

function checkChange(folder: string): string | undefined {
  try {
    const id = branchChange(folder);
    return id && /^C-\d{3,}$/.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

export const inTree = (work: Chat['work']) => ['coding', 'tests', 'fixes'].includes(work);
export const isPlanning = (work: Chat['work']) => work === 'planning' || work === 'loop';

// Edit path denies cover both Edit and Write; Write(path) rules do not match in Claude Code.
const COMMAND_PATHS = [
  'package.json',
  'package.yaml',
  'package.json5',
  '.pnpmfile.cjs',
  'pnpm-workspace.yaml',
  '.npmrc',
  'buffcore.config.ts',
  'node_modules/**',
  '.claude/**',
  '.codex/**',
  '.githooks/**',
  '.github/**',
  '.mcp.json',
];
const COMMAND_FILES = COMMAND_PATHS.map((path) => `Edit(//**/${path})`);

const CHAT_PATH = '.ape/chats';
const COMMENT_PATH = '.ape/comments';
const CHAT_FILES = `Edit(//**/${CHAT_PATH}/**)`;
const APPROVAL_PATH = 'prototype/versions';
const WORKTREE_PATH = '.ape/worktrees';
// File tools deny writes to the approval gate; commands are outside edit rules (all in OpenCode).
// Coding, tests and fixes must keep writing their own change tree.
export const turnWriteDenials = (work: Chat['work']): string[] => [
  APPROVAL_PATH,
  ...(inTree(work) ? [] : [WORKTREE_PATH]),
];
const claudeWriteDenials = (work: Chat['work']) =>
  turnWriteDenials(work).map((path) => `Edit(//**/${path}/**)`);
const COMMENT_FILES = [`Read(//**/${COMMENT_PATH}/**)`, `Edit(//**/${COMMENT_PATH}/**)`];
export const holdFiles = [mergeHoldName, `${mergeHoldName}.lock`];
const HOLD_EDITS = holdFiles.map((path) => `Edit(//**/${path})`);
const LEVEL_PATHS = ['plan/agents.md', 'plan/places.json'];
const LEVEL_FILES = LEVEL_PATHS.flatMap((path) => [`Edit(${path})`, `Edit(//**/${path})`]);

/** Studio's coding commands cannot write into the folders guarded by the file tools. */
export function codingWriteDenied(path: string): boolean {
  const relative = path.toLowerCase();
  return [
    ...COMMAND_PATHS,
    ...LEVEL_PATHS,
    ...holdFiles,
    ...[CHAT_PATH, COMMENT_PATH, ...turnWriteDenials('coding')].map((folder) => `${folder}/**`),
  ].some((rule) => {
    const folder = `**/${rule.replace(/\/\*\*$/, '')}`;
    return matchesGlob(relative, folder) || matchesGlob(relative, `${folder}/**`);
  });
}
// The Windows shim's allowed set (SHIM_PERMISSION_ARGS) takes the two rules below from here.
const PLAN_DENIED = [
  ...LEVEL_FILES,
  ...claudeWriteDenials('planning'),
  'Edit(plan/**/.claude/**)',
  'Edit(plan/**/node_modules/**)',
  'Edit(plan/**/biome.json*)',
];
export const PLANNING_SETTINGS = '{"disableAllHooks":true}';

export function claudeDenied(work: Chat['work'] = 'loop'): string[] {
  if (isPlanning(work)) return [...COMMENT_FILES, ...HOLD_EDITS, ...PLAN_DENIED];
  return [
    ...COMMENT_FILES,
    ...HOLD_EDITS,
    ...LEVEL_FILES,
    CHAT_FILES,
    ...claudeWriteDenials(work),
    ...(inTree(work) ? [] : COMMAND_FILES),
  ];
}

/** JSON's string escaping is also valid for TOML basic keys, including quotes and backslashes. */
export function codexTrust(folder: string): string {
  return `projects={${JSON.stringify(realpathSync.native(folder))}={trust_level="trusted"}}`;
}

/** Exact code-owned arguments only: never admit arbitrary path or permission text to cmd. */
export function claudeLinked(product: string): { allowed: string[]; denied: string[] } {
  const packages = linkedPackages(product);
  if (!packages) return { allowed: [], denied: [] };
  const absolute = packages
    .replaceAll('\\', '/')
    .replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`);
  const pattern = `/${absolute}`;
  const denied = [
    `Edit(${pattern}/**)`,
    ...LINKED_SECRETS.map((secret) => `Read(${pattern}/${secret})`),
  ];
  return { allowed: [`Read(${pattern}/**)`], denied };
}

const linkedScans = new AsyncLocalStorage<Map<string, string[]>>();

/** Share a scan between argument construction and shim validation, only for this launch. */
export function withLinkedPermissions<T>(launch: () => T): T {
  return linkedScans.run(new Map(), launch);
}

function linkedSecrets(packages: string): string[] {
  const denied = new Set([join(packages, '.ape/comments')]);
  const pending = [packages];
  while (pending.length) {
    const folder = pending.pop() as string;
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.name === 'node_modules') continue;
      if (entry.name === '.ape') {
        denied.add(join(path, 'comments'));
        continue;
      }
      if (entry.name === '.git' || entry.name === '.secrets') {
        denied.add(path);
        continue;
      }
      // Dirent does not classify junctions/symlinks as directories; never follow one.
      if (entry.isDirectory() && !entry.isSymbolicLink()) pending.push(path);
      else if (LINKED_SECRETS.some((pattern) => matchesGlob(entry.name, pattern))) denied.add(path);
    }
  }
  return [...denied].sort();
}

function codexLinked(product: string): string[] {
  const cache = linkedScans.getStore();
  const key = resolve(product);
  const cached = cache?.get(key);
  if (cached) return cached;
  const packages = linkedPackages(product);
  const entries = packages
    ? [
        `${JSON.stringify(packages)}="read"`,
        ...linkedSecrets(packages).map((secret) => `${JSON.stringify(secret)}="deny"`),
      ]
    : [];
  cache?.set(key, entries);
  return entries;
}

/**
 * Every turn denies comments and the approval record; design and validation, which write the
 * product folder, also the change trees (planning writes plan/ only). Codex takes absolute
 * paths only (0.166 rejects read globs), so a nested product's prototype/versions is not
 * named here; Claude's rule covers it. Design/validation expand read paths.
 */
export function codexFilesystem(
  work: Chat['work'],
  folder: string,
  product = folder,
  examples?: string,
): string[] {
  const root = realpathSync.native(folder);
  const bases = [...new Set([root, realpathSync.native(product)])];
  const open = work === 'design' || work === 'validation';
  // A change tree keeps its own copy of the record (git merge main writes it); the product's is guarded.
  const guards = open
    ? bases.flatMap((base) => turnWriteDenials(work).map((path) => join(base, path)))
    : [join(realpathSync.native(product), APPROVAL_PATH)];
  const hold = mergeHoldPath(product);
  const denied = [
    ...windowsExampleDenials,
    ...(examples ? [`${JSON.stringify(examples)}="read"`] : []),
    ...codexLinked(product),
    ...bases.map((base) => `${JSON.stringify(join(base, COMMENT_PATH))}="deny"`),
    ...bases.flatMap((base) =>
      LEVEL_PATHS.map((path) => `${JSON.stringify(join(base, path))}="read"`),
    ),
    ...guards.map((path) => `${JSON.stringify(path)}="read"`),
    ...(hold ? [hold, `${hold}.lock`].map((path) => `${JSON.stringify(path)}="deny"`) : []),
  ].join(',');
  if (!open) return [`permissions.ape.filesystem={${denied}}`];
  const roots = [...COMMAND_PATHS.map((path) => path.replace(/\/\*\*$/, '')), CHAT_PATH];
  const nested = globSync(
    roots.map((path) => `**/${path}`),
    {
      cwd: root,
      exclude: (path) => /(?:^|[/\\])(?:node_modules|\.git|\.ape)[/\\]/.test(path),
    },
  );
  const paths = [...new Set([...roots, ...nested.map((path) => path.replaceAll('\\', '/'))])];
  const entries = paths
    .sort()
    .map((path) => `${JSON.stringify(join(root, path))}="read"`)
    .join(',');
  // Absolute entries leave the product's :workspace_roots deny table untouched, including overlaps.
  return [`permissions.ape.filesystem={${entries},${denied}}`];
}

/** Only these code-owned values can be quoted when launching a Windows CLI shim. */
export const SHIM_PERMISSION_ARGS = new Set([
  'approval_policy="never"',
  'mcp_servers.ape.enabled=false',
  CHAT_FILES,
  ...COMMENT_FILES,
  ...HOLD_EDITS,
  ...PLAN_DENIED,
  PLANNING_SETTINGS,
  ...COMMAND_FILES,
  ...Object.keys(COMMANDS).flatMap((work) => claudeRules(work as Chat['work'])),
]);

/** A launch gets its own exact allow set; no linked rule survives unlinking. */
export function shimPermissionArgs(product: string, folder?: string): ReadonlySet<string> {
  const linked = claudeLinked(product);
  return new Set([
    ...SHIM_PERMISSION_ARGS,
    ...claudeRules('coding', folder),
    ...verificationShimRules(product),
    ...linked.allowed,
    ...linked.denied,
  ]);
}
